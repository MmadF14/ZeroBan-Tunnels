package agent

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func TestTelegramSender_DirectSuccess(t *testing.T) {
	var receivedChatID, receivedText string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/bot123:TOKEN/sendMessage" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		var payload map[string]string
		_ = json.NewDecoder(r.Body).Decode(&payload)
		receivedChatID = payload["chat_id"]
		receivedText = payload["text"]
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer ts.Close()

	sender := NewTelegramSender(ts.URL, 2*time.Second)
	err := sender.Send(context.Background(), "123:TOKEN", "987654", "Hello World", "HTML")
	if err != nil {
		t.Fatalf("send failed: %v", err)
	}

	if receivedChatID != "987654" || receivedText != "Hello World" {
		t.Errorf("mismatch: chatID=%s, text=%s", receivedChatID, receivedText)
	}
}

func TestAlertManager_DirectDelivery(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "alert_test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	_ = st.SetSetting(ctx, "telegram_enabled", "true")
	_ = st.SetSetting(ctx, "telegram_bot_token", "123:TOKEN")
	_ = st.SetSetting(ctx, "telegram_chat_id", "55555")

	var directCalls int32
	mockTg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&directCalls, 1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer mockTg.Close()

	sender := NewTelegramSender(mockTg.URL, 2*time.Second)
	mgr := NewAlertManager(AlertManagerConfig{
		Store:  st,
		Sender: sender,
	})

	if err := mgr.SendAlert(ctx, "Tunnel Down", "Tunnel t1 is down"); err != nil {
		t.Fatalf("SendAlert failed: %v", err)
	}

	if atomic.LoadInt32(&directCalls) != 1 {
		t.Errorf("expected 1 direct call, got %d", atomic.LoadInt32(&directCalls))
	}
}

func TestAlertManager_PeerRelayFallback(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "alert_relay_test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	_ = st.SetSetting(ctx, "telegram_enabled", "true")
	_ = st.SetSetting(ctx, "telegram_bot_token", "123:TOKEN")
	_ = st.SetSetting(ctx, "telegram_chat_id", "55555")

	// Create an enabled tunnel in store
	secret := make([]byte, 32)
	tun := &config.Tunnel{
		Name:     "tun-test",
		Role:     config.RoleIran,
		Method:   config.MethodTLSRev,
		IranAddr: "1.2.3.4",
		Port:     8443,
		Secret:   secret,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  true,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}

	// 1. Mock Telegram endpoint that Kharej peer has access to
	var kharejTgCalls int32
	kharejTg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&kharejTgCalls, 1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer kharejTg.Close()

	// 2. ControlServer running on Kharej peer with access to kharejTg
	ctrlSrv := NewControlServer(ControlServerConfig{
		TunnelName:  "tun-test",
		Role:        config.RoleKharej,
		Secret:      secret,
		ListenAddr:  "127.0.0.1:0",
		TelegramURL: kharejTg.URL,
	}, nil, nil, nil)
	if err := ctrlSrv.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ctrlSrv.Stop(context.Background()) }()

	// 3. Direct sender points to a dead/blocked address to simulate Iran censorship block
	deadSender := NewTelegramSender("http://127.0.0.1:59999", 500*time.Millisecond)

	// AlertManager with mock peer factory pointing to ctrlSrv
	mgr := NewAlertManager(AlertManagerConfig{
		Store:  st,
		Sender: deadSender,
		PeerClientFactory: func(_ context.Context, _ *config.Tunnel) (*ControlClient, error) {
			return NewControlClient(ctrlSrv.Addr(), secret, 2*time.Second), nil
		},
	})

	// Trigger alert
	if err := mgr.SendAlert(ctx, "Failover Triggered", "Switched to backup port 9443"); err != nil {
		t.Fatalf("expected alert relay to succeed, got: %v", err)
	}

	// Verify that Kharej peer's telegram was called via relay
	if atomic.LoadInt32(&kharejTgCalls) != 1 {
		t.Errorf("expected 1 call to telegram through peer relay, got %d", atomic.LoadInt32(&kharejTgCalls))
	}
}

func TestAlertManager_Disabled(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "alert_disabled_test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	_ = st.SetSetting(ctx, "telegram_enabled", "false")

	mgr := NewAlertManager(AlertManagerConfig{Store: st})
	err = mgr.SendAlert(ctx, "Title", "Message")
	if err != nil {
		t.Fatalf("disabled alert should return nil, got: %v", err)
	}
}

func TestControlServer_AlertRelay_AuthRequired(t *testing.T) {
	secret := make([]byte, 32)
	ctrlSrv := NewControlServer(ControlServerConfig{
		TunnelName: "tun-test",
		Role:       config.RoleKharej,
		Secret:     secret,
		ListenAddr: "127.0.0.1:0",
	}, nil, nil, nil)
	if err := ctrlSrv.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ctrlSrv.Stop(context.Background()) }()

	// Make unauthenticated POST to /v1/alert-relay
	resp, err := http.Post("http://"+ctrlSrv.Addr()+"/v1/alert-relay", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("expected 401 Unauthorized for unauthenticated relay, got %d", resp.StatusCode)
	}
}

func TestAlertManager_Send2FACode(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "alert_2fa_test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	_ = st.SetSetting(ctx, "telegram_bot_token", "123:TOKEN")
	_ = st.SetSetting(ctx, "telegram_chat_id", "55555")

	var receivedText string
	mockTg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]string
		_ = json.NewDecoder(r.Body).Decode(&payload)
		receivedText = payload["text"]
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer mockTg.Close()

	sender := NewTelegramSender(mockTg.URL, 2*time.Second)
	mgr := NewAlertManager(AlertManagerConfig{
		Store:  st,
		Sender: sender,
	})

	if err := mgr.Send2FACode(ctx, "849201"); err != nil {
		t.Fatalf("Send2FACode failed: %v", err)
	}

	if receivedText == "" || !strings.Contains(receivedText, "849201") {
		t.Errorf("expected 2FA text to contain code '849201', got: %s", receivedText)
	}
}

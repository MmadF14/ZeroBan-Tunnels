package panel

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/diag"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func setupTestServer(t *testing.T, prefix string) (*Server, *store.Store) {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "panel_test.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv, err := NewServer(ServerConfig{
		Store:      st,
		PathPrefix: prefix,
		SessionTTL: 1 * time.Hour,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	return srv, st
}

func TestArgon2PasswordHashing(t *testing.T) {
	password := "supersecret123"
	hash, err := HashPassword(password)
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}

	ok, err := VerifyPassword(password, hash)
	if err != nil {
		t.Fatalf("VerifyPassword: %v", err)
	}
	if !ok {
		t.Error("expected password to match hash")
	}

	ok, err = VerifyPassword("wrongpassword", hash)
	if err != nil {
		t.Fatalf("VerifyPassword wrong: %v", err)
	}
	if ok {
		t.Error("wrong password should not match hash")
	}
}

func TestAuthRequiredOnEveryRoute(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	endpoints := []struct {
		method string
		path   string
	}{
		{http.MethodPost, "/api/auth/logout"},
		{http.MethodGet, "/api/auth/me"},
		{http.MethodGet, "/api/tunnels"},
		{http.MethodPost, "/api/tunnels"},
		{http.MethodGet, "/api/tunnels/1"},
		{http.MethodPut, "/api/tunnels/1"},
		{http.MethodDelete, "/api/tunnels/1"},
		{http.MethodGet, "/api/tunnels/1/pair"},
		{http.MethodPost, "/api/tunnels/pair"},
		{http.MethodGet, "/api/forwards"},
		{http.MethodPost, "/api/forwards"},
		{http.MethodGet, "/api/forwards/1"},
		{http.MethodPut, "/api/forwards/1"},
		{http.MethodDelete, "/api/forwards/1"},
		{http.MethodGet, "/api/health"},
		{http.MethodGet, "/api/events"},
		{http.MethodPost, "/api/diag/pmtu"},
		{http.MethodPost, "/api/diag/tcp"},
		{http.MethodPost, "/api/diag/traceroute"},
		{http.MethodPost, "/api/diag/clock"},
		{http.MethodPost, "/api/diag/ban-check"},
		{http.MethodGet, "/api/diag/conntrack"},
		{http.MethodGet, "/api/diag/soak"},
		{http.MethodPost, "/api/diag/soak/start"},
		{http.MethodPost, "/api/diag/soak/1/stop"},
		{http.MethodDelete, "/api/diag/soak/1"},
		{http.MethodGet, "/api/settings"},
		{http.MethodPut, "/api/settings"},
		{http.MethodPut, "/api/settings/password"},
		{http.MethodPost, "/api/settings/test-alert"},
		{http.MethodGet, "/api/backup"},
		{http.MethodPost, "/api/restore"},
		{http.MethodGet, "/api/logs/stream"},
		{http.MethodDelete, "/api/logs"},
		{http.MethodPost, "/api/preview"},
		{http.MethodPost, "/api/apply"},
		{http.MethodPost, "/api/verify"},
	}

	for _, ep := range endpoints {
		t.Run(fmt.Sprintf("%s %s", ep.method, ep.path), func(t *testing.T) {
			req := httptest.NewRequest(ep.method, ep.path, bytes.NewBufferString("{}"))
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusUnauthorized {
				t.Errorf("expected 401 Unauthorized, got %d for %s %s (body: %s)",
					rec.Code, ep.method, ep.path, rec.Body.String())
			}
		})
	}
}

func TestLoginAndSessionLifecycle(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	// Initialize password
	hash, err := HashPassword("adminpass")
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetSetting(context.Background(), "password_hash", hash); err != nil {
		t.Fatal(err)
	}

	// 1. Wrong password
	badBody, _ := json.Marshal(LoginRequest{Username: "admin", Password: "wrong"})
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBuffer(badBody))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong password, got %d", rec.Code)
	}

	// 2. Correct password
	goodBody, _ := json.Marshal(LoginRequest{Username: "admin", Password: "adminpass"})
	req = httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBuffer(goodBody))
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for good password, got %d: %s", rec.Code, rec.Body.String())
	}

	var loginResp LoginResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &loginResp); err != nil {
		t.Fatal(err)
	}
	if loginResp.Token == "" {
		t.Fatal("expected non-empty session token")
	}

	// Check cookie
	cookies := rec.Result().Cookies()
	var sessionCookie *http.Cookie
	for _, c := range cookies {
		if c.Name == SessionCookieName {
			sessionCookie = c
			break
		}
	}
	if sessionCookie == nil {
		t.Fatal("expected session cookie in response")
	}

	// 3. Access protected route /api/auth/me using cookie
	req = httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for me endpoint, got %d: %s", rec.Code, rec.Body.String())
	}

	// 4. Access protected route using Authorization Bearer token
	req = httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.Header.Set("Authorization", "Bearer "+loginResp.Token)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 with bearer token, got %d", rec.Code)
	}

	// 5. Logout
	req = httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for logout, got %d", rec.Code)
	}

	// 6. Verify session is now invalidated
	req = httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.AddCookie(sessionCookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout, got %d", rec.Code)
	}
}

func TestLoginRateLimiting(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	hash, _ := HashPassword("correct")
	_ = st.SetSetting(context.Background(), "password_hash", hash)

	badBody, _ := json.Marshal(LoginRequest{Username: "admin", Password: "bad"})

	// Attempt 5 failures
	for i := 0; i < DefaultMaxLoginAttempts; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBuffer(badBody))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: expected 401, got %d", i+1, rec.Code)
		}
	}

	// 6th attempt should be locked out (429 Too Many Requests)
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBuffer(badBody))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 Too Many Requests on 6th attempt, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestRandomPathPrefix(t *testing.T) {
	prefix := "/zb-secret99"
	srv, st := setupTestServer(t, prefix)
	router := srv.Router()

	hash, _ := HashPassword("pass")
	_ = st.SetSetting(context.Background(), "password_hash", hash)

	// Access without prefix -> 404
	req := httptest.NewRequest(http.MethodGet, "/api/tunnels", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 without prefix, got %d", rec.Code)
	}

	// Access with prefix -> 401 (hits protected route)
	req = httptest.NewRequest(http.MethodGet, prefix+"/api/tunnels", nil)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with prefix, got %d", rec.Code)
	}

	// Login with prefix
	loginBody, _ := json.Marshal(LoginRequest{Username: "admin", Password: "pass"})
	req = httptest.NewRequest(http.MethodPost, prefix+"/api/auth/login", bytes.NewBuffer(loginBody))
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 with prefix login, got %d", rec.Code)
	}
}

func TestTunnelsAndForwardsCRUD(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Create Tunnel
	tun := config.Tunnel{
		Name:     "t-panel",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "1.2.3.4",
		Port:     55444,
		Secret:   make([]byte, 32),
		Subnet:   "10.88.9.0/30",
		MTU:      1420,
		Enabled:  true,
	}
	rec := authReq(http.MethodPost, "/api/tunnels", tun)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create tunnel failed: %d, %s", rec.Code, rec.Body.String())
	}

	var createdTun config.Tunnel
	_ = json.Unmarshal(rec.Body.Bytes(), &createdTun)
	if createdTun.ID == 0 {
		t.Fatal("expected non-zero tunnel id")
	}

	// 2. Get Pairing Link
	rec = authReq(http.MethodGet, fmt.Sprintf("/api/tunnels/%d/pair", createdTun.ID), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("get pair link failed: %d", rec.Code)
	}
	var pairResp map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &pairResp)
	if pairResp["link"] == "" {
		t.Fatal("expected non-empty pair link")
	}

	// 3. Create Forward
	fwd := config.Forward{
		TunnelID:   createdTun.ID,
		Proto:      config.ProtoTCP,
		PublicPort: 8080,
		DestPort:   80,
		Mode:       config.ModePreserveIP,
		Enabled:    true,
	}
	rec = authReq(http.MethodPost, "/api/forwards", fwd)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create forward failed: %d, %s", rec.Code, rec.Body.String())
	}

	// 4. Preview / Apply / Verify
	previewReq := MutatingRequest{
		Action: ActionCreateForward,
		Forward: &config.Forward{
			TunnelID:   createdTun.ID,
			Proto:      config.ProtoTCP,
			PublicPort: 9000,
			DestPort:   90,
			Mode:       config.ModeSNAT,
			Enabled:    true,
		},
	}
	rec = authReq(http.MethodPost, "/api/preview", previewReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("preview failed: %d, %s", rec.Code, rec.Body.String())
	}
	var prevResp PreviewResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &prevResp)
	if len(prevResp.Changes) == 0 {
		t.Fatal("expected changes in preview response")
	}

	rec = authReq(http.MethodPost, "/api/apply", previewReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("apply failed: %d, %s", rec.Code, rec.Body.String())
	}

	rec = authReq(http.MethodPost, "/api/verify", previewReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("verify failed: %d, %s", rec.Code, rec.Body.String())
	}
	var verResp VerifyResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &verResp)
	if !verResp.Passed {
		t.Fatalf("expected verify passed")
	}

	// 5. Test Settings Update
	rec = authReq(http.MethodPut, "/api/settings", SettingUpdateRequest{Key: "theme", Value: "dark"})
	if rec.Code != http.StatusOK {
		t.Fatalf("update setting failed: %d", rec.Code)
	}
	val, err := st.GetSetting(context.Background(), "theme")
	if err != nil || val != "dark" {
		t.Fatalf("expected setting theme=dark, got %s, err=%v", val, err)
	}
}

func TestKernelTunnelsCRUD(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	kernelMethods := []config.Method{
		config.MethodWireGuard,
		config.MethodAmneziaWG,
		config.Method6to4,
		config.MethodGRE,
		config.MethodVXLAN,
		config.MethodEoIP,
	}

	for i, m := range kernelMethods {
		tunInput := TunnelInput{
			Name:         fmt.Sprintf("k-%s-%d", string(m)[:2], i),
			Role:         config.RoleIran,
			Method:       m,
			IranAddr:     "198.51.100.5",
			Port:         50000 + i,
			ForwardPorts: fmt.Sprintf("%d, %d", 8080+i*2, 8081+i*2),
		}

		rec := authReq(http.MethodPost, "/api/tunnels", tunInput)
		if rec.Code != http.StatusCreated {
			t.Fatalf("failed to create kernel tunnel %s: %d, %s", m, rec.Code, rec.Body.String())
		}

		var created map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &created)
		id := int64(created["id"].(float64))

		// Pair link check
		rec = authReq(http.MethodGet, fmt.Sprintf("/api/tunnels/%d/pair", id), nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("get pair link failed for kernel tunnel %s: %d, %s", m, rec.Code, rec.Body.String())
		}
		var pairResp map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &pairResp)
		if pairResp["link"] == "" {
			t.Fatalf("expected pairing link for %s", m)
		}

		// Update check
		updInput := TunnelInput{
			Port: 52000 + i,
		}
		rec = authReq(http.MethodPut, fmt.Sprintf("/api/tunnels/%d", id), updInput)
		if rec.Code != http.StatusOK {
			t.Fatalf("update failed for kernel tunnel %s: %d", m, rec.Code)
		}
	}
}

func TestServeStaticFiles(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for index.html, got %d", rec.Code)
	}
	if !bytes.Contains(rec.Body.Bytes(), []byte("ZeroBan")) && !bytes.Contains(rec.Body.Bytes(), []byte("root")) {
		t.Errorf("expected HTML body to contain ZeroBan or root, got: %s", rec.Body.String())
	}
}

func TestSoakAPI(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. List initially empty
	rec := authReq(http.MethodGet, "/api/diag/soak", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list soak failed: %d", rec.Code)
	}
	var items []SoakResultItem
	_ = json.Unmarshal(rec.Body.Bytes(), &items)
	if len(items) != 0 {
		t.Fatalf("expected 0 items, got %d", len(items))
	}

	// 2. Start soak test
	startReq := StartSoakRequest{
		Method:           config.MethodTLSRev,
		TargetHost:       "127.0.0.1",
		Port:             9443,
		DurationSec:      10,
		ProbeIntervalSec: 1,
		Notes:            "candidate probe test",
	}
	rec = authReq(http.MethodPost, "/api/diag/soak/start", startReq)
	if rec.Code != http.StatusCreated {
		t.Fatalf("start soak failed: %d, %s", rec.Code, rec.Body.String())
	}
	var created config.SoakResult
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal created: %v", err)
	}
	if created.ID == 0 || created.Method != config.MethodTLSRev {
		t.Fatalf("unexpected created result: %+v", created)
	}

	// 3. List should show active test
	rec = authReq(http.MethodGet, "/api/diag/soak", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list soak failed: %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &items)
	if len(items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(items))
	}

	// 4. Stop soak test
	rec = authReq(http.MethodPost, fmt.Sprintf("/api/diag/soak/%d/stop", created.ID), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("stop soak failed: %d", rec.Code)
	}

	// 5. Delete soak result
	rec = authReq(http.MethodDelete, fmt.Sprintf("/api/diag/soak/%d", created.ID), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete soak failed: %d", rec.Code)
	}

	// 6. List should be empty again
	rec = authReq(http.MethodGet, "/api/diag/soak", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list soak failed: %d", rec.Code)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &items)
	if len(items) != 0 {
		t.Fatalf("expected 0 items after delete, got %d", len(items))
	}
}

func TestAlertAPI(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Without telegram enabled, SendAlert is a no-op / returns 200
	rec := authReq(http.MethodPost, "/api/settings/test-alert", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for test alert when disabled, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Enable telegram with mock sender
	mockTg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer mockTg.Close()

	_ = st.SetSetting(context.Background(), "telegram_enabled", "true")
	_ = st.SetSetting(context.Background(), "telegram_bot_token", "123:TOKEN")
	_ = st.SetSetting(context.Background(), "telegram_chat_id", "55555")

	srv.alertMgr = agent.NewAlertManager(agent.AlertManagerConfig{
		Store:  st,
		Sender: agent.NewTelegramSender(mockTg.URL, 2*time.Second),
	})

	rec = authReq(http.MethodPost, "/api/settings/test-alert", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for test alert when enabled, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestBackupAndRestoreAPI(t *testing.T) {
	tempDir := t.TempDir()
	tempDB := filepath.Join(tempDir, "zeroban.db")
	_ = os.WriteFile(tempDB, []byte("sqlite test content"), 0644)
	t.Setenv("ZEROBAN_DIR", tempDir)
	t.Setenv("ZEROBAN_DB", tempDB)
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body io.Reader, contentType string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, body)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		if contentType != "" {
			req.Header.Set("Content-Type", contentType)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Download Backup
	rec := authReq(http.MethodGet, "/api/backup", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for backup download, got %d", rec.Code)
	}
	if rec.Header().Get("Content-Type") != "application/gzip" {
		t.Errorf("expected application/gzip, got %s", rec.Header().Get("Content-Type"))
	}
	backupData := rec.Body.Bytes()
	if len(backupData) == 0 {
		t.Fatal("backup archive empty")
	}

	// 2. Restore Backup
	rec = authReq(http.MethodPost, "/api/restore", bytes.NewReader(backupData), "application/gzip")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for restore, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestTelegram2FA_Flow(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	// Initial password setup
	initReq := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader([]byte(`{"username":"admin","password":"initpassword"}`)))
	initRec := httptest.NewRecorder()
	router.ServeHTTP(initRec, initReq)
	if initRec.Code != http.StatusOK {
		t.Fatalf("failed initial login: %d", initRec.Code)
	}

	var initResp LoginResponse
	_ = json.Unmarshal(initRec.Body.Bytes(), &initResp)
	token := initResp.Token

	// 1. Try to enable 2FA without Telegram bot token/chat ID -> must fail
	updateReq := httptest.NewRequest(http.MethodPut, "/api/settings", bytes.NewReader([]byte(`{"key":"telegram_2fa_enabled","value":"true"}`)))
	updateReq.Header.Set("Authorization", "Bearer "+token)
	updateRec := httptest.NewRecorder()
	router.ServeHTTP(updateRec, updateReq)
	if updateRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when enabling 2FA without telegram credentials, got %d", updateRec.Code)
	}

	// 2. Mock Telegram Bot API
	var lastSentCode string
	mockTg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]string
		_ = json.NewDecoder(r.Body).Decode(&payload)
		text := payload["text"]
		// Extract 6-digit code between <code>...</code>
		if idx := bytes.Index([]byte(text), []byte("<code>")); idx != -1 {
			end := bytes.Index([]byte(text[idx+6:]), []byte("</code>"))
			if end != -1 {
				lastSentCode = text[idx+6 : idx+6+end]
			}
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer mockTg.Close()

	// Configure Telegram settings
	_ = st.SetSetting(context.Background(), "telegram_bot_token", "123:TOKEN")
	_ = st.SetSetting(context.Background(), "telegram_chat_id", "55555")
	_ = st.SetSetting(context.Background(), "telegram_2fa_enabled", "true")

	srv.alertMgr = agent.NewAlertManager(agent.AlertManagerConfig{
		Store:  st,
		Sender: agent.NewTelegramSender(mockTg.URL, 2*time.Second),
	})

	// 3. Login with 2FA enabled -> should return requires_2fa: true and challenge_id
	loginReq := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader([]byte(`{"username":"admin","password":"initpassword"}`)))
	loginRec := httptest.NewRecorder()
	router.ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for 2fa login, got %d: %s", loginRec.Code, loginRec.Body.String())
	}

	var loginResp LoginResponse
	if err := json.Unmarshal(loginRec.Body.Bytes(), &loginResp); err != nil {
		t.Fatal(err)
	}
	if !loginResp.Requires2FA {
		t.Fatal("expected requires_2fa to be true")
	}
	if loginResp.ChallengeID == "" {
		t.Fatal("expected challenge_id to be set")
	}
	if loginResp.Token != "" {
		t.Fatal("session token should not be returned before 2FA verification")
	}
	if lastSentCode == "" || len(lastSentCode) != 6 {
		t.Fatalf("expected 6-digit OTP sent to Telegram, got: %q", lastSentCode)
	}

	// 4. Verify with wrong code -> should fail with 401
	wrongCode := "000000"
	if lastSentCode == "000000" {
		wrongCode = "111111"
	}
	vReqBody, _ := json.Marshal(Verify2FARequest{ChallengeID: loginResp.ChallengeID, Code: wrongCode})
	vReq := httptest.NewRequest(http.MethodPost, "/api/auth/2fa", bytes.NewReader(vReqBody))
	vRec := httptest.NewRecorder()
	router.ServeHTTP(vRec, vReq)
	if vRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong 2fa code, got %d", vRec.Code)
	}

	// 5. Verify with correct code -> should succeed with session token and cookie
	vReqBody, _ = json.Marshal(Verify2FARequest{ChallengeID: loginResp.ChallengeID, Code: lastSentCode})
	vReq = httptest.NewRequest(http.MethodPost, "/api/auth/2fa", bytes.NewReader(vReqBody))
	vRec = httptest.NewRecorder()
	router.ServeHTTP(vRec, vReq)
	if vRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for valid 2fa code, got %d: %s", vRec.Code, vRec.Body.String())
	}

	var finalResp LoginResponse
	_ = json.Unmarshal(vRec.Body.Bytes(), &finalResp)
	if finalResp.Token == "" {
		t.Fatal("expected session token upon successful 2FA verification")
	}

	// 6. Access protected route with the 2FA-issued token
	meReq := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	meReq.Header.Set("Authorization", "Bearer "+finalResp.Token)
	meRec := httptest.NewRecorder()
	router.ServeHTTP(meRec, meReq)
	if meRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/auth/me with 2fa token, got %d", meRec.Code)
	}

	// 7. Test Resend 2FA
	loginReq2 := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader([]byte(`{"username":"admin","password":"initpassword"}`)))
	loginRec2 := httptest.NewRecorder()
	router.ServeHTTP(loginRec2, loginReq2)
	var loginResp2 LoginResponse
	_ = json.Unmarshal(loginRec2.Body.Bytes(), &loginResp2)

	firstCode := lastSentCode
	resendBody, _ := json.Marshal(Resend2FARequest{ChallengeID: loginResp2.ChallengeID})
	resendReq := httptest.NewRequest(http.MethodPost, "/api/auth/2fa/resend", bytes.NewReader(resendBody))
	resendRec := httptest.NewRecorder()
	router.ServeHTTP(resendRec, resendReq)
	if resendRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for 2fa resend, got %d: %s", resendRec.Code, resendRec.Body.String())
	}
	if lastSentCode == "" {
		t.Fatal("expected resent code in Telegram")
	}
	_ = firstCode
}

func TestLogStreamAndClearAPI(t *testing.T) {
	srv, st := setupTestServer(t, "")
	router := srv.Router()

	hash, _ := HashPassword("adminpass")
	_ = st.SetSetting(context.Background(), "password_hash", hash)

	// Login to get token
	loginBody, _ := json.Marshal(LoginRequest{Username: "admin", Password: "adminpass"})
	loginReq := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(loginBody))
	loginRec := httptest.NewRecorder()
	router.ServeHTTP(loginRec, loginReq)
	var loginResp LoginResponse
	_ = json.Unmarshal(loginRec.Body.Bytes(), &loginResp)
	token := loginResp.Token

	// Emit a log via Broadcaster
	srv.Broadcaster().Broadcast(logging.LogEntry{
		Message: "test log event 123",
		Level:   "INFO",
	})

	// Request SSE stream with query param ?token=
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	streamReq := httptest.NewRequest(http.MethodGet, "/api/logs/stream?token="+token, nil).WithContext(ctx)
	streamRec := httptest.NewRecorder()

	go func() {
		// Cancel context after 100ms so the streaming handler exits cleanly
		time.Sleep(100 * time.Millisecond)
		cancel()
	}()

	router.ServeHTTP(streamRec, streamReq)

	if streamRec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for /api/logs/stream, got %d", streamRec.Code)
	}
	bodyStr := streamRec.Body.String()
	if !strings.Contains(bodyStr, "test log event 123") {
		t.Fatalf("expected log stream to contain 'test log event 123', got: %s", bodyStr)
	}

	// Test DELETE /api/logs clears history
	delReq := httptest.NewRequest(http.MethodDelete, "/api/logs", nil)
	delReq.Header.Set("Authorization", "Bearer "+token)
	delRec := httptest.NewRecorder()
	router.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for DELETE /api/logs, got %d", delRec.Code)
	}

	_, history, unsub := srv.Broadcaster().Subscribe(10)
	defer unsub()
	if len(history) != 0 {
		t.Fatalf("expected empty history after DELETE /api/logs, got %d", len(history))
	}
}

func TestBenchmarkAPI(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()

	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Generate benchmark token
	rec := authReq(http.MethodPost, "/api/benchmark/token", map[string]any{
		"iran_addr": "127.0.0.1",
		"port":      8443,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("create benchmark token failed: %d, %s", rec.Code, rec.Body.String())
	}

	var tokResp map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &tokResp)
	link, ok := tokResp["link"].(string)
	if !ok || !strings.HasPrefix(link, "zb-test://") {
		t.Fatalf("expected zb-test:// link, got %v", tokResp["link"])
	}

	// 2. Test Probe endpoint (public)
	probeReq := httptest.NewRequest(http.MethodPost, "/api/benchmark/probe", strings.NewReader(`{"action":"ping"}`))
	probeReq.Header.Set("Content-Type", "application/json")
	probeRec := httptest.NewRecorder()
	router.ServeHTTP(probeRec, probeReq)
	if probeRec.Code != http.StatusOK {
		t.Fatalf("probe failed: %d, %s", probeRec.Code, probeRec.Body.String())
	}

	// Probe burst
	burstReq := httptest.NewRequest(http.MethodPost, "/api/benchmark/probe", strings.NewReader(`{"action":"burst","size":65536}`))
	burstReq.Header.Set("Content-Type", "application/json")
	burstRec := httptest.NewRecorder()
	router.ServeHTTP(burstRec, burstReq)
	if burstRec.Code != http.StatusOK {
		t.Fatalf("burst probe failed: %d", burstRec.Code)
	}
	if burstRec.Body.Len() != 65536 {
		t.Errorf("expected 65536 bytes burst, got %d", burstRec.Body.Len())
	}

	// 3. Test Decode Benchmark Link
	tok, err := diag.DecodeBenchmarkToken(link)
	if err != nil {
		t.Fatalf("failed to decode link: %v", err)
	}
	if tok.IranAddr != "127.0.0.1" || tok.Port != 8443 {
		t.Errorf("unexpected decoded token: %+v", tok)
	}
}

func TestGetAmneziaWGConfig(t *testing.T) {
	srv, _ := setupTestServer(t, "")
	router := srv.Router()
	session, err := srv.sessionMgr.CreateSession("admin")
	if err != nil {
		t.Fatal(err)
	}

	authReq := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Authorization", "Bearer "+session.Token)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	tunInput := TunnelInput{
		Name:     "test-awg",
		Role:     config.RoleKharej,
		Method:   config.MethodAmneziaWG,
		IranAddr: "198.51.100.10",
		Port:     51820,
	}
	rec := authReq(http.MethodPost, "/api/tunnels", tunInput)

	if rec.Code != http.StatusCreated {
		t.Fatalf("create tunnel failed: %d: %s", rec.Code, rec.Body.String())
	}

	var created config.Tunnel
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal created tunnel: %v", err)
	}

	// 1. Fetch JSON config
	getRec := authReq(http.MethodGet, fmt.Sprintf("/api/tunnels/%d/amneziawg-config", created.ID), nil)

	if getRec.Code != http.StatusOK {
		t.Fatalf("get awg config failed: %d: %s", getRec.Code, getRec.Body.String())
	}

	var resp struct {
		Tunnel   string `json:"tunnel"`
		Filename string `json:"filename"`
		Config   string `json:"config"`
	}
	if err := json.Unmarshal(getRec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal awg config response: %v", err)
	}
	if !strings.Contains(resp.Config, "[Interface]") || !strings.Contains(resp.Config, "Jc =") || !strings.Contains(resp.Config, "H1 =") {
		t.Fatalf("config missing expected AWG fields:\n%s", resp.Config)
	}

	// 2. Fetch raw download config
	dlRec := authReq(http.MethodGet, fmt.Sprintf("/api/tunnels/%d/amneziawg-config?download=1", created.ID), nil)

	if dlRec.Code != http.StatusOK {
		t.Fatalf("download awg config failed: %d", dlRec.Code)
	}
	if !strings.Contains(dlRec.Body.String(), "[Interface]") {
		t.Fatalf("downloaded config missing [Interface]: %s", dlRec.Body.String())
	}
}



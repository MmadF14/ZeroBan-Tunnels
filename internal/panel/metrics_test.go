package panel

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func TestPrometheusMetricsAuthAndOutput(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "metrics.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	_ = st.SetSetting(ctx, "metrics_token", "prom-secret-123")
	err = st.CreateTunnel(ctx, &config.Tunnel{
		Name:     "mtun",
		Role:     config.RoleIran,
		Method:   config.MethodTLSRev,
		IranAddr: "198.51.100.2",
		Port:     8443,
		Secret:   bytes.Repeat([]byte{0x11}, config.SecretSize),
		Subnet:   "10.88.5.0/30",
		MTU:      1380,
		Enabled:  true,
	})
	if err != nil {
		t.Fatal(err)
	}

	srv, err := NewServer(ServerConfig{Store: st})
	if err != nil {
		t.Fatal(err)
	}

	// 1. Unauthenticated request must fail
	req := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	rec := httptest.NewRecorder()
	srv.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rec.Code)
	}

	// 2. Wrong Bearer token must fail
	req = httptest.NewRequest(http.MethodGet, "/metrics", nil)
	req.Header.Set("Authorization", "Bearer wrong-token")
	rec = httptest.NewRecorder()
	srv.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with wrong token, got %d", rec.Code)
	}

	// 3. Valid Bearer token succeeds and outputs Prometheus format
	req = httptest.NewRequest(http.MethodGet, "/metrics", nil)
	req.Header.Set("Authorization", "Bearer prom-secret-123")
	rec = httptest.NewRecorder()
	srv.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid bearer token, got %d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{
		"zeroban_tunnels_total 1",
		`zeroban_tunnel_enabled{tunnel="mtun",role="iran",method="tls-rev"} 1`,
		"zeroban_process_uptime_seconds",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("metrics output missing %q:\n%s", want, body)
		}
	}
}

func TestAutoSubnetNoCollision(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "subnets.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// Create 3 tunnels with empty/duplicate subnet input -> must auto-allocate 10.88.1.0/30, 10.88.2.0/30, 10.88.3.0/30
	wantSubnets := []string{"10.88.1.0/30", "10.88.2.0/30", "10.88.3.0/30"}
	for i, want := range wantSubnets {
		in := TunnelInput{
			Name:     "tun" + string(rune('a'+i)),
			Role:     config.RoleIran,
			Method:   config.MethodWSCDN,
			IranAddr: "198.51.100.1",
			Port:     50000 + i,
			Subnet:   "10.88.1.0/30", // Even if user leaves 10.88.1.0/30, must not collide!
		}
		tun, _, err := in.ToTunnel(ctx, st)
		if err != nil {
			t.Fatalf("ToTunnel %d: %v", i, err)
		}
		if tun.Subnet != want {
			t.Fatalf("tunnel %d subnet = %s, want %s", i, tun.Subnet, want)
		}
		if err := st.CreateTunnel(ctx, tun); err != nil {
			t.Fatalf("CreateTunnel %d: %v", i, err)
		}
	}
}

package kerneltun

import (
	"context"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestKernelTunCarrier_Lifecycle(t *testing.T) {
	methods := []config.Method{
		config.MethodWireGuard,
		config.MethodAmneziaWG,
		config.Method6to4,
		config.Method6to4GRE,
		config.MethodSIT,
		config.MethodIPIP,
		config.MethodGRE,
		config.MethodIP6GRE,
		config.MethodIPIP6,
		config.MethodIP6IP6,
		config.MethodXFRMIPsec,
		config.MethodFOUGRE,
		config.MethodGUEIPIP,
		config.MethodECMPLanes,
		config.MethodEoIP,
		config.MethodGRETAP,
		config.MethodIP6GRETAP,
		config.MethodVXLAN,
	}

	for _, m := range methods {
		t.Run(string(m), func(t *testing.T) {
			c, err := New(Config{
				TunnelName: "test-tun",
				Method:     m,
				Role:       config.RoleIran,
				RemoteAddr: "1.2.3.4",
				Port:       55443,
				Subnet:     "10.88.1.0/30",
				MTU:        1420,
			}, nil)
			if err != nil {
				t.Fatalf("New failed for %s: %v", m, err)
			}

			if c.State() != carrier.StateDown {
				t.Fatalf("expected state down, got %v", c.State())
			}

			ctx := context.Background()
			if err := c.Start(ctx); err != nil {
				t.Fatalf("Start failed: %v", err)
			}

			if c.State() != carrier.StateUp {
				t.Fatalf("expected state up, got %v", c.State())
			}

			// Test Send
			pkt := []byte{0x45, 0x00, 0x00, 0x20}
			if err := c.Send(pkt); err != nil {
				t.Fatalf("Send failed: %v", err)
			}

			cnt := c.Counters()
			if cnt.TxPackets != 1 || cnt.TxBytes != uint64(len(pkt)) {
				t.Fatalf("counters mismatch: %+v", cnt)
			}

			// Test Close
			if err := c.Close(); err != nil {
				t.Fatalf("Close failed: %v", err)
			}

			if c.State() != carrier.StateDown {
				t.Fatalf("expected state down after close, got %v", c.State())
			}

			if err := c.Send(pkt); err != carrier.ErrClosed {
				t.Fatalf("expected ErrClosed on Send after close, got %v", err)
			}
		})
	}
}

func TestDeriveAWGParams(t *testing.T) {
	secret1 := []byte("01234567890123456789012345678901")
	p1 := DeriveAWGParams(secret1)

	if p1.Jc < 3 || p1.Jc > 7 {
		t.Fatalf("unexpected Jc: %d", p1.Jc)
	}
	if p1.Jmin < 30 || p1.Jmin > 69 {
		t.Fatalf("unexpected Jmin: %d", p1.Jmin)
	}
	if p1.Jmax <= p1.Jmin {
		t.Fatalf("expected Jmax > Jmin, got Jmin=%d, Jmax=%d", p1.Jmin, p1.Jmax)
	}
	if p1.S1 <= 0 || p1.S2 <= 0 {
		t.Fatalf("expected S1, S2 > 0, got S1=%d, S2=%d", p1.S1, p1.S2)
	}
	if p1.H1 == 0 || p1.H2 == 0 || p1.H3 == 0 || p1.H4 == 0 {
		t.Fatalf("expected non-zero magic headers: %+v", p1)
	}

	// Determinism test
	p2 := DeriveAWGParams(secret1)
	if p1 != p2 {
		t.Fatalf("expected identical params for same secret, got %+v vs %+v", p1, p2)
	}

	// Distinct secret test
	secret2 := []byte("11234567890123456789012345678901")
	p3 := DeriveAWGParams(secret2)
	if p1 == p3 {
		t.Fatalf("expected different params for different secrets")
	}
}

func TestGenerateAWGConfig(t *testing.T) {
	tun := &config.Tunnel{
		Name:     "testawg",
		Role:     config.RoleKharej,
		Method:   config.MethodAmneziaWG,
		IranAddr: "1.2.3.4",
		Port:     51820,
		Secret:   []byte("01234567890123456789012345678901"),
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
	}

	conf, err := GenerateAWGConfig(tun, "91.107.252.220:51820", "10.88.1.0/30")
	if err != nil {
		t.Fatalf("GenerateAWGConfig failed: %v", err)
	}

	if conf == "" {
		t.Fatalf("expected non-empty config")
	}

	for _, check := range []string{"[Interface]", "Address = 10.88.1.2/32", "PrivateKey =", "Jc =", "Jmin =", "Jmax =", "S1 =", "S2 =", "H1 =", "H2 =", "H3 =", "H4 =", "[Peer]", "PublicKey =", "Endpoint = 91.107.252.220:51820", "AllowedIPs = 0.0.0.0/0, ::/0"} {
		if !strings.Contains(conf, check) {
			t.Fatalf("missing expected string %q in generated config:\n%s", check, conf)
		}
	}
}

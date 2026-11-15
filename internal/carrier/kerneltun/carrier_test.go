package kerneltun

import (
	"context"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestKernelTunCarrier_Lifecycle(t *testing.T) {
	methods := []config.Method{
		config.MethodWireGuard,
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

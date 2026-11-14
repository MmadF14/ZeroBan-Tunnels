//go:build linux && netns

package netns

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier/udpaead"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/health"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

func TestHealthCheckerNetns(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-hlth")
	nsKharej := newNS(t, "kharej-hlth")

	// Underlay veth
	setupVeth(t, nsIran, nsKharej, "192.168.230.1/24", "192.168.230.2/24")

	tunIranIP := netip.MustParseAddr("10.88.5.1")
	tunKharejIP := netip.MustParseAddr("10.88.5.2")
	const mtu = 1360
	const udpPort = 55446
	tunnelSecret := bytes.Repeat([]byte{0xaa}, config.SecretSize)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Create Tunnel on Iran
	var devIran *tun.Device
	var carrierIran *udpaead.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "hlth", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierIran, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-hlth",
			Role:              config.RoleIran,
			ListenAddr:        "192.168.230.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-hlth"}, devIran, carrierIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup tunnel iran: %v", err)
	}

	// 2. Create Tunnel on Kharej
	var devKharej *tun.Device
	var carrierKharej *udpaead.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "hlth", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierKharej, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-hlth",
			Role:              config.RoleKharej,
			ListenAddr:        "192.168.230.2",
			IranAddr:          "192.168.230.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-hlth"}, devKharej, carrierKharej, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup tunnel kharej: %v", err)
	}

	t.Cleanup(func() {
		cancel()
		_ = devIran.Close()
		_ = devKharej.Close()
		_ = carrierIran.Close()
		_ = carrierKharej.Close()
	})

	go func() {
		_ = inNS(nsIran, func() error { return engIran.Run(ctx) })
	}()
	go func() {
		_ = inNS(nsKharej, func() error { return engKharej.Run(ctx) })
	}()

	// 3. Start a service on Kharej (listening on 10.88.5.2:8080)
	var srvLn net.Listener
	err = inNS(nsKharej, func() error {
		var err error
		srvLn, err = net.Listen("tcp", "10.88.5.2:8080")
		if err != nil {
			return err
		}
		mux := http.NewServeMux()
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
		srv := &http.Server{Handler: mux}
		go func() { _ = srv.Serve(srvLn) }()
		return nil
	})
	if err != nil {
		t.Fatalf("start service kharej: %v", err)
	}

	// Wait for tunnel carrier to come up
	time.Sleep(300 * time.Millisecond)

	// 4. Setup store and health checker inside nsIran
	var st *store.Store
	var tunModel *config.Tunnel
	var forwards []config.Forward

	dbPath := t.TempDir() + "/health.db"
	st, err = store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	tunModel = &config.Tunnel{
		Name:     "hlth",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "192.168.230.1",
		Port:     udpPort,
		Secret:   tunnelSecret,
		Subnet:   "10.88.5.0/30",
		MTU:      mtu,
		Enabled:  true,
	}
	if err := st.CreateTunnel(ctx, tunModel); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	fwd := &config.Forward{
		TunnelID:   tunModel.ID,
		Proto:      config.ProtoTCP,
		PublicPort: 8080,
		DestPort:   8080,
		Mode:       config.ModePreserveIP,
		Enabled:    true,
	}
	if err := st.CreateForward(ctx, fwd); err != nil {
		t.Fatalf("create forward: %v", err)
	}
	forwards = append(forwards, *fwd)

	prober := health.NewSystemProber()
	prober.CarrierStatusFunc = func(name string) error {
		if carrierIran.State() != "up" {
			return fmt.Errorf("carrier state is %v", carrierIran.State())
		}
		return nil
	}

	checker := health.NewChecker(st, prober, 1*time.Second)

	// 5. Test L0-L3 all pass while service is running
	err = inNS(nsIran, func() error {
		// Run check twice to satisfy hysteresis (PassesBeforeUp = 2)
		checker.CheckTunnelOnce(ctx, tunModel, forwards)
		h := checker.CheckTunnelOnce(ctx, tunModel, forwards)
		if h.State != health.StateUp {
			return fmt.Errorf("expected StateUp, got %v (failed level: %s, reason: %s)",
				h.State, h.FailedLevel, h.FailureReason)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("initial health check failed: %v", err)
	}

	// 6. STOP the service on Kharej
	_ = srvLn.Close()
	time.Sleep(100 * time.Millisecond)

	// 7. Verify: L0, L1, L2 pass; L3 fails; after hysteresis state transitions to Down!
	err = inNS(nsIran, func() error {
		// First check individual probes to verify L0-L2 pass, L3 fails
		if err := prober.CheckL0(ctx, tunModel); err != nil {
			return fmt.Errorf("L0 failed: %w", err)
		}
		if err := prober.CheckL1(ctx, tunModel); err != nil {
			return fmt.Errorf("L1 failed: %w", err)
		}
		if err := prober.CheckL2(ctx, tunModel); err != nil {
			return fmt.Errorf("L2 failed: %w", err)
		}
		if err := prober.CheckL3(ctx, tunModel, forwards); err == nil {
			return fmt.Errorf("expected L3 to fail, but it passed")
		}

		// Run checker with hysteresis: 3 fails to trigger Down
		checker.CheckTunnelOnce(ctx, tunModel, forwards)
		checker.CheckTunnelOnce(ctx, tunModel, forwards)
		h := checker.CheckTunnelOnce(ctx, tunModel, forwards)

		if h.State != health.StateDown {
			return fmt.Errorf("expected StateDown, got %v", h.State)
		}
		if h.FailedLevel != "L3" {
			return fmt.Errorf("expected FailedLevel L3, got %s", h.FailedLevel)
		}

		return nil
	})
	if err != nil {
		t.Fatalf("post-stop check failed: %v", err)
	}

	// 8. Verify event was recorded in store
	events, err := st.ListEvents(ctx, store.EventFilter{TunnelID: tunModel.ID})
	if err != nil || len(events) < 2 {
		t.Fatalf("expected at least 2 events in store, got %d (err: %v)", len(events), err)
	}

	// Newest event should be the transition to DOWN
	latest := events[0]
	if latest.Level != config.LevelWarn {
		t.Errorf("latest event level = %v, want warn", latest.Level)
	}
	if !strings.Contains(latest.Message, "DOWN at level L3") {
		t.Errorf("latest event message mismatch: %s", latest.Message)
	}
}

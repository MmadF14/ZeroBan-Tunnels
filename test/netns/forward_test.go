//go:build linux && netns

package netns

import (
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/vishvananda/netlink"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/udpaead"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

func TestForwardModesNetns(t *testing.T) {
	requireRoot(t)

	nsClient := newNS(t, "client")
	nsIran := newNS(t, "iran-fwd")
	nsKharej := newNS(t, "kharej-fwd")

	// 1. Underlay networks
	// Client <-> Iran: 192.168.10.2 <-> 192.168.10.1
	setupVeth(t, nsClient, nsIran, "192.168.10.2/24", "192.168.10.1/24")

	// Set default route on client via Iran
	err := inNS(nsClient, func() error {
		gw := net.ParseIP("192.168.10.1")
		return netlink.RouteAdd(&netlink.Route{
			Gw:    gw,
			Scope: netlink.SCOPE_UNIVERSE,
		})
	})
	if err != nil {
		t.Fatalf("client default route: %v", err)
	}

	// Iran <-> Kharej underlay: 192.168.20.1 <-> 192.168.20.2
	setupVeth(t, nsIran, nsKharej, "192.168.20.1/24", "192.168.20.2/24")

	// Set default route on Kharej underlay via Iran underlay IP
	err = inNS(nsKharej, func() error {
		gw := net.ParseIP("192.168.20.1")
		return netlink.RouteAdd(&netlink.Route{
			Gw:    gw,
			Scope: netlink.SCOPE_UNIVERSE,
		})
	})
	if err != nil {
		t.Fatalf("kharej default route: %v", err)
	}

	// 2. Tunnel between Iran and Kharej
	tunIranIP := netip.MustParseAddr("10.88.4.1")
	tunKharejIP := netip.MustParseAddr("10.88.4.2")
	const mtu = 1360
	const udpPort = 55445
	tunnelSecret := bytes.Repeat([]byte{0x88}, config.SecretSize)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var devIran *tun.Device
	var carrierIran *udpaead.Carrier
	var engIran *engine.Engine

	err = inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "fwd", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierIran, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-fwd",
			Role:              config.RoleIran,
			ListenAddr:        "192.168.20.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-fwd"}, devIran, carrierIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup tunnel iran: %v", err)
	}

	var devKharej *tun.Device
	var carrierKharej *udpaead.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "fwd", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierKharej, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-fwd",
			Role:              config.RoleKharej,
			ListenAddr:        "192.168.20.2",
			IranAddr:          "192.168.20.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-fwd"}, devKharej, carrierKharej, nil)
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

	// 3. HTTP Server on Kharej
	lastSeenRemoteIP := make(chan string, 10)
	var srv *http.Server

	err = inNS(nsKharej, func() error {
		mux := http.NewServeMux()
		mux.HandleFunc("/test", func(w http.ResponseWriter, r *http.Request) {
			host, _, _ := net.SplitHostPort(r.RemoteAddr)
			lastSeenRemoteIP <- host
			w.WriteHeader(http.StatusOK)
			_, _ = io.WriteString(w, "client_ip="+host)
		})
		srv = &http.Server{Addr: "0.0.0.0:8080", Handler: mux}
		ln, err := net.Listen("tcp", srv.Addr)
		if err != nil {
			return err
		}
		go func() {
			_ = srv.Serve(ln)
		}()
		return nil
	})
	if err != nil {
		t.Fatalf("start http server kharej: %v", err)
	}
	defer func() {
		_ = srv.Close()
	}()

	time.Sleep(300 * time.Millisecond)

	fwdMgr := forward.New()

	// 4. Test Part 1: preserve-ip mode
	t.Run("preserve-ip mode", func(t *testing.T) {
		fwdConfigIran, err := forward.ParseConfig("fwd", config.RoleIran, "10.88.4.0/30", []config.Forward{
			{
				ID:         1,
				Proto:      config.ProtoTCP,
				PublicPort: 8000,
				DestPort:   8080,
				Mode:       config.ModePreserveIP,
				Enabled:    true,
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		fwdConfigKharej, err := forward.ParseConfig("fwd", config.RoleKharej, "10.88.4.0/30", nil)
		if err != nil {
			t.Fatal(err)
		}

		err = inNS(nsIran, func() error {
			return fwdMgr.Apply(ctx, fwdConfigIran)
		})
		if err != nil {
			t.Fatalf("apply iran fwd: %v", err)
		}

		err = inNS(nsKharej, func() error {
			return fwdMgr.Apply(ctx, fwdConfigKharej)
		})
		if err != nil {
			t.Fatalf("apply kharej fwd: %v", err)
		}

		// Client requests http://192.168.10.1:8000/test (Iran public IP:port)
		out, err := nsExec(nsClient, 10*time.Second, "curl", "-s", "--max-time", "3", "http://192.168.10.1:8000/test")
		if err != nil {
			t.Fatalf("curl failed in preserve-ip mode: %v\n%s", err, out)
		}

		select {
		case remoteIP := <-lastSeenRemoteIP:
			// In preserve-ip mode, the server on Kharej MUST log client ns IP (192.168.10.2)!
			if remoteIP != "192.168.10.2" {
				t.Fatalf("preserve-ip mode: got remote IP %s, want client IP 192.168.10.2", remoteIP)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("timeout waiting for server to receive request")
		}

		if !strings.Contains(string(out), "client_ip=192.168.10.2") {
			t.Fatalf("unexpected curl body: %s", out)
		}
	})

	// 5. Test Part 2: snat mode
	t.Run("snat mode", func(t *testing.T) {
		fwdConfigIranSNAT, err := forward.ParseConfig("fwd", config.RoleIran, "10.88.4.0/30", []config.Forward{
			{
				ID:         2,
				Proto:      config.ProtoTCP,
				PublicPort: 8000,
				DestPort:   8080,
				Mode:       config.ModeSNAT,
				Enabled:    true,
			},
		})
		if err != nil {
			t.Fatal(err)
		}

		err = inNS(nsIran, func() error {
			return fwdMgr.Apply(ctx, fwdConfigIranSNAT)
		})
		if err != nil {
			t.Fatalf("apply iran snat fwd: %v", err)
		}

		out, err := nsExec(nsClient, 10*time.Second, "curl", "-s", "--max-time", "3", "http://192.168.10.1:8000/test")
		if err != nil {
			t.Fatalf("curl failed in snat mode: %v\n%s", err, out)
		}

		select {
		case remoteIP := <-lastSeenRemoteIP:
			// In snat mode, the server on Kharej MUST log Iran tunnel IP (10.88.4.1)!
			if remoteIP != "10.88.4.1" {
				t.Fatalf("snat mode: got remote IP %s, want iran tunnel IP 10.88.4.1", remoteIP)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("timeout waiting for server to receive request in snat mode")
		}

		if !strings.Contains(string(out), "client_ip=10.88.4.1") {
			t.Fatalf("unexpected curl body in snat mode: %s", out)
		}
	})
}

func TestMultiPeerSpreadingNetns(t *testing.T) {
	requireRoot(t)

	nsClient := newNS(t, "cl-mp")
	nsIran := newNS(t, "ir-mp")
	nsKharejA := newNS(t, "ka-mp")
	nsKharejB := newNS(t, "kb-mp")

	// Underlays
	setupVeth(t, nsClient, nsIran, "192.168.110.2/24", "192.168.110.1/24")
	_ = inNS(nsClient, func() error {
		return netlink.RouteAdd(&netlink.Route{Gw: net.ParseIP("192.168.110.1"), Scope: netlink.SCOPE_UNIVERSE})
	})

	setupVeth(t, nsIran, nsKharejA, "192.168.120.1/24", "192.168.120.2/24")
	_ = inNS(nsKharejA, func() error {
		return netlink.RouteAdd(&netlink.Route{Gw: net.ParseIP("192.168.120.1"), Scope: netlink.SCOPE_UNIVERSE})
	})

	setupVeth(t, nsIran, nsKharejB, "192.168.130.1/24", "192.168.130.2/24")
	_ = inNS(nsKharejB, func() error {
		return netlink.RouteAdd(&netlink.Route{Gw: net.ParseIP("192.168.130.1"), Scope: netlink.SCOPE_UNIVERSE})
	})

	// Tunnels
	tunIranA_IP := netip.MustParseAddr("10.88.11.1")
	tunKharejA_IP := netip.MustParseAddr("10.88.11.2")
	tunIranB_IP := netip.MustParseAddr("10.88.12.1")
	tunKharejB_IP := netip.MustParseAddr("10.88.12.2")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Setup Tunnel A
	var devIranA, devKharejA *tun.Device
	var carrierIranA, carrierKharejA *udpaead.Carrier
	var engIranA, engKharejA *engine.Engine

	_ = inNS(nsIran, func() error {
		var err error
		devIranA, err = tun.Create(tun.Config{Name: "mpa", Local: tunIranA_IP, Peer: tunKharejA_IP, MTU: 1360})
		if err != nil {
			return err
		}
		carrierIranA, err = udpaead.New(udpaead.Config{
			TunnelName: "zb-mpa", Role: config.RoleIran, ListenAddr: "192.168.120.1", Port: 55501, Secret: testSecret, MTU: 1360,
		}, nil)
		if err != nil {
			return err
		}
		engIranA, err = engine.New(engine.Config{TunnelName: "zb-mpa"}, devIranA, carrierIranA, nil)
		return err
	})

	_ = inNS(nsKharejA, func() error {
		var err error
		devKharejA, err = tun.Create(tun.Config{Name: "mpa", Local: tunKharejA_IP, Peer: tunIranA_IP, MTU: 1360})
		if err != nil {
			return err
		}
		carrierKharejA, err = udpaead.New(udpaead.Config{
			TunnelName: "zb-mpa", Role: config.RoleKharej, ListenAddr: "192.168.120.2", IranAddr: "192.168.120.1", Port: 55501, Secret: testSecret, MTU: 1360,
		}, nil)
		if err != nil {
			return err
		}
		engKharejA, err = engine.New(engine.Config{TunnelName: "zb-mpa"}, devKharejA, carrierKharejA, nil)
		return err
	})

	// 2. Setup Tunnel B
	var devIranB, devKharejB *tun.Device
	var carrierIranB, carrierKharejB *udpaead.Carrier
	var engIranB, engKharejB *engine.Engine

	_ = inNS(nsIran, func() error {
		var err error
		devIranB, err = tun.Create(tun.Config{Name: "mpb", Local: tunIranB_IP, Peer: tunKharejB_IP, MTU: 1360})
		if err != nil {
			return err
		}
		carrierIranB, err = udpaead.New(udpaead.Config{
			TunnelName: "zb-mpb", Role: config.RoleIran, ListenAddr: "192.168.130.1", Port: 55502, Secret: testSecret, MTU: 1360,
		}, nil)
		if err != nil {
			return err
		}
		engIranB, err = engine.New(engine.Config{TunnelName: "zb-mpb"}, devIranB, carrierIranB, nil)
		return err
	})

	_ = inNS(nsKharejB, func() error {
		var err error
		devKharejB, err = tun.Create(tun.Config{Name: "mpb", Local: tunKharejB_IP, Peer: tunIranB_IP, MTU: 1360})
		if err != nil {
			return err
		}
		carrierKharejB, err = udpaead.New(udpaead.Config{
			TunnelName: "zb-mpb", Role: config.RoleKharej, ListenAddr: "192.168.130.2", IranAddr: "192.168.130.1", Port: 55502, Secret: testSecret, MTU: 1360,
		}, nil)
		if err != nil {
			return err
		}
		engKharejB, err = engine.New(engine.Config{TunnelName: "zb-mpb"}, devKharejB, carrierKharejB, nil)
		return err
	})

	t.Cleanup(func() {
		cancel()
		_ = devIranA.Close()
		_ = devKharejA.Close()
		_ = carrierIranA.Close()
		_ = carrierKharejA.Close()
		_ = devIranB.Close()
		_ = devKharejB.Close()
		_ = carrierIranB.Close()
		_ = carrierKharejB.Close()
	})

	go func() { _ = inNS(nsIran, func() error { return engIranA.Run(ctx) }) }()
	go func() { _ = inNS(nsKharejA, func() error { return engKharejA.Run(ctx) }) }()
	go func() { _ = inNS(nsIran, func() error { return engIranB.Run(ctx) }) }()
	go func() { _ = inNS(nsKharejB, func() error { return engKharejB.Run(ctx) }) }()

	for i := 0; i < 20; i++ {
		time.Sleep(50 * time.Millisecond)
		if carrierKharejA.State() == carrier.StateUp && carrierKharejB.State() == carrier.StateUp {
			break
		}
	}

	// 3. Start HTTP servers on Kharej A and Kharej B
	_ = inNS(nsKharejA, func() error {
		mux := http.NewServeMux()
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte("response-from-peer-A\n"))
		})
		s := &http.Server{Addr: "0.0.0.0:8080", Handler: mux}
		go func() { _ = s.ListenAndServe() }()
		go func() { <-ctx.Done(); _ = s.Close() }()
		return nil
	})

	_ = inNS(nsKharejB, func() error {
		mux := http.NewServeMux()
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte("response-from-peer-B\n"))
		})
		s := &http.Server{Addr: "0.0.0.0:8080", Handler: mux}
		go func() { _ = s.ListenAndServe() }()
		go func() { <-ctx.Done(); _ = s.Close() }()
		return nil
	})

	fwdMgr := forward.New()

	// Apply policy routing / return rules on Kharej A and B in SNAT mode
	cfgFwdA, _ := forward.ParseConfig("mpa", config.RoleKharej, "10.88.11.0/30", nil)
	_ = inNS(nsKharejA, func() error { return fwdMgr.Apply(ctx, cfgFwdA) })

	cfgFwdB, _ := forward.ParseConfig("mpb", config.RoleKharej, "10.88.12.0/30", nil)
	_ = inNS(nsKharejB, func() error { return fwdMgr.Apply(ctx, cfgFwdB) })

	// Setup Iran multi-peer configuration
	cfgIran := forward.Config{
		TunnelName: "mpa",
		Role:       config.RoleIran,
		Subnet:     "10.88.11.0/30",
		IranIP:     tunIranA_IP,
		KharejIP:   tunKharejA_IP,
		Forwards: []config.Forward{
			{
				ID:         1,
				Proto:      config.ProtoTCP,
				PublicPort: 9000,
				DestPort:   8080,
				Mode:       config.ModeSNAT,
				Enabled:    true,
			},
		},
		Peers: []forward.PeerConfig{
			{
				ID:          1,
				Name:        "peer-A",
				IP:          tunKharejA_IP,
				DailyBudget: 1500, // Budget to be exhausted
				UsedBytes:   0,
			},
			{
				ID:          2,
				Name:        "peer-B",
				IP:          tunKharejB_IP,
				DailyBudget: 1000000, // Large budget
				UsedBytes:   0,
			},
		},
	}

	err := inNS(nsIran, func() error {
		return fwdMgr.Apply(ctx, cfgIran)
	})
	if err != nil {
		t.Fatalf("apply iran multi-peer: %v", err)
	}

	// 4. Test flow splitting across Peer A and Peer B
	var sawA, sawB bool
	for req := 0; req < 12; req++ {
		out, err := nsExec(nsClient, 5*time.Second, "curl", "-s", "--max-time", "2", "http://192.168.110.1:9000/")
		if err == nil {
			if strings.Contains(string(out), "response-from-peer-A") {
				sawA = true
			}
			if strings.Contains(string(out), "response-from-peer-B") {
				sawB = true
			}
		}
	}

	if !sawA || !sawB {
		t.Fatalf("expected flows to split across both peers: sawA=%v, sawB=%v", sawA, sawB)
	}

	// 5. Peer A hits its volume budget -> mark exhausted and reapply
	cfgIran.Peers[0].UsedBytes = 2000
	cfgIran.Peers[0].Exhausted = true

	err = inNS(nsIran, func() error {
		return fwdMgr.Apply(ctx, cfgIran)
	})
	if err != nil {
		t.Fatalf("re-apply after budget exhausted: %v", err)
	}

	// 6. Send new flows: ALL new flows MUST go ONLY to Peer B!
	for req := 0; req < 6; req++ {
		out, err := nsExec(nsClient, 5*time.Second, "curl", "-s", "--max-time", "2", "http://192.168.110.1:9000/")
		if err != nil {
			t.Fatalf("curl after budget exhausted failed: %v\n%s", err, out)
		}
		if strings.Contains(string(out), "response-from-peer-A") {
			t.Fatalf("new flow went to Peer A after its budget was exhausted! out=%s", out)
		}
		if !strings.Contains(string(out), "response-from-peer-B") {
			t.Fatalf("expected flow to go to Peer B, got %s", out)
		}
	}
}

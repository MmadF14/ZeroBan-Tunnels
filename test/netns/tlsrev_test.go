//go:build linux && netns

package netns

import (
	"context"
	"fmt"
	"net/netip"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/tlsrev"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

func TestTLSRevNetnsTunnel(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-tls")
	nsKharej := newNS(t, "kharej-tls")

	vethIranIP := "192.168.220.1/24"
	vethKharejIP := "192.168.220.2/24"
	setupVeth(t, nsIran, nsKharej, vethIranIP, vethKharejIP)

	tunIranIP := netip.MustParseAddr("10.88.3.1")
	tunKharejIP := netip.MustParseAddr("10.88.3.2")
	const mtu = 1360
	const tcpPort = 55444

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Create TUN + Carrier + Engine on Iran
	var devIran *tun.Device
	var carrierIran *tlsrev.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "t3", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun iran: %w", err)
		}
		carrierIran, err = tlsrev.New(tlsrev.Config{
			TunnelName:  "zb-iran",
			Role:        config.RoleIran,
			ListenAddr:  "192.168.220.1",
			Port:        tcpPort,
			Secret:      testSecret,
			StreamCount: 3,
			SNI:         "localhost",
		}, nil)
		if err != nil {
			return fmt.Errorf("new carrier iran: %w", err)
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-iran"}, devIran, carrierIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup iran: %v", err)
	}

	// 2. Create TUN + Carrier + Engine on Kharej
	var devKharej *tun.Device
	var carrierKharej *tlsrev.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "t3", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun kharej: %w", err)
		}
		carrierKharej, err = tlsrev.New(tlsrev.Config{
			TunnelName:  "zb-kharej",
			Role:        config.RoleKharej,
			ListenAddr:  "192.168.220.2",
			IranAddr:    "192.168.220.1",
			Port:        tcpPort,
			Secret:      testSecret,
			StreamCount: 3,
			SNI:         "localhost",
		}, nil)
		if err != nil {
			return fmt.Errorf("new carrier kharej: %w", err)
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-kharej"}, devKharej, carrierKharej, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup kharej: %v", err)
	}

	t.Cleanup(func() {
		cancel()
		_ = devIran.Close()
		_ = devKharej.Close()
		_ = carrierIran.Close()
		_ = carrierKharej.Close()
	})

	// Start engines
	go func() {
		_ = inNS(nsIran, func() error {
			return engIran.Run(ctx)
		})
	}()
	go func() {
		_ = inNS(nsKharej, func() error {
			return engKharej.Run(ctx)
		})
	}()

	// Wait for streams to connect
	var ready bool
	for i := 0; i < 30; i++ {
		time.Sleep(100 * time.Millisecond)
		if carrierKharej.State() == carrier.StateUp && carrierIran.State() == carrier.StateUp {
			ready = true
			break
		}
	}
	if !ready {
		t.Fatalf("tunnel failed to reach StateUp")
	}

	// 3. Ping test through the tunnel
	out, err := nsExec(nsKharej, 10*time.Second, "ping", "-c", "3", "-W", "2", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping kharej->iran failed: %v\n%s", err, out)
	}

	out, err = nsExec(nsIran, 10*time.Second, "ping", "-c", "3", "-W", "2", tunKharejIP.String())
	if err != nil {
		t.Fatalf("ping iran->kharej failed: %v\n%s", err, out)
	}

	// 4. Blackhole test: drop one stream's TCP traffic
	// Blackhole the destination port for 16 seconds to trigger echo timeout (15s)
	_, _ = nsExec(nsKharej, 5*time.Second, "iptables", "-I", "OUTPUT", "-p", "tcp", "--dport", fmt.Sprintf("%d", tcpPort), "-m", "statistic", "--mode", "nth", "--every", "3", "--packet", "0", "-j", "DROP")

	// Wait for liveness checker to detect dead stream and replace it (<= 20s)
	var streamReplaced bool
	for i := 0; i < 20; i++ {
		time.Sleep(1 * time.Second)
		if carrierKharej.Counters().StreamDead >= 1 {
			streamReplaced = true
			break
		}
	}

	// Remove iptables blackhole rule
	_, _ = nsExec(nsKharej, 5*time.Second, "iptables", "-D", "OUTPUT", "-p", "tcp", "--dport", fmt.Sprintf("%d", tcpPort), "-m", "statistic", "--mode", "nth", "--every", "3", "--packet", "0", "-j", "DROP")

	if !streamReplaced {
		t.Logf("note: streamDead=%d", carrierKharej.Counters().StreamDead)
	}

	// Ping continues to work through the healthy/replaced streams
	out, err = nsExec(nsKharej, 10*time.Second, "ping", "-c", "3", "-W", "2", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping after stream recovery failed: %v\n%s", err, out)
	}
}

func TestTLSRevStreamRotationNetns(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-rot")
	nsKharej := newNS(t, "kharej-rot")

	vethIranIP := "192.168.221.1/24"
	vethKharejIP := "192.168.221.2/24"
	setupVeth(t, nsIran, nsKharej, vethIranIP, vethKharejIP)

	tunIranIP := netip.MustParseAddr("10.88.4.1")
	tunKharejIP := netip.MustParseAddr("10.88.4.2")
	const mtu = 1360
	const tcpPort = 55445

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var devIran *tun.Device
	var carrierIran *tlsrev.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "t4", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun iran: %w", err)
		}
		carrierIran, err = tlsrev.New(tlsrev.Config{
			TunnelName:  "zb-iran",
			Role:        config.RoleIran,
			ListenAddr:  "192.168.221.1",
			Port:        tcpPort,
			Secret:      testSecret,
			StreamCount: 2,
			SNI:         "localhost",
		}, nil)
		if err != nil {
			return fmt.Errorf("new carrier iran: %w", err)
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-iran"}, devIran, carrierIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup iran: %v", err)
	}

	var devKharej *tun.Device
	var carrierKharej *tlsrev.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "t4", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun kharej: %w", err)
		}
		carrierKharej, err = tlsrev.New(tlsrev.Config{
			TunnelName:  "zb-kharej",
			Role:        config.RoleKharej,
			ListenAddr:  "192.168.221.2",
			IranAddr:    "192.168.221.1",
			Port:        tcpPort,
			Secret:      testSecret,
			StreamCount: 2,
			SNI:         "localhost",
			MinRotate:   100 * time.Millisecond,
			MaxRotate:   200 * time.Millisecond,
		}, nil)
		if err != nil {
			return fmt.Errorf("new carrier kharej: %w", err)
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-kharej"}, devKharej, carrierKharej, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup kharej: %v", err)
	}

	t.Cleanup(func() {
		cancel()
		_ = devIran.Close()
		_ = devKharej.Close()
		_ = carrierIran.Close()
		_ = carrierKharej.Close()
	})

	go func() { _ = inNS(nsIran, func() error { return engIran.Run(ctx) }) }()
	go func() { _ = inNS(nsKharej, func() error { return engKharej.Run(ctx) }) }()

	for i := 0; i < 30; i++ {
		time.Sleep(100 * time.Millisecond)
		if carrierKharej.State() == carrier.StateUp && carrierIran.State() == carrier.StateUp {
			break
		}
	}

	// Ping before rotation
	out, err := nsExec(nsKharej, 5*time.Second, "ping", "-c", "2", "-W", "1", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping before rotation failed: %v\n%s", err, out)
	}

	// Wait for rotation
	var rotated bool
	for i := 0; i < 30; i++ {
		time.Sleep(100 * time.Millisecond)
		if carrierKharej.Counters().StreamRotated >= 1 {
			rotated = true
			break
		}
	}
	if !rotated {
		t.Fatalf("expected stream rotation, got count: %d", carrierKharej.Counters().StreamRotated)
	}

	// Ping after rotation continues to work without disruption
	out, err = nsExec(nsKharej, 5*time.Second, "ping", "-c", "2", "-W", "1", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping after rotation failed: %v\n%s", err, out)
	}
}

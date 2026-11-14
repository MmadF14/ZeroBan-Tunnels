//go:build linux && netns

package netns

import (
	"bytes"
	"context"
	"fmt"
	"net/netip"
	"os"
	"testing"
	"time"

	"github.com/vishvananda/netlink"
	vnetns "github.com/vishvananda/netns"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/udpaead"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

var testSecret = bytes.Repeat([]byte{0x55}, config.SecretSize)

// setupVeth creates a veth pair connecting nsA and nsB with IP addresses.
func setupVeth(t *testing.T, nsA, nsB, ipA, ipB string) {
	t.Helper()

	hA, err := vnetns.GetFromName(nsA)
	if err != nil {
		t.Fatalf("get nsA %s: %v", nsA, err)
	}
	defer hA.Close()

	hB, err := vnetns.GetFromName(nsB)
	if err != nil {
		t.Fatalf("get nsB %s: %v", nsB, err)
	}
	defer hB.Close()

	vethNameA := fmt.Sprintf("veth-a-%d", os.Getpid())
	vethNameB := fmt.Sprintf("veth-b-%d", os.Getpid())

	veth := &netlink.Veth{
		LinkAttrs: netlink.LinkAttrs{Name: vethNameA, Namespace: netlink.NsFd(hA)},
		PeerName:  vethNameB,
	}

	if err := netlink.LinkAdd(veth); err != nil {
		t.Fatalf("LinkAdd veth: %v", err)
	}

	// Move peer into nsB
	peer, err := netlink.LinkByName(vethNameB)
	if err != nil {
		t.Fatalf("find peer veth: %v", err)
	}
	if err := netlink.LinkSetNsFd(peer, int(hB)); err != nil {
		t.Fatalf("move peer to nsB: %v", err)
	}

	// Configure in nsA
	err = inNS(nsA, func() error {
		link, err := netlink.LinkByName(vethNameA)
		if err != nil {
			return err
		}
		addr, _ := netlink.ParseAddr(ipA)
		if err := netlink.AddrAdd(link, addr); err != nil {
			return err
		}
		return netlink.LinkSetUp(link)
	})
	if err != nil {
		t.Fatalf("configure veth in nsA: %v", err)
	}

	// Configure in nsB
	err = inNS(nsB, func() error {
		link, err := netlink.LinkByName(vethNameB)
		if err != nil {
			return err
		}
		addr, _ := netlink.ParseAddr(ipB)
		if err := netlink.AddrAdd(link, addr); err != nil {
			return err
		}
		return netlink.LinkSetUp(link)
	})
	if err != nil {
		t.Fatalf("configure veth in nsB: %v", err)
	}
}

func TestUDPAEADNetnsTunnel(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran")
	nsKharej := newNS(t, "kharej")

	vethIranIP := "192.168.210.1/24"
	vethKharejIP := "192.168.210.2/24"
	setupVeth(t, nsIran, nsKharej, vethIranIP, vethKharejIP)

	tunIranIP := netip.MustParseAddr("10.88.2.1")
	tunKharejIP := netip.MustParseAddr("10.88.2.2")
	const mtu = 1360
	const udpPort = 55443

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Create TUN + Carrier + Engine on Iran
	var devIran *tun.Device
	var carrierIran *udpaead.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "t2", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun iran: %w", err)
		}
		carrierIran, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-iran",
			Role:              config.RoleIran,
			Profile:           udpaead.ProfilePlain,
			ListenAddr:        "192.168.210.1",
			Port:              udpPort,
			Secret:            testSecret,
			MTU:               mtu,
			DeadAfter:         2 * time.Second,
			KeepaliveInterval: 500 * time.Millisecond,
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
	var carrierKharej *udpaead.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "t2", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun kharej: %w", err)
		}
		carrierKharej, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-kharej",
			Role:              config.RoleKharej,
			Profile:           udpaead.ProfilePlain,
			ListenAddr:        "192.168.210.2",
			IranAddr:          "192.168.210.1",
			Port:              udpPort,
			Secret:            testSecret,
			MTU:               mtu,
			DeadAfter:         2 * time.Second,
			KeepaliveInterval: 500 * time.Millisecond,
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

	// Start engines inside their respective namespaces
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

	time.Sleep(300 * time.Millisecond)

	// 3. Test ping through tunnel from Kharej to Iran
	out, err := nsExec(nsKharej, 10*time.Second, "ping", "-c", "3", "-W", "2", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping kharej->iran failed: %v\n%s", err, out)
	}

	// Test ping through tunnel from Iran to Kharej
	out, err = nsExec(nsIran, 10*time.Second, "ping", "-c", "3", "-W", "2", tunKharejIP.String())
	if err != nil {
		t.Fatalf("ping iran->kharej failed: %v\n%s", err, out)
	}

	// 4. Test link drop and dead-peer detection:
	// Take down veth interface in Iran to block all UDP traffic
	err = inNS(nsIran, func() error {
		vethNameA := fmt.Sprintf("veth-a-%d", os.Getpid())
		link, err := netlink.LinkByName(vethNameA)
		if err != nil {
			return err
		}
		return netlink.LinkSetDown(link)
	})
	if err != nil {
		t.Fatalf("set veth down: %v", err)
	}

	// Wait > DeadAfter (2s)
	time.Sleep(2500 * time.Millisecond)

	if carrierIran.State() != carrier.StateDown {
		t.Errorf("iran carrier state after drop = %v, want down", carrierIran.State())
	}

	// 5. Restore the link
	err = inNS(nsIran, func() error {
		vethNameA := fmt.Sprintf("veth-a-%d", os.Getpid())
		link, err := netlink.LinkByName(vethNameA)
		if err != nil {
			return err
		}
		return netlink.LinkSetUp(link)
	})
	if err != nil {
		t.Fatalf("set veth up: %v", err)
	}

	// Ping again through the tunnel
	out, err = nsExec(nsKharej, 10*time.Second, "ping", "-c", "3", "-W", "2", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping after link restore failed: %v\n%s", err, out)
	}

	if carrierIran.State() != carrier.StateUp {
		t.Errorf("iran carrier state after restore = %v, want up", carrierIran.State())
	}
}

func TestUDPAEADPortHoppingNetns(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-hop")
	nsKharej := newNS(t, "kharej-hop")

	vethIranIP := "192.168.211.1/24"
	vethKharejIP := "192.168.211.2/24"
	setupVeth(t, nsIran, nsKharej, vethIranIP, vethKharejIP)

	tunIranIP := netip.MustParseAddr("10.88.5.1")
	tunKharejIP := netip.MustParseAddr("10.88.5.2")
	const mtu = 1420
	const udpPort = 44200
	const hopInterval = 200 * time.Millisecond
	const hopRange = 20

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var devIran *tun.Device
	var carrierIran *udpaead.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "t5", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun iran: %w", err)
		}
		carrierIran, err = udpaead.New(udpaead.Config{
			TunnelName:  "zb-iran",
			Role:        config.RoleIran,
			Profile:     udpaead.ProfilePlain,
			ListenAddr:  "192.168.211.1",
			Port:        udpPort,
			Secret:      testSecret,
			MTU:         mtu,
			HopInterval: hopInterval,
			HopRange:    hopRange,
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
	var carrierKharej *udpaead.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "t5", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun kharej: %w", err)
		}
		carrierKharej, err = udpaead.New(udpaead.Config{
			TunnelName:  "zb-kharej",
			Role:        config.RoleKharej,
			Profile:     udpaead.ProfilePlain,
			ListenAddr:  "192.168.211.2",
			IranAddr:    "192.168.211.1",
			Port:        udpPort,
			Secret:      testSecret,
			MTU:         mtu,
			HopInterval: hopInterval,
			HopRange:    hopRange,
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

	for i := 0; i < 20; i++ {
		time.Sleep(50 * time.Millisecond)
		if carrierKharej.State() == carrier.StateUp && carrierIran.State() == carrier.StateUp {
			break
		}
	}

	// Ping before hop
	out, err := nsExec(nsKharej, 5*time.Second, "ping", "-c", "2", "-W", "1", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping before hop failed: %v\n%s", err, out)
	}

	// Wait for hop
	var hopped bool
	for i := 0; i < 30; i++ {
		time.Sleep(50 * time.Millisecond)
		if carrierKharej.Counters().HopSwitch >= 1 {
			hopped = true
			break
		}
	}
	if !hopped {
		t.Fatalf("expected hop switch, got: %d", carrierKharej.Counters().HopSwitch)
	}

	// Ping after hop continues cleanly
	out, err = nsExec(nsKharej, 5*time.Second, "ping", "-c", "2", "-W", "1", tunIranIP.String())
	if err != nil {
		t.Fatalf("ping after hop failed: %v\n%s", err, out)
	}
}

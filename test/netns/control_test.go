//go:build linux && netns

package netns

import (
	"bytes"
	"context"
	"net/netip"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/udpaead"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

type staticCountersProvider struct {
	val uint64
}

func (s *staticCountersProvider) GetCounters(ctx context.Context, tunnelName string) (map[string]uint64, error) {
	return map[string]uint64{
		"rx_packets": s.val,
		"tx_packets": s.val * 2,
	}, nil
}

func TestControlChannelNetns(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-ctl")
	nsKharej := newNS(t, "kharej-ctl")

	// Underlay veth
	setupVeth(t, nsIran, nsKharej, "192.168.240.1/24", "192.168.240.2/24")

	tunIranIP := netip.MustParseAddr("10.88.7.1")
	tunKharejIP := netip.MustParseAddr("10.88.7.2")
	const mtu = 1360
	const udpPort = 55678
	tunnelSecret := bytes.Repeat([]byte{0x77}, config.SecretSize)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Setup Tunnel on Iran
	var devIran *tun.Device
	var carrierIran *udpaead.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: "ctl", Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierIran, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-ctl",
			Role:              config.RoleIran,
			ListenAddr:        "192.168.240.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			Profile:           "plain",
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-ctl"}, devIran, carrierIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup tunnel iran: %v", err)
	}

	// 2. Setup Tunnel on Kharej
	var devKharej *tun.Device
	var carrierKharej *udpaead.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: "ctl", Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return err
		}
		carrierKharej, err = udpaead.New(udpaead.Config{
			TunnelName:        "zb-ctl",
			Role:              config.RoleKharej,
			ListenAddr:        "192.168.240.2",
			IranAddr:          "192.168.240.1",
			Port:              udpPort,
			Secret:            tunnelSecret,
			Profile:           "plain",
			MTU:               mtu,
			DeadAfter:         5 * time.Second,
			KeepaliveInterval: 1 * time.Second,
		}, nil)
		if err != nil {
			return err
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-ctl"}, devKharej, carrierKharej, nil)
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

	// 3. Start Control Server on Kharej listening on 10.88.7.2:5188
	countersProvider := &staticCountersProvider{val: 999}
	banChecker := &agent.IPTablesBanChecker{}

	var ctlServer *agent.ControlServer
	err = inNS(nsKharej, func() error {
		ctlServer = agent.NewControlServer(agent.ControlServerConfig{
			TunnelName: "ctl",
			Role:       config.RoleKharej,
			Secret:     tunnelSecret,
			ListenAddr: "10.88.7.2:5188",
		}, countersProvider, banChecker, nil)
		return ctlServer.Start()
	})
	if err != nil {
		t.Fatalf("start control server on kharej: %v", err)
	}
	defer func() {
		_ = ctlServer.Stop(context.Background())
	}()

	// Wait for tunnel data-plane handshake
	time.Sleep(300 * time.Millisecond)

	// 4. Run tests from Iran netns using ControlClient
	ctlClient := agent.NewControlClient("10.88.7.2:5188", tunnelSecret, 3*time.Second)

	// Ping check
	err = inNS(nsIran, func() error {
		resp, err := ctlClient.Ping(ctx)
		if err != nil {
			return err
		}
		if !resp.Pong || resp.Role != config.RoleKharej {
			t.Fatalf("unexpected ping response: %+v", resp)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("Ping over tunnel failed: %v", err)
	}

	// Clock check
	err = inNS(nsIran, func() error {
		skew, err := ctlClient.ClockSkew(ctx)
		if err != nil {
			return err
		}
		if skew < -time.Second || skew > time.Second {
			t.Fatalf("unexpected clock skew: %v", skew)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("ClockSkew over tunnel failed: %v", err)
	}

	// Counters check
	err = inNS(nsIran, func() error {
		cnts, err := ctlClient.Counters(ctx)
		if err != nil {
			return err
		}
		if cnts["rx_packets"] != 999 {
			t.Fatalf("unexpected rx_packets counter: %v", cnts["rx_packets"])
		}
		return nil
	})
	if err != nil {
		t.Fatalf("Counters over tunnel failed: %v", err)
	}

	// Ban check (initially unbanned)
	err = inNS(nsIran, func() error {
		rep, err := ctlClient.BanCheck(ctx, tunIranIP)
		if err != nil {
			return err
		}
		if rep.Banned {
			t.Fatalf("expected not banned, got banned: %+v", rep)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("initial BanCheck failed: %v", err)
	}

	// Inject a ban rule on Kharej: block Iran tunnel IP
	err = inNS(nsKharej, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-I", "INPUT", "-s", tunIranIP.String()+"/32", "-j", "DROP")
		return err
	})
	if err != nil {
		t.Fatalf("inject ban rule: %v", err)
	}

	// Now check ban status again (via BanCheck)
	err = inNS(nsKharej, func() error {
		// Run check using checker directly on Kharej or via client before rule blocks traffic
		rep, err := banChecker.CheckBan(ctx, tunIranIP)
		if err != nil {
			return err
		}
		if !rep.Banned {
			t.Fatalf("expected banned true after rule injection")
		}
		return nil
	})
	if err != nil {
		t.Fatalf("BanCheck after rule injection failed: %v", err)
	}
}

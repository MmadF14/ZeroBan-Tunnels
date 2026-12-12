//go:build linux && netns

package netns

import (
	"context"
	"fmt"
	"net/netip"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/rathole"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/ssaead"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/wscdn"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/engine"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

func runCarrierNetnsPingTest(
	t *testing.T,
	label string,
	tunName string,
	vethSubnet string,
	tunIranStr, tunKharejStr string,
	newIran func(listenIP string) (carrier.Carrier, error),
	newKharej func(iranIP string) (carrier.Carrier, error),
) {
	t.Helper()
	requireRoot(t)

	nsIran := newNS(t, "iran-"+label)
	nsKharej := newNS(t, "kharej-"+label)

	iranVethIP := vethSubnet + ".1"
	kharejVethIP := vethSubnet + ".2"
	setupVeth(t, nsIran, nsKharej, iranVethIP+"/24", kharejVethIP+"/24")

	tunIranIP := netip.MustParseAddr(tunIranStr)
	tunKharejIP := netip.MustParseAddr(tunKharejStr)
	const mtu = 1360

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var devIran *tun.Device
	var cIran carrier.Carrier
	var engIran *engine.Engine

	err := inNS(nsIran, func() error {
		var err error
		devIran, err = tun.Create(tun.Config{Name: tunName, Local: tunIranIP, Peer: tunKharejIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun iran: %w", err)
		}
		cIran, err = newIran(iranVethIP)
		if err != nil {
			return fmt.Errorf("new carrier iran: %w", err)
		}
		engIran, err = engine.New(engine.Config{TunnelName: "zb-" + label + "-iran"}, devIran, cIran, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup iran: %v", err)
	}

	var devKharej *tun.Device
	var cKharej carrier.Carrier
	var engKharej *engine.Engine

	err = inNS(nsKharej, func() error {
		var err error
		devKharej, err = tun.Create(tun.Config{Name: tunName, Local: tunKharejIP, Peer: tunIranIP, MTU: mtu})
		if err != nil {
			return fmt.Errorf("create tun kharej: %w", err)
		}
		cKharej, err = newKharej(iranVethIP)
		if err != nil {
			return fmt.Errorf("new carrier kharej: %w", err)
		}
		engKharej, err = engine.New(engine.Config{TunnelName: "zb-" + label + "-kharej"}, devKharej, cKharej, nil)
		return err
	})
	if err != nil {
		t.Fatalf("setup kharej: %v", err)
	}

	t.Cleanup(func() {
		cancel()
		_ = devIran.Close()
		_ = devKharej.Close()
		_ = cIran.Close()
		_ = cKharej.Close()
	})

	go func() {
		_ = inNS(nsIran, func() error { return engIran.Run(ctx) })
	}()
	go func() {
		_ = inNS(nsKharej, func() error { return engKharej.Run(ctx) })
	}()

	var ready bool
	for i := 0; i < 40; i++ {
		time.Sleep(100 * time.Millisecond)
		if cIran.State() == carrier.StateUp && cKharej.State() == carrier.StateUp {
			ready = true
			break
		}
	}
	if !ready {
		t.Fatalf("%s tunnel failed to reach StateUp (iran=%s kharej=%s)", label, cIran.State(), cKharej.State())
	}

	out, err := nsExec(nsKharej, 10*time.Second, "ping", "-c", "3", "-W", "2", tunIranIP.String())
	if err != nil {
		t.Fatalf("%s ping kharej->iran failed: %v\n%s", label, err, out)
	}

	out, err = nsExec(nsIran, 10*time.Second, "ping", "-c", "3", "-W", "2", tunKharejIP.String())
	if err != nil {
		t.Fatalf("%s ping iran->kharej failed: %v\n%s", label, err, out)
	}
}

func TestWSCDNNetnsTunnel(t *testing.T) {
	const port = 55451
	runCarrierNetnsPingTest(
		t, "wscdn", "ws1", "192.168.221", "10.88.21.1", "10.88.21.2",
		func(listenIP string) (carrier.Carrier, error) {
			return wscdn.New(wscdn.Config{
				TunnelName: "zb-wscdn",
				Role:       config.RoleIran,
				ListenAddr: listenIP,
				Port:       port,
				Secret:     testSecret,
				UseTLS:     true,
				SNI:        "localhost",
			}, nil)
		},
		func(iranIP string) (carrier.Carrier, error) {
			return wscdn.New(wscdn.Config{
				TunnelName:  "zb-wscdn",
				Role:        config.RoleKharej,
				IranAddr:    iranIP,
				Port:        port,
				Secret:      testSecret,
				UseTLS:      true,
				InsecureTLS: true,
				SNI:         "localhost",
			}, nil)
		},
	)
}

func TestSSAEADNetnsTunnel(t *testing.T) {
	const port = 55452
	runCarrierNetnsPingTest(
		t, "ssaead", "ss1", "192.168.222", "10.88.22.1", "10.88.22.2",
		func(listenIP string) (carrier.Carrier, error) {
			return ssaead.New(ssaead.Config{
				TunnelName: "zb-ssaead",
				Role:       config.RoleIran,
				ListenAddr: listenIP,
				Port:       port,
				Secret:     testSecret,
			}, nil)
		},
		func(iranIP string) (carrier.Carrier, error) {
			return ssaead.New(ssaead.Config{
				TunnelName: "zb-ssaead",
				Role:       config.RoleKharej,
				IranAddr:   iranIP,
				Port:       port,
				Secret:     testSecret,
			}, nil)
		},
	)
}

func TestRatholeNetnsTunnel(t *testing.T) {
	const port = 55453
	runCarrierNetnsPingTest(
		t, "rathole", "rh1", "192.168.223", "10.88.23.1", "10.88.23.2",
		func(listenIP string) (carrier.Carrier, error) {
			return rathole.New(rathole.Config{
				TunnelName: "zb-rathole",
				Role:       config.RoleIran,
				ListenAddr: listenIP,
				Port:       port,
				Secret:     testSecret,
				PoolSize:   3,
			}, nil)
		},
		func(iranIP string) (carrier.Carrier, error) {
			return rathole.New(rathole.Config{
				TunnelName: "zb-rathole",
				Role:       config.RoleKharej,
				IranAddr:   iranIP,
				Port:       port,
				Secret:     testSecret,
				PoolSize:   3,
			}, nil)
		},
	)
}

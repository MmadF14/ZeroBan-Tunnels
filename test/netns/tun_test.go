//go:build linux && netns

package netns

import (
	"errors"
	"net/netip"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/vishvananda/netlink"

	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

// pipe copies packets between two TUN devices, standing in for a carrier.
type pipe struct {
	aToB, bToA atomic.Int64
	wg         sync.WaitGroup
}

func startPipe(t *testing.T, a, b *tun.Device) *pipe {
	p := &pipe{}
	p.wg.Add(2)
	go p.copy(t, a, b, &p.aToB)
	go p.copy(t, b, a, &p.bToA)
	return p
}

func (p *pipe) copy(t *testing.T, from, to *tun.Device, count *atomic.Int64) {
	defer p.wg.Done()
	buf := make([]byte, 65535)
	for {
		n, err := from.Read(buf)
		if err != nil {
			if !errors.Is(err, os.ErrClosed) {
				t.Errorf("pipe read %s: %v", from.Name(), err)
			}
			return
		}
		if _, err := to.Write(buf[:n]); err != nil {
			if !errors.Is(err, os.ErrClosed) {
				t.Errorf("pipe write %s: %v", to.Name(), err)
			}
			return
		}
		count.Add(1)
	}
}

func createIn(t *testing.T, ns string, cfg tun.Config) *tun.Device {
	t.Helper()
	var dev *tun.Device
	err := inNS(ns, func() error {
		var err error
		dev, err = tun.Create(cfg)
		return err
	})
	if err != nil {
		t.Fatalf("create %s in %s: %v", cfg.IfaceName(), ns, err)
	}
	return dev
}

func TestTUNPairPing(t *testing.T) {
	requireRoot(t)
	nsA, nsB := newNS(t, "a"), newNS(t, "b")
	ipA, ipB := netip.MustParseAddr("10.88.1.1"), netip.MustParseAddr("10.88.1.2")
	const mtu = 1400

	devA := createIn(t, nsA, tun.Config{Name: "t1", Local: ipA, Peer: ipB, MTU: mtu})
	devB := createIn(t, nsB, tun.Config{Name: "t1", Local: ipB, Peer: ipA, MTU: mtu})
	closed := map[*tun.Device]bool{}
	closeDev := func(d *tun.Device) {
		if closed[d] {
			return
		}
		closed[d] = true
		if err := d.Close(); err != nil {
			t.Errorf("close %s: %v", d.Name(), err)
		}
	}
	t.Cleanup(func() { closeDev(devA); closeDev(devB) })

	t.Run("link configured", func(t *testing.T) {
		link, addrs, err := linkIn(nsA, "zb-t1")
		if err != nil {
			t.Fatal(err)
		}
		attrs := link.Attrs()
		if attrs.MTU != mtu || attrs.Flags&(1<<0) == 0 { // net.FlagUp
			t.Errorf("mtu=%d flags=%v, want mtu %d and up", attrs.MTU, attrs.Flags, mtu)
		}
		if len(addrs) != 1 || !addrs[0].IP.Equal(ipA.AsSlice()) || addrs[0].Peer == nil ||
			!addrs[0].Peer.IP.Equal(ipB.AsSlice()) {
			t.Errorf("addrs = %v, want %v peer %v", addrs, ipA, ipB)
		}
	})

	p := startPipe(t, devA, devB)

	tests := []struct {
		name   string
		ns     string
		args   []string
		wantOK bool
	}{
		{"ping a->b", nsA, []string{"ping", "-c", "3", "-i", "0.2", "-W", "2", ipB.String()}, true},
		{"ping b->a", nsB, []string{"ping", "-c", "3", "-i", "0.2", "-W", "2", ipA.String()}, true},
		// 1300 + 28 header bytes fits in MTU 1400 with DF set.
		{"large ping fits mtu", nsA, []string{"ping", "-c", "2", "-W", "2", "-M", "do", "-s", "1300", ipB.String()}, true},
		// 1400 + 28 > MTU with DF set: must not pass.
		{"ping over mtu refused", nsA, []string{"ping", "-c", "1", "-W", "2", "-M", "do", "-s", "1400", ipB.String()}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			out, err := nsExec(tt.ns, 15*time.Second, tt.args...)
			if tt.wantOK && err != nil {
				t.Fatalf("%v failed: %v\n%s", tt.args, err, out)
			}
			if !tt.wantOK && err == nil {
				t.Fatalf("%v succeeded, want failure\n%s", tt.args, out)
			}
			t.Logf("%s", lastLine(out))
		})
	}

	if a, b := p.aToB.Load(), p.bToA.Load(); a < 7 || b < 7 {
		t.Errorf("pipe carried a->b=%d b->a=%d packets, want >= 7 each", a, b)
	}

	t.Run("duplicate name refused", func(t *testing.T) {
		err := inNS(nsB, func() error {
			d, err := tun.Create(tun.Config{Name: "t1", Local: ipB, Peer: ipA, MTU: mtu})
			if err == nil {
				return errors.Join(errors.New("second zb-t1 created"), d.Close())
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	})

	t.Run("close removes device", func(t *testing.T) {
		closeDev(devA)
		closeDev(devB)
		p.wg.Wait() // pipe goroutines exit on os.ErrClosed
		var nf netlink.LinkNotFoundError
		if _, _, err := linkIn(nsA, "zb-t1"); !errors.As(err, &nf) {
			t.Fatalf("zb-t1 still present after close: %v", err)
		}
	})
}

func lastLine(b []byte) string {
	s := string(b)
	for len(s) > 0 && s[len(s)-1] == '\n' {
		s = s[:len(s)-1]
	}
	for i := len(s) - 1; i >= 0; i-- {
		if s[i] == '\n' {
			return s[i+1:]
		}
	}
	return s
}

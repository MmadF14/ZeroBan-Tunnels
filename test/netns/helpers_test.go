//go:build linux && netns

package netns

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"testing"
	"time"

	"github.com/vishvananda/netlink"
	vnetns "github.com/vishvananda/netns"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

func requireRoot(t *testing.T) {
	t.Helper()
	if os.Geteuid() != 0 {
		t.Fatal("netns tests need root: sudo -E go test -tags netns ./test/netns/...")
	}
}

// newNS creates a named network namespace (visible to `ip netns exec`) and
// removes it when the test ends.
func newNS(t *testing.T, prefix string) string {
	t.Helper()
	name := fmt.Sprintf("zbt-%s-%d", prefix, os.Getpid())
	err := onLockedThread(func() error {
		h, err := vnetns.NewNamed(name) // also moves this thread into it
		if err != nil {
			return err
		}
		return h.Close()
	})
	if err != nil {
		t.Fatalf("create netns %s: %v", name, err)
	}
	t.Cleanup(func() {
		if err := vnetns.DeleteNamed(name); err != nil {
			t.Errorf("delete netns %s: %v", name, err)
		}
	})
	return name
}

// inNS runs fn on an OS thread switched into namespace ns. The thread is
// discarded afterwards so the namespace switch never leaks.
func inNS(ns string, fn func() error) error {
	return onLockedThread(func() error {
		h, err := vnetns.GetFromName(ns)
		if err != nil {
			return fmt.Errorf("open netns %s: %w", ns, err)
		}
		defer h.Close()
		if err := vnetns.Set(h); err != nil {
			return fmt.Errorf("enter netns %s: %w", ns, err)
		}
		return fn()
	})
}

func onLockedThread(fn func() error) error {
	done := make(chan error, 1)
	go func() {
		runtime.LockOSThread() // never unlocked: the thread exits with the goroutine
		done <- fn()
	}()
	return <-done
}

// linkIn looks up an interface inside namespace ns.
func linkIn(ns, name string) (netlink.Link, []netlink.Addr, error) {
	h, err := vnetns.GetFromName(ns)
	if err != nil {
		return nil, nil, err
	}
	defer h.Close()
	nh, err := netlink.NewHandleAt(h)
	if err != nil {
		return nil, nil, err
	}
	defer nh.Close()
	link, err := nh.LinkByName(name)
	if err != nil {
		return nil, nil, err
	}
	addrs, err := nh.AddrList(link, netlink.FAMILY_V4)
	return link, addrs, err
}

// nsExec runs a command inside namespace ns and returns its stdout.
func nsExec(ns string, timeout time.Duration, args ...string) ([]byte, error) {
	return sysutil.Run(context.Background(), timeout, "ip", append([]string{"netns", "exec", ns}, args...)...)
}

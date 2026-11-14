//go:build linux && netns

package netns

import (
	"context"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/diag"
	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

func TestBanDetectorNetns(t *testing.T) {
	requireRoot(t)

	nsKharej := newNS(t, "kharej-ban")
	ctx := context.Background()

	peerIP := netip.MustParseAddr("10.88.1.1")
	detector := diag.NewBanDetector()

	// 1. Initially unbanned
	err := inNS(nsKharej, func() error {
		res, err := detector.DetectBan(ctx, peerIP)
		if err != nil {
			return err
		}
		if res.Banned {
			t.Fatalf("expected initially not banned, got: %+v", res)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("initial detect ban failed: %v", err)
	}

	// 2. Add iptables REJECT rule as specified in TASKS.md:
	// "add iptables -I INPUT -s 10.88.1.1 -p tcp -j REJECT on kharej -> ban detector reports it."
	err = inNS(nsKharej, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-I", "INPUT", "-s", "10.88.1.1", "-p", "tcp", "-j", "REJECT")
		return err
	})
	if err != nil {
		t.Fatalf("iptables -I INPUT failed: %v", err)
	}

	// 3. Verify ban detector reports it
	err = inNS(nsKharej, func() error {
		res, err := detector.DetectBan(ctx, peerIP)
		if err != nil {
			return err
		}
		if !res.Banned {
			t.Fatalf("expected banned to be true, got false")
		}
		if len(res.MatchedRules) == 0 {
			t.Fatalf("expected matched rules to contain rule, got empty")
		}
		rule := res.MatchedRules[0]
		if !strings.Contains(rule, "10.88.1.1") || !strings.Contains(rule, "REJECT") {
			t.Errorf("unexpected matched rule: %s", rule)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("detect ban after rule injection failed: %v", err)
	}

	// 4. Remove rule and verify detector clears
	err = inNS(nsKharej, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-D", "INPUT", "-s", "10.88.1.1", "-p", "tcp", "-j", "REJECT")
		return err
	})
	if err != nil {
		t.Fatalf("iptables -D INPUT failed: %v", err)
	}

	err = inNS(nsKharej, func() error {
		res, err := detector.DetectBan(ctx, peerIP)
		if err != nil {
			return err
		}
		if res.Banned {
			t.Fatalf("expected not banned after deletion, got: %+v", res)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("detect ban after removal failed: %v", err)
	}
}

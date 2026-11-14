//go:build linux && netns

package netns

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

func TestReconcilerNetns(t *testing.T) {
	requireRoot(t)

	nsIran := newNS(t, "iran-rec")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Setup SQLite Store
	dbDir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dbDir, "rec.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	tunModel := &config.Tunnel{
		Name:     "rec",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "192.168.100.1",
		Port:     55123,
		Secret:   make([]byte, 32),
		Subnet:   "10.88.6.0/30",
		MTU:      1420,
		Enabled:  true,
	}
	if err := st.CreateTunnel(ctx, tunModel); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	fwdModel := &config.Forward{
		TunnelID:   tunModel.ID,
		Proto:      config.ProtoTCP,
		PublicPort: 8080,
		DestPort:   80,
		Mode:       config.ModePreserveIP,
		Enabled:    true,
	}
	if err := st.CreateForward(ctx, fwdModel); err != nil {
		t.Fatalf("CreateForward: %v", err)
	}

	fwdMgr := forward.New()
	fwdCfg, err := forward.ParseConfig(tunModel.Name, tunModel.Role, tunModel.Subnet, []config.Forward{*fwdModel})
	if err != nil {
		t.Fatalf("ParseConfig: %v", err)
	}

	// 2. Apply initial rules inside nsIran
	err = inNS(nsIran, func() error {
		return fwdMgr.Apply(ctx, fwdCfg)
	})
	if err != nil {
		t.Fatalf("initial Apply: %v", err)
	}

	// 3. Verify rule exists
	err = inNS(nsIran, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-t", "nat", "-C", "ZB-PREROUTING", "-p", "tcp", "--dport", "8080", "-j", "DNAT", "--to-destination", "10.88.6.2:80")
		return err
	})
	if err != nil {
		t.Fatalf("rule should exist initially: %v", err)
	}

	// 4. Manually delete the DNAT rule to simulate drift
	err = inNS(nsIran, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-t", "nat", "-D", "ZB-PREROUTING", "-p", "tcp", "--dport", "8080", "-j", "DNAT", "--to-destination", "10.88.6.2:80")
		return err
	})
	if err != nil {
		t.Fatalf("delete rule: %v", err)
	}

	// Confirm rule is missing
	err = inNS(nsIran, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-t", "nat", "-C", "ZB-PREROUTING", "-p", "tcp", "--dport", "8080", "-j", "DNAT", "--to-destination", "10.88.6.2:80")
		return err
	})
	if err == nil {
		t.Fatal("rule should be missing after deletion")
	}

	// 5. Setup Reconciler
	unitMgr := agent.NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@rec.service", true)

	ifaceChecker := agent.NewMemoryInterfaceChecker()
	ifaceChecker.SetExists("zb-rec", true)

	reconciler := agent.NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, agent.Config{
		Interval: 100 * time.Millisecond,
	}, nil)

	// 6. Run Reconcile inside nsIran
	var fixes []agent.Fix
	err = inNS(nsIran, func() error {
		var rErr error
		fixes, rErr = reconciler.ReconcileOnce(ctx)
		return rErr
	})
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	// 7. Verify drift was detected and repaired
	if len(fixes) != 1 {
		t.Fatalf("expected 1 fix applied, got %d: %+v", len(fixes), fixes)
	}
	if fixes[0].Component != "firewall" || fixes[0].Action != "apply_rules" {
		t.Errorf("unexpected fix details: %+v", fixes[0])
	}

	// Verify rule is restored
	err = inNS(nsIran, func() error {
		_, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-t", "nat", "-C", "ZB-PREROUTING", "-p", "tcp", "--dport", "8080", "-j", "DNAT", "--to-destination", "10.88.6.2:80")
		return err
	})
	if err != nil {
		t.Fatalf("rule should be restored by reconciler: %v", err)
	}

	// Verify event was recorded in SQLite
	events, err := st.ListEvents(ctx, store.EventFilter{TunnelID: tunModel.ID})
	if err != nil {
		t.Fatalf("ListEvents: %v", err)
	}
	if len(events) == 0 {
		t.Fatal("expected at least 1 event recorded in store")
	}
	var foundFixEvent bool
	for _, ev := range events {
		if ev.Kind == "reconcile_fix" {
			foundFixEvent = true
			break
		}
	}
	if !foundFixEvent {
		t.Errorf("expected event with kind reconcile_fix, found: %+v", events)
	}
}

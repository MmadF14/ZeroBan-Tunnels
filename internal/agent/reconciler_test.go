package agent

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

type mockForwardManager struct {
	drift    bool
	applied  int
	tornDown int
}

func (m *mockForwardManager) Apply(ctx context.Context, cfg forward.Config) error {
	m.applied++
	m.drift = false
	return nil
}

func (m *mockForwardManager) Teardown(ctx context.Context, cfg forward.Config) error {
	m.tornDown++
	return nil
}

func (m *mockForwardManager) CheckDrift(ctx context.Context, cfg forward.Config) (bool, error) {
	return m.drift, nil
}

func setupTestStore(t *testing.T) *store.Store {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestReconcilerUnitInactive(t *testing.T) {
	ctx := context.Background()
	st := setupTestStore(t)

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  true,
		Secret:   make([]byte, 32),
		Port:     1234,
		IranAddr: "1.2.3.4",
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	unitMgr := NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@t1.service", false)

	ifaceChecker := NewMemoryInterfaceChecker()
	ifaceChecker.SetExists("zb-t1", true)

	fwdMgr := &mockForwardManager{drift: false}

	r := NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, Config{Interval: 10 * time.Millisecond}, nil)

	fixes, err := r.ReconcileOnce(ctx)
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	if len(fixes) != 1 {
		t.Fatalf("expected 1 fix, got %d", len(fixes))
	}
	if fixes[0].Component != "unit" || fixes[0].Action != "restart" {
		t.Errorf("unexpected fix: %+v", fixes[0])
	}

	active, _ := unitMgr.IsActive(ctx, "zeroban-engine@t1.service")
	if !active {
		t.Error("unit should be active after restart")
	}

	// Verify event was recorded
	events, err := st.ListEvents(ctx, store.EventFilter{TunnelID: tun.ID})
	if err != nil {
		t.Fatalf("ListEvents: %v", err)
	}
	if len(events) != 1 {
		t.Fatalf("expected 1 event, got %d", len(events))
	}
	if events[0].Kind != "reconcile_fix" {
		t.Errorf("expected kind reconcile_fix, got %s", events[0].Kind)
	}
}

func TestReconcilerInterfaceMissing(t *testing.T) {
	ctx := context.Background()
	st := setupTestStore(t)

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  true,
		Secret:   make([]byte, 32),
		Port:     1234,
		IranAddr: "1.2.3.4",
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	unitMgr := NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@t1.service", true)

	ifaceChecker := NewMemoryInterfaceChecker()
	ifaceChecker.SetExists("zb-t1", false) // missing interface!

	fwdMgr := &mockForwardManager{drift: false}

	r := NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, Config{Interval: 10 * time.Millisecond}, nil)

	fixes, err := r.ReconcileOnce(ctx)
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	if len(fixes) != 1 {
		t.Fatalf("expected 1 fix, got %d", len(fixes))
	}
	if fixes[0].Component != "interface" || fixes[0].Action != "restart" {
		t.Errorf("unexpected fix: %+v", fixes[0])
	}
}

func TestReconcilerFirewallDrift(t *testing.T) {
	ctx := context.Background()
	st := setupTestStore(t)

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  true,
		Secret:   make([]byte, 32),
		Port:     1234,
		IranAddr: "1.2.3.4",
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	fwd := &config.Forward{
		TunnelID:   tun.ID,
		Proto:      config.ProtoTCP,
		PublicPort: 8080,
		DestPort:   80,
		Mode:       config.ModePreserveIP,
		Enabled:    true,
	}
	if err := st.CreateForward(ctx, fwd); err != nil {
		t.Fatalf("CreateForward: %v", err)
	}

	unitMgr := NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@t1.service", true)

	ifaceChecker := NewMemoryInterfaceChecker()
	ifaceChecker.SetExists("zb-t1", true)

	fwdMgr := &mockForwardManager{drift: true} // drift present!

	r := NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, Config{Interval: 10 * time.Millisecond}, nil)

	fixes, err := r.ReconcileOnce(ctx)
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	if len(fixes) != 1 {
		t.Fatalf("expected 1 fix, got %d", len(fixes))
	}
	if fixes[0].Component != "firewall" || fixes[0].Action != "apply_rules" {
		t.Errorf("unexpected fix: %+v", fixes[0])
	}
	if fwdMgr.applied != 1 {
		t.Errorf("expected Apply called once, got %d", fwdMgr.applied)
	}
}

func TestReconcilerDisabledTunnel(t *testing.T) {
	ctx := context.Background()
	st := setupTestStore(t)

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  false, // disabled!
		Secret:   make([]byte, 32),
		Port:     1234,
		IranAddr: "1.2.3.4",
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	unitMgr := NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@t1.service", true)

	ifaceChecker := NewMemoryInterfaceChecker()
	fwdMgr := &mockForwardManager{drift: false}

	r := NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, Config{Interval: 10 * time.Millisecond}, nil)

	fixes, err := r.ReconcileOnce(ctx)
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	if len(fixes) != 1 {
		t.Fatalf("expected 1 fix, got %d", len(fixes))
	}
	if fixes[0].Component != "unit" || fixes[0].Action != "stop" {
		t.Errorf("unexpected fix: %+v", fixes[0])
	}

	active, _ := unitMgr.IsActive(ctx, "zeroban-engine@t1.service")
	if active {
		t.Error("unit should be stopped for disabled tunnel")
	}
	if fwdMgr.tornDown != 1 {
		t.Errorf("expected Teardown called once, got %d", fwdMgr.tornDown)
	}
}

func TestReconcilerNoDrift(t *testing.T) {
	ctx := context.Background()
	st := setupTestStore(t)

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
		Enabled:  true,
		Secret:   make([]byte, 32),
		Port:     1234,
		IranAddr: "1.2.3.4",
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("CreateTunnel: %v", err)
	}

	unitMgr := NewMemoryUnitManager()
	unitMgr.SetActive("zeroban-engine@t1.service", true)

	ifaceChecker := NewMemoryInterfaceChecker()
	ifaceChecker.SetExists("zb-t1", true)

	fwdMgr := &mockForwardManager{drift: false}

	r := NewReconciler(st, fwdMgr, unitMgr, ifaceChecker, Config{Interval: 10 * time.Millisecond}, nil)

	fixes, err := r.ReconcileOnce(ctx)
	if err != nil {
		t.Fatalf("ReconcileOnce: %v", err)
	}

	if len(fixes) != 0 {
		t.Fatalf("expected 0 fixes, got %d", len(fixes))
	}
}

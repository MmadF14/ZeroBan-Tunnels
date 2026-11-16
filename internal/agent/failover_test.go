package agent

import (
	"bytes"
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/health"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

type mockHealthProvider struct {
	statuses map[string]health.TunnelHealth
}

func (m *mockHealthProvider) GetStatus(name string) (health.TunnelHealth, bool) {
	h, ok := m.statuses[name]
	return h, ok
}

func setupFailoverTest(t *testing.T) (*store.Store, *MemoryUnitManager, *mockHealthProvider) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "failover_test.db")
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	units := NewMemoryUnitManager()
	hp := &mockHealthProvider{
		statuses: make(map[string]health.TunnelHealth),
	}
	return st, units, hp
}

func TestFailoverToBackup(t *testing.T) {
	ctx := context.Background()
	st, units, hp := setupFailoverTest(t)

	tun := &config.Tunnel{
		Name:         "tun-failover",
		Role:         config.RoleIran,
		Method:       config.MethodUDPAEAD,
		IranAddr:     "198.51.100.1",
		Port:         4433,
		Secret:       bytes.Repeat([]byte{0x77}, config.SecretSize),
		Subnet:       "10.88.1.0/30",
		MTU:          1420,
		Enabled:      true,
		BackupMethod: config.MethodTLSRev,
		BackupPort:   8443,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	cfg := FailoverConfig{
		CheckInterval:     20 * time.Millisecond,
		FailoverThreshold: 50 * time.Millisecond,
	}
	fm := NewFailoverManager(st, hp, units, cfg, nil)

	// 1. Initially healthy
	hp.statuses[tun.Name] = health.TunnelHealth{
		State: health.StateUp,
	}

	if err := fm.CheckTunnelsOnce(ctx); err != nil {
		t.Fatal(err)
	}

	got, err := st.GetTunnelByName(ctx, tun.Name)
	if err != nil {
		t.Fatal(err)
	}
	if got.ActiveMode != "primary" || got.EffectiveMethod() != config.MethodUDPAEAD {
		t.Fatalf("expected primary mode, got: %s", got.ActiveMode)
	}

	// 2. Report L1 failure
	hp.statuses[tun.Name] = health.TunnelHealth{
		State:       health.StateDown,
		FailedLevel: "L1",
	}

	// Run first check: records downSince
	if err := fm.CheckTunnelsOnce(ctx); err != nil {
		t.Fatal(err)
	}

	// Wait > FailoverThreshold (50ms)
	time.Sleep(80 * time.Millisecond)

	// Run check: must trigger failover
	if err := fm.CheckTunnelsOnce(ctx); err != nil {
		t.Fatal(err)
	}

	got, err = st.GetTunnelByName(ctx, tun.Name)
	if err != nil {
		t.Fatal(err)
	}
	if got.ActiveMode != "backup" {
		t.Fatalf("expected active mode backup, got: %s", got.ActiveMode)
	}
	if got.EffectiveMethod() != config.MethodTLSRev {
		t.Errorf("expected effective method %s, got %s", config.MethodTLSRev, got.EffectiveMethod())
	}
	if got.EffectivePort() != 8443 {
		t.Errorf("expected effective port 8443, got %d", got.EffectivePort())
	}

	// Verify events
	events, err := st.ListEvents(ctx, store.EventFilter{Limit: 10})
	if err != nil || len(events) == 0 {
		t.Fatalf("expected failover event in store, got %v", events)
	}
	if events[0].Kind != "failover" {
		t.Errorf("expected event kind 'failover', got %q", events[0].Kind)
	}
}

func TestPrimaryRetry(t *testing.T) {
	ctx := context.Background()
	st, units, hp := setupFailoverTest(t)

	tun := &config.Tunnel{
		Name:         "tun-retry",
		Role:         config.RoleIran,
		Method:       config.MethodUDPAEAD,
		IranAddr:     "198.51.100.1",
		Port:         4433,
		Secret:       bytes.Repeat([]byte{0x77}, config.SecretSize),
		Subnet:       "10.88.2.0/30",
		MTU:          1420,
		Enabled:      true,
		BackupMethod: config.MethodTLSRev,
		BackupPort:   8443,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	cfg := FailoverConfig{
		CheckInterval:        20 * time.Millisecond,
		FailoverThreshold:    30 * time.Millisecond,
		PrimaryRetryInterval: 50 * time.Millisecond,
	}
	fm := NewFailoverManager(st, hp, units, cfg, nil)

	// Put in backup mode
	hp.statuses[tun.Name] = health.TunnelHealth{
		State:       health.StateDown,
		FailedLevel: "L1",
	}
	_ = fm.CheckTunnelsOnce(ctx)
	time.Sleep(50 * time.Millisecond)
	_ = fm.CheckTunnelsOnce(ctx)

	got, _ := st.GetTunnelByName(ctx, tun.Name)
	if got.ActiveMode != "backup" {
		t.Fatalf("setup failed: tunnel not in backup mode")
	}

	// Restore health (carrier recovered)
	hp.statuses[tun.Name] = health.TunnelHealth{
		State: health.StateUp,
	}

	// Wait for PrimaryRetryInterval (50ms)
	time.Sleep(80 * time.Millisecond)

	// Run check: must trigger primary retry
	if err := fm.CheckTunnelsOnce(ctx); err != nil {
		t.Fatal(err)
	}

	got, _ = st.GetTunnelByName(ctx, tun.Name)
	if got.ActiveMode != "primary" {
		t.Fatalf("expected active mode primary, got: %s", got.ActiveMode)
	}
	if got.EffectiveMethod() != config.MethodUDPAEAD {
		t.Errorf("expected effective method %s, got %s", config.MethodUDPAEAD, got.EffectiveMethod())
	}
	if got.EffectivePort() != 4433 {
		t.Errorf("expected effective port 4433, got %d", got.EffectivePort())
	}
}

func TestClockSkewGuard(t *testing.T) {
	ctx := context.Background()
	st, units, hp := setupFailoverTest(t)

	tun := &config.Tunnel{
		Name:         "tun-skew",
		Role:         config.RoleKharej,
		Method:       config.MethodUDPAEAD,
		IranAddr:     "198.51.100.1",
		Port:         4433,
		Secret:       bytes.Repeat([]byte{0x77}, config.SecretSize),
		Subnet:       "10.88.3.0/30",
		MTU:          1420,
		Enabled:      true,
		BackupMethod: config.MethodTLSRev,
		BackupPort:   8443,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	var simulatedSkew = 3 * time.Second // Exceeds 2s guard!

	cfg := FailoverConfig{
		CheckInterval:     20 * time.Millisecond,
		FailoverThreshold: 30 * time.Millisecond,
		MaxClockSkew:      2 * time.Second,
		ClockSkewFn: func(ctx context.Context, t *config.Tunnel) (time.Duration, error) {
			return simulatedSkew, nil
		},
	}
	fm := NewFailoverManager(st, hp, units, cfg, nil)

	hp.statuses[tun.Name] = health.TunnelHealth{
		State:       health.StateDown,
		FailedLevel: "L2",
	}

	_ = fm.CheckTunnelsOnce(ctx)
	time.Sleep(50 * time.Millisecond)
	_ = fm.CheckTunnelsOnce(ctx)

	// Failover should have been refused due to clock skew > 2s
	got, _ := st.GetTunnelByName(ctx, tun.Name)
	if got.ActiveMode != "primary" {
		t.Fatalf("expected failover to be refused, but got active mode %s", got.ActiveMode)
	}

	// Normalize clock skew
	simulatedSkew = 1 * time.Second
	_ = fm.CheckTunnelsOnce(ctx)

	got, _ = st.GetTunnelByName(ctx, tun.Name)
	if got.ActiveMode != "backup" {
		t.Fatalf("expected failover to succeed once skew is normal, got %s", got.ActiveMode)
	}
}

func TestAddressListFailover(t *testing.T) {
	ctx := context.Background()
	st, units, hp := setupFailoverTest(t)

	tun := &config.Tunnel{
		Name:       "tun-addrs",
		Role:       config.RoleKharej,
		Method:     config.MethodUDPAEAD,
		IranAddr:   "10.0.0.1",
		SpareAddrs: []string{"10.0.0.2", "10.0.0.3"},
		Port:       4433,
		Secret:     bytes.Repeat([]byte{0x77}, config.SecretSize),
		Subnet:     "10.88.4.0/30",
		MTU:        1420,
		Enabled:    true,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	cfg := FailoverConfig{
		CheckInterval:     20 * time.Millisecond,
		FailoverThreshold: 30 * time.Millisecond,
	}
	fm := NewFailoverManager(st, hp, units, cfg, nil)

	hp.statuses[tun.Name] = health.TunnelHealth{
		State:       health.StateDown,
		FailedLevel: "L1",
	}

	// First down check
	_ = fm.CheckTunnelsOnce(ctx)
	time.Sleep(50 * time.Millisecond)

	// Trigger first failover: should switch to 10.0.0.2
	_ = fm.CheckTunnelsOnce(ctx)
	got, _ := st.GetTunnelByName(ctx, tun.Name)
	if got.EffectiveAddr() != "10.0.0.2" {
		t.Fatalf("expected 10.0.0.2, got %s", got.EffectiveAddr())
	}

	time.Sleep(50 * time.Millisecond)
	// Trigger second failover: should switch to 10.0.0.3
	_ = fm.CheckTunnelsOnce(ctx)
	got, _ = st.GetTunnelByName(ctx, tun.Name)
	if got.EffectiveAddr() != "10.0.0.3" {
		t.Fatalf("expected 10.0.0.3, got %s", got.EffectiveAddr())
	}

	time.Sleep(50 * time.Millisecond)
	// Trigger third failover: should cycle back to primary 10.0.0.1
	_ = fm.CheckTunnelsOnce(ctx)
	got, _ = st.GetTunnelByName(ctx, tun.Name)
	if got.EffectiveAddr() != "10.0.0.1" {
		t.Fatalf("expected 10.0.0.1, got %s", got.EffectiveAddr())
	}
}

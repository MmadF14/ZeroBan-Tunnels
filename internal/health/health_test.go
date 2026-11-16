package health

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

type mockProber struct {
	errL0 error
	errL1 error
	errL2 error
	errL3 error
}

func (m *mockProber) CheckL0(ctx context.Context, t *config.Tunnel) error { return m.errL0 }
func (m *mockProber) CheckL1(ctx context.Context, t *config.Tunnel) error { return m.errL1 }
func (m *mockProber) CheckL2(ctx context.Context, t *config.Tunnel) error { return m.errL2 }
func (m *mockProber) CheckL3(ctx context.Context, t *config.Tunnel, fwds []config.Forward) error {
	return m.errL3
}

func TestHysteresisTransitions(t *testing.T) {
	ctx := context.Background()
	dbPath := t.TempDir() + "/test.db"
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	tun := &config.Tunnel{
		Name:     "t1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   make([]byte, config.SecretSize),
		Subnet:   "10.88.1.0/30",
		MTU:      1420,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	prober := &mockProber{}
	checker := NewChecker(st, prober, 1*time.Second)

	// 1. Initial check (pass 1) -> must remain StateUnknown (PassesBeforeUp is 2)
	h := checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateUnknown {
		t.Errorf("expected StateUnknown, got %v", h.State)
	}
	if h.ConsecutivePasses != 1 {
		t.Errorf("expected 1 pass, got %d", h.ConsecutivePasses)
	}

	// 2. Pass 2 -> transitions to StateUp!
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateUp {
		t.Errorf("expected StateUp, got %v", h.State)
	}
	if h.ConsecutivePasses != 2 {
		t.Errorf("expected 2 passes, got %d", h.ConsecutivePasses)
	}

	// Check event was recorded in store
	events, err := st.ListEvents(ctx, store.EventFilter{TunnelID: 1})
	if err != nil || len(events) != 1 {
		t.Fatalf("expected 1 event, got %d (err: %v)", len(events), err)
	}
	if events[0].Level != config.LevelInfo {
		t.Errorf("expected LevelInfo, got %v", events[0].Level)
	}

	// 3. Fail 1 at L3 -> remains StateUp (needs 3 fails)
	prober.errL3 = errors.New("service down")
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateUp {
		t.Errorf("fail 1: expected StateUp, got %v", h.State)
	}
	if h.ConsecutiveFails != 1 {
		t.Errorf("expected 1 fail, got %d", h.ConsecutiveFails)
	}

	// 4. Fail 2 at L3 -> remains StateUp
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateUp {
		t.Errorf("fail 2: expected StateUp, got %v", h.State)
	}
	if h.ConsecutiveFails != 2 {
		t.Errorf("expected 2 fails, got %d", h.ConsecutiveFails)
	}

	// 5. Fail 3 at L3 -> transitions to StateDown!
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateDown {
		t.Errorf("fail 3: expected StateDown, got %v", h.State)
	}
	if h.FailedLevel != "L3" {
		t.Errorf("expected FailedLevel L3, got %s", h.FailedLevel)
	}

	// Check event was recorded in store
	events, _ = st.ListEvents(ctx, store.EventFilter{TunnelID: 1})
	if len(events) != 2 {
		t.Fatalf("expected 2 events, got %d", len(events))
	}
	if events[0].Level != config.LevelWarn {
		t.Errorf("expected LevelWarn, got %v", events[0].Level)
	}

	// 6. Recovery: Pass 1 -> remains StateDown (needs 2 passes)
	prober.errL3 = nil
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateDown {
		t.Errorf("recover 1: expected StateDown, got %v", h.State)
	}

	// 7. Recovery: Pass 2 -> transitions to StateUp!
	h = checker.CheckTunnelOnce(ctx, tun, nil)
	if h.State != StateUp {
		t.Errorf("recover 2: expected StateUp, got %v", h.State)
	}
	if h.FailedLevel != "" {
		t.Errorf("expected empty FailedLevel on Up, got %s", h.FailedLevel)
	}
}

func TestFailureLevels(t *testing.T) {
	ctx := context.Background()
	tun := &config.Tunnel{ID: 1, Name: "t1"}

	levels := []struct {
		name      string
		setup     func(m *mockProber)
		wantLevel string
	}{
		{"fail L0", func(m *mockProber) { m.errL0 = errors.New("unit stopped") }, "L0"},
		{"fail L1", func(m *mockProber) { m.errL1 = errors.New("carrier timeout") }, "L1"},
		{"fail L2", func(m *mockProber) { m.errL2 = errors.New("ping timeout") }, "L2"},
		{"fail L3", func(m *mockProber) { m.errL3 = errors.New("connection refused") }, "L3"},
	}

	for _, tt := range levels {
		t.Run(tt.name, func(t *testing.T) {
			p := &mockProber{}
			tt.setup(p)
			c := NewChecker(nil, p, 1*time.Second)

			// 3 fails to trigger Down
			c.CheckTunnelOnce(ctx, tun, nil)
			c.CheckTunnelOnce(ctx, tun, nil)
			h := c.CheckTunnelOnce(ctx, tun, nil)

			if h.State != StateDown {
				t.Errorf("expected StateDown, got %v", h.State)
			}
			if h.FailedLevel != tt.wantLevel {
				t.Errorf("expected FailedLevel %s, got %s", tt.wantLevel, h.FailedLevel)
			}
		})
	}
}

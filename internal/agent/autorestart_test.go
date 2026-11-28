package agent

import (
	"bytes"
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func TestAutoRestartManager(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "autorestart_test.db")
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	units := NewMemoryUnitManager()
	arm := NewAutoRestartManager(st, units, nil)

	tun := &config.Tunnel{
		Name:        "tun-autore",
		Role:        config.RoleIran,
		Method:      config.MethodUDPAEAD,
		IranAddr:    "198.51.100.1",
		Port:        54321,
		Secret:      bytes.Repeat([]byte{0x88}, config.SecretSize),
		Subnet:      "10.88.99.0/30",
		MTU:         1420,
		Enabled:     true,
		AutoRestart: 10, // 10 minutes interval
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	// 1. Initial check - registers tunnel without immediate restart
	arm.CheckOnce(ctx)
	calls := units.Calls()
	if len(calls) > 0 {
		t.Fatalf("expected 0 calls on initial registration, got %v", calls)
	}

	// 2. Fast forward time beyond interval
	arm.mu.Lock()
	arm.lastRestart[tun.ID] = time.Now().Add(-11 * time.Minute)
	arm.mu.Unlock()

	// 3. Next check triggers restart
	arm.CheckOnce(ctx)
	calls = units.Calls()
	expectedCall := "restart:zeroban-engine@tun-autore.service"
	found := false
	for _, c := range calls {
		if c == expectedCall {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected restart call %q, got %v", expectedCall, calls)
	}

	// 4. Verify event was logged
	events, err := st.ListEvents(ctx, store.EventFilter{Limit: 10})
	if err != nil || len(events) == 0 {
		t.Fatalf("expected auto_restart event logged, got error: %v, count: %d", err, len(events))
	}
	if events[0].Kind != "auto_restart" {
		t.Errorf("expected event kind 'auto_restart', got %q", events[0].Kind)
	}
}

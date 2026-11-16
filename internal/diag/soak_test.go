package diag

import (
	"context"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func setupSoakTestStore(t *testing.T) *store.Store {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "soak_test.db")
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestSoakRunner_Survived(t *testing.T) {
	ctx := context.Background()
	st := setupSoakTestStore(t)

	// Start mock TCP listener
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
		}
	}()

	port := ln.Addr().(*net.TCPAddr).Port

	runner := NewSoakRunner(st, nil)

	cfg := SoakConfig{
		Method:        config.MethodTLSRev,
		TargetHost:    "127.0.0.1",
		Port:          port,
		Duration:      100 * time.Millisecond,
		ProbeInterval: 20 * time.Millisecond,
		Notes:         "test survivor",
	}

	res, err := runner.Start(ctx, cfg)
	if err != nil {
		t.Fatalf("start soak failed: %v", err)
	}

	if !runner.IsActive(res.ID) {
		t.Fatalf("expected soak test %d to be active", res.ID)
	}

	// Wait for duration to complete and record saved in DB
	var finished bool
	var saved config.SoakResult
	for i := 0; i < 50; i++ {
		time.Sleep(20 * time.Millisecond)
		s, err := st.GetSoakResult(ctx, res.ID)
		if err == nil && !s.EndedAt.IsZero() {
			saved = s
			finished = true
			break
		}
	}
	if !finished {
		t.Fatalf("expected soak test %d to have finished", res.ID)
	}

	if saved.EndedAt.IsZero() {
		t.Errorf("expected EndedAt to be set")
	}
	if !strings.Contains(saved.DeathReason, "survived") {
		t.Errorf("expected survived death reason, got %q", saved.DeathReason)
	}
}

func TestSoakRunner_FailureDetected(t *testing.T) {
	ctx := context.Background()
	st := setupSoakTestStore(t)

	// Pick an unused port on loopback
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close() // Immediately close to simulate dead/unreachable port

	runner := NewSoakRunner(st, nil)

	cfg := SoakConfig{
		Method:        config.MethodTLSRev,
		TargetHost:    "127.0.0.1",
		Port:          port,
		ProbeInterval: 20 * time.Millisecond,
		Notes:         "test failure detection",
	}

	res, err := runner.Start(ctx, cfg)
	if err != nil {
		t.Fatalf("start soak failed: %v", err)
	}

	// Wait for 3 consecutive failures to trigger death
	time.Sleep(200 * time.Millisecond)

	saved, err := st.GetSoakResult(ctx, res.ID)
	if err != nil {
		t.Fatal(err)
	}

	if saved.EndedAt.IsZero() {
		t.Errorf("expected EndedAt to be set")
	}
	if !strings.Contains(saved.DeathReason, "failed after") {
		t.Errorf("expected failure death reason, got %q", saved.DeathReason)
	}
}

func TestSoakRunner_Stop(t *testing.T) {
	ctx := context.Background()
	st := setupSoakTestStore(t)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	port := ln.Addr().(*net.TCPAddr).Port

	runner := NewSoakRunner(st, nil)

	cfg := SoakConfig{
		Method:        config.MethodTLSRev,
		TargetHost:    "127.0.0.1",
		Port:          port,
		Duration:      10 * time.Second, // Long duration
		ProbeInterval: 30 * time.Millisecond,
	}

	res, err := runner.Start(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}

	time.Sleep(50 * time.Millisecond)
	if !runner.IsActive(res.ID) {
		t.Fatal("expected test to be active")
	}

	if err := runner.Stop(ctx, res.ID); err != nil {
		t.Fatalf("stop soak failed: %v", err)
	}

	if runner.IsActive(res.ID) {
		t.Fatal("expected test to be inactive after stop")
	}

	saved, err := st.GetSoakResult(ctx, res.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(saved.DeathReason, "stopped by user") {
		t.Errorf("expected 'stopped by user', got %q", saved.DeathReason)
	}
}

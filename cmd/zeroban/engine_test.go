package main

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func TestRunEngine_Validation(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "engine_test.db")
	t.Setenv("ZEROBAN_DB", dbPath)

	st, err := store.Open(context.Background(), dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// 1. Non-existent tunnel
	err = runEngine("nonexistent")
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Errorf("expected not found error, got %v", err)
	}

	// 2. Disabled tunnel
	tun := &config.Tunnel{
		Name:     "t-disabled",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "1.1.1.1",
		Port:     5000,
		Secret:   make([]byte, 32),
		Subnet:   "10.88.1.0/30",
		MTU:      1400,
		Enabled:  false,
	}
	if err := st.CreateTunnel(context.Background(), tun); err != nil {
		t.Fatal(err)
	}

	err = runEngine("t-disabled")
	if err == nil || !strings.Contains(err.Error(), "disabled") {
		t.Errorf("expected disabled error, got %v", err)
	}
}

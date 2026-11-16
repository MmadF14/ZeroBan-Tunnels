package agent

import (
	"context"
	"sync"
)

// UnitManager abstracts interaction with service units (systemd).
type UnitManager interface {
	IsActive(ctx context.Context, unit string) (bool, error)
	Start(ctx context.Context, unit string) error
	Stop(ctx context.Context, unit string) error
	Restart(ctx context.Context, unit string) error
}

// MemoryUnitManager is an in-memory UnitManager for testing.
type MemoryUnitManager struct {
	mu     sync.Mutex
	states map[string]bool
	calls  []string
}

// NewMemoryUnitManager returns a new in-memory unit manager.
func NewMemoryUnitManager() *MemoryUnitManager {
	return &MemoryUnitManager{
		states: make(map[string]bool),
	}
}

func (m *MemoryUnitManager) SetActive(unit string, active bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.states[unit] = active
}

func (m *MemoryUnitManager) IsActive(ctx context.Context, unit string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.states[unit], nil
}

func (m *MemoryUnitManager) Start(ctx context.Context, unit string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.states[unit] = true
	m.calls = append(m.calls, "start:"+unit)
	return nil
}

func (m *MemoryUnitManager) Stop(ctx context.Context, unit string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.states[unit] = false
	m.calls = append(m.calls, "stop:"+unit)
	return nil
}

func (m *MemoryUnitManager) Restart(ctx context.Context, unit string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.states[unit] = true
	m.calls = append(m.calls, "restart:"+unit)
	return nil
}

func (m *MemoryUnitManager) Calls() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := make([]string, len(m.calls))
	copy(cp, m.calls)
	return cp
}

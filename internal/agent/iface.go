package agent

import (
	"sync"
)

// InterfaceChecker verifies existence of network interfaces.
type InterfaceChecker interface {
	InterfaceExists(name string) (bool, error)
}

// MemoryInterfaceChecker is an in-memory interface checker for tests.
type MemoryInterfaceChecker struct {
	mu     sync.Mutex
	ifaces map[string]bool
}

// NewMemoryInterfaceChecker returns a test interface checker.
func NewMemoryInterfaceChecker() *MemoryInterfaceChecker {
	return &MemoryInterfaceChecker{
		ifaces: make(map[string]bool),
	}
}

func (m *MemoryInterfaceChecker) SetExists(name string, exists bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.ifaces[name] = exists
}

func (m *MemoryInterfaceChecker) InterfaceExists(name string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.ifaces[name], nil
}

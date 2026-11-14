//go:build !linux

package forward

import (
	"context"
)

// Manager coordinates firewall rules, policy routing, and accounting for tunnels.
type Manager struct{}

// New returns a Manager (stub on non-Linux).
func New() *Manager {
	return &Manager{}
}

func (m *Manager) Apply(ctx context.Context, cfg Config) error {
	return ErrUnsupported
}

func (m *Manager) Teardown(ctx context.Context, cfg Config) error {
	return ErrUnsupported
}

func (m *Manager) Stats(ctx context.Context, cfg Config) (map[int64]Accounting, error) {
	return nil, ErrUnsupported
}

func (m *Manager) CheckDrift(ctx context.Context, cfg Config) (bool, error) {
	return false, ErrUnsupported
}

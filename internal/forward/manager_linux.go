//go:build linux

package forward

import (
	"context"
)

// Manager coordinates firewall rules, policy routing, and accounting for tunnels.
type Manager struct {
	backend Backend
}

// Backend abstracts rule programming across nftables and iptables.
type Backend interface {
	Apply(ctx context.Context, cfg Config) error
	Teardown(ctx context.Context, cfg Config) error
	Stats(ctx context.Context, cfg Config) (map[int64]Accounting, error)
	CheckDrift(ctx context.Context, cfg Config) (bool, error)
}

// New returns a new Manager using the best available backend.
func New() *Manager {
	return &Manager{backend: &iptablesBackend{}}
}

// Apply applies forwarding rules and policy routing for the tunnel.
func (m *Manager) Apply(ctx context.Context, cfg Config) error {
	return m.backend.Apply(ctx, cfg)
}

// Teardown removes forwarding rules and policy routing.
func (m *Manager) Teardown(ctx context.Context, cfg Config) error {
	return m.backend.Teardown(ctx, cfg)
}

// Stats returns per-forward accounting statistics.
func (m *Manager) Stats(ctx context.Context, cfg Config) (map[int64]Accounting, error) {
	return m.backend.Stats(ctx, cfg)
}

// CheckDrift returns true if any configured rule or policy routing entry is missing.
func (m *Manager) CheckDrift(ctx context.Context, cfg Config) (bool, error) {
	return m.backend.CheckDrift(ctx, cfg)
}

//go:build linux

package forward

import (
	"context"
	"net/netip"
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
	PeerBytes(ctx context.Context, peerIP netip.Addr) (uint64, error)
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

// PeerBytes returns the total bytes transferred to peerIP.
func (m *Manager) PeerBytes(ctx context.Context, peerIP netip.Addr) (uint64, error) {
	return m.backend.PeerBytes(ctx, peerIP)
}

// CheckBudgets checks peer daily volume budgets and updates active DNAT rules if budget exhausted.
func (m *Manager) CheckBudgets(ctx context.Context, cfg *Config) (bool, error) {
	if cfg == nil || len(cfg.Peers) == 0 {
		return false, nil
	}
	var changed bool
	for i := range cfg.Peers {
		p := &cfg.Peers[i]
		if p.DailyBudget == 0 {
			continue
		}
		bytes, err := m.PeerBytes(ctx, p.IP)
		if err == nil {
			p.UsedBytes = bytes
			if p.UsedBytes >= p.DailyBudget && !p.Exhausted {
				p.Exhausted = true
				changed = true
			}
		}
	}
	if changed {
		if err := m.Apply(ctx, *cfg); err != nil {
			return true, err
		}
	}
	return changed, nil
}

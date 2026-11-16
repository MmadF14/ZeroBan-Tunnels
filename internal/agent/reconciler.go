package agent

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

const (
	// DefaultReconcileInterval is the standard periodic reconciliation cadence.
	DefaultReconcileInterval = 30 * time.Second
)

// ForwardManager abstracts forwarding rules and policy routing.
type ForwardManager interface {
	Apply(ctx context.Context, cfg forward.Config) error
	Teardown(ctx context.Context, cfg forward.Config) error
	CheckDrift(ctx context.Context, cfg forward.Config) (bool, error)
}

// Fix records a drift correction performed by the reconciler.
type Fix struct {
	TunnelName string    `json:"tunnel_name"`
	Component  string    `json:"component"` // "unit", "interface", "firewall"
	Action     string    `json:"action"`    // "restart", "stop", "apply_rules"
	Detail     string    `json:"detail"`
	At         time.Time `json:"at"`
}

// Config configures the Reconciler.
type Config struct {
	Interval time.Duration
}

// Reconciler continuously reconciles desired state in SQLite with actual state on the host.
type Reconciler struct {
	store    *store.Store
	fwd      ForwardManager
	units    UnitManager
	ifaces   InterfaceChecker
	interval time.Duration
	logger   *slog.Logger
}

// NewReconciler creates a new Reconciler.
func NewReconciler(st *store.Store, fwd ForwardManager, units UnitManager, ifaces InterfaceChecker, cfg Config, logger *slog.Logger) *Reconciler {
	if units == nil {
		units = NewSystemdUnitManager()
	}
	if ifaces == nil {
		ifaces = NewInterfaceChecker()
	}
	if fwd == nil {
		fwd = forward.New()
	}
	if logger == nil {
		logger = slog.Default()
	}
	interval := cfg.Interval
	if interval <= 0 {
		interval = DefaultReconcileInterval
	}

	return &Reconciler{
		store:    st,
		fwd:      fwd,
		units:    units,
		ifaces:   ifaces,
		interval: interval,
		logger:   logger.With(slog.String("subsystem", "reconciler")),
	}
}

// Run periodically reconciles until the context is cancelled.
func (r *Reconciler) Run(ctx context.Context) error {
	r.logger.Info("reconciler started", slog.Duration("interval", r.interval))

	if _, err := r.ReconcileOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
		r.logger.Error("initial reconcile failed", slog.String("err", err.Error()))
	}

	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			r.logger.Info("reconciler stopped")
			return ctx.Err()
		case <-ticker.C:
			if _, err := r.ReconcileOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
				r.logger.Error("reconcile tick failed", slog.String("err", err.Error()))
			}
		}
	}
}

// ReconcileOnce performs a single pass over all tunnels in the store.
func (r *Reconciler) ReconcileOnce(ctx context.Context) ([]Fix, error) {
	tunnels, err := r.store.ListTunnels(ctx)
	if err != nil {
		return nil, fmt.Errorf("reconciler: list tunnels: %w", err)
	}

	var fixes []Fix

	for _, t := range tunnels {
		if ctx.Err() != nil {
			return fixes, ctx.Err()
		}

		tunnelFixes, err := r.reconcileTunnel(ctx, t)
		if err != nil {
			r.logger.Error("failed to reconcile tunnel", slog.String("tunnel", t.Name), slog.String("err", err.Error()))
			continue
		}
		fixes = append(fixes, tunnelFixes...)
	}

	return fixes, nil
}

func (r *Reconciler) reconcileTunnel(ctx context.Context, t config.Tunnel) ([]Fix, error) {
	unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
	ifaceName := fmt.Sprintf("zb-%s", t.Name)
	var fixes []Fix

	forwards, err := r.store.ListForwardsByTunnel(ctx, t.ID)
	if err != nil {
		return nil, fmt.Errorf("list forwards for tunnel %s: %w", t.Name, err)
	}

	fwdCfg, err := forward.ParseConfig(t.Name, t.Role, t.Subnet, forwards)
	if err != nil {
		return nil, fmt.Errorf("parse forward config for tunnel %s: %w", t.Name, err)
	}
	fwdCfg.Port = t.EffectivePort()

	if !t.Enabled {
		// Desired: inactive
		active, err := r.units.IsActive(ctx, unitName)
		if err == nil && active {
			if err := r.units.Stop(ctx, unitName); err != nil {
				r.logger.Error("failed to stop disabled unit", slog.String("unit", unitName), slog.String("err", err.Error()))
			} else {
				fix := Fix{
					TunnelName: t.Name,
					Component:  "unit",
					Action:     "stop",
					Detail:     fmt.Sprintf("stopped unit %s for disabled tunnel", unitName),
					At:         time.Now(),
				}
				fixes = append(fixes, fix)
				r.recordFix(ctx, t.ID, fix)
			}
		}

		_ = r.fwd.Teardown(ctx, fwdCfg)
		return fixes, nil
	}

	// Desired: active
	// 1. Check unit state
	unitRestarted := false
	active, err := r.units.IsActive(ctx, unitName)
	if err != nil {
		r.logger.Warn("unable to query unit status", slog.String("unit", unitName), slog.String("err", err.Error()))
	} else if !active {
		r.logger.Warn("unit is not active; restarting", slog.String("unit", unitName), slog.String("tunnel", t.Name))
		if err := r.units.Restart(ctx, unitName); err != nil {
			r.logger.Error("failed to restart unit", slog.String("unit", unitName), slog.String("err", err.Error()))
		} else {
			unitRestarted = true
			fix := Fix{
				TunnelName: t.Name,
				Component:  "unit",
				Action:     "restart",
				Detail:     fmt.Sprintf("restarted inactive unit %s", unitName),
				At:         time.Now(),
			}
			fixes = append(fixes, fix)
			r.recordFix(ctx, t.ID, fix)
		}
	}

	// 2. Check interface existence
	ifExists, err := r.ifaces.InterfaceExists(ifaceName)
	if err != nil {
		r.logger.Warn("unable to check interface existence", slog.String("iface", ifaceName), slog.String("err", err.Error()))
	} else if !ifExists && !unitRestarted {
		// Interface missing and unit was not already restarted above
		r.logger.Warn("interface missing for active tunnel; restarting unit", slog.String("iface", ifaceName), slog.String("tunnel", t.Name))
		if err := r.units.Restart(ctx, unitName); err != nil {
			r.logger.Error("failed to restart unit for missing iface", slog.String("unit", unitName), slog.String("err", err.Error()))
		} else {
			fix := Fix{
				TunnelName: t.Name,
				Component:  "interface",
				Action:     "restart",
				Detail:     fmt.Sprintf("restarted unit %s because interface %s was missing", unitName, ifaceName),
				At:         time.Now(),
			}
			fixes = append(fixes, fix)
			r.recordFix(ctx, t.ID, fix)
		}
	}

	// 3. Check firewall / policy-routing drift
	drift, err := r.fwd.CheckDrift(ctx, fwdCfg)
	if err != nil {
		r.logger.Warn("failed to check firewall drift", slog.String("tunnel", t.Name), slog.String("err", err.Error()))
	} else if drift {
		r.logger.Info("firewall or routing drift detected; re-applying rules", slog.String("tunnel", t.Name))
		if err := r.fwd.Apply(ctx, fwdCfg); err != nil {
			r.logger.Error("failed to re-apply firewall rules", slog.String("tunnel", t.Name), slog.String("err", err.Error()))
		} else {
			fix := Fix{
				TunnelName: t.Name,
				Component:  "firewall",
				Action:     "apply_rules",
				Detail:     fmt.Sprintf("restored missing firewall or routing rules for tunnel %s", t.Name),
				At:         time.Now(),
			}
			fixes = append(fixes, fix)
			r.recordFix(ctx, t.ID, fix)
		}
	}

	return fixes, nil
}

func (r *Reconciler) recordFix(ctx context.Context, tunnelID int64, fix Fix) {
	r.logger.Info("reconciler applied fix",
		slog.String("tunnel", fix.TunnelName),
		slog.String("component", fix.Component),
		slog.String("action", fix.Action),
		slog.String("detail", fix.Detail),
	)

	_ = r.store.AddEvent(ctx, &config.Event{
		TunnelID: tunnelID,
		At:       fix.At,
		Level:    config.LevelWarn,
		Kind:     "reconcile_fix",
		Message:  fix.Detail,
	})
}

package agent

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// QualitySample captures observed link quality metrics for a tunnel.
type QualitySample struct {
	RTTMs   float64
	LossPct float64
	At      time.Time
}

// QualityProvider returns the latest quality sample for a tunnel.
type QualityProvider interface {
	GetQuality(tunnelName string) (QualitySample, bool)
}

// AutoPilotConfig tunes quality-based automatic carrier switching.
type AutoPilotConfig struct {
	MaxLossPct       float64       // sustained packet loss % threshold (default 15.0)
	MaxRTTMs         float64       // sustained RTT ms threshold (default 450.0)
	DegradeThreshold time.Duration // how long degradation must persist (default 30s)
	SwitchCooldown   time.Duration // minimum interval between switches (default 5m)
}

// AutoPilot monitors link quality (RTT & packet loss) and triggers failover to a
// healthier backup carrier or spare IP before total link collapse occurs.
type AutoPilot struct {
	store    *store.Store
	failover *FailoverManager
	quality  QualityProvider
	cfg      AutoPilotConfig
	logger   *slog.Logger

	mu            sync.Mutex
	degradedSince map[int64]time.Time
	lastSwitch    map[int64]time.Time
}

// NewAutoPilot creates a new AutoPilot controller.
func NewAutoPilot(st *store.Store, fm *FailoverManager, qp QualityProvider, cfg AutoPilotConfig, logger *slog.Logger) *AutoPilot {
	if cfg.MaxLossPct <= 0 {
		cfg.MaxLossPct = 15.0
	}
	if cfg.MaxRTTMs <= 0 {
		cfg.MaxRTTMs = 450.0
	}
	if cfg.DegradeThreshold <= 0 {
		cfg.DegradeThreshold = 30 * time.Second
	}
	if cfg.SwitchCooldown <= 0 {
		cfg.SwitchCooldown = 5 * time.Minute
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &AutoPilot{
		store:         st,
		failover:      fm,
		quality:       qp,
		cfg:           cfg,
		logger:        logger.With(slog.String("subsystem", "autopilot")),
		degradedSince: make(map[int64]time.Time),
		lastSwitch:    make(map[int64]time.Time),
	}
}

// EvaluateOnce inspects all enabled tunnels for sustained quality degradation.
func (a *AutoPilot) EvaluateOnce(ctx context.Context, now time.Time) error {
	if a.quality == nil || a.failover == nil {
		return nil
	}
	tunnels, err := a.store.ListTunnels(ctx)
	if err != nil {
		return fmt.Errorf("autopilot list tunnels: %w", err)
	}

	for _, t := range tunnels {
		if !t.Enabled || (t.BackupMethod == "" && len(t.SpareAddrs) == 0) {
			continue
		}
		sample, ok := a.quality.GetQuality(t.Name)
		if !ok {
			continue
		}

		degraded := sample.LossPct >= a.cfg.MaxLossPct || sample.RTTMs >= a.cfg.MaxRTTMs
		a.mu.Lock()
		if !degraded {
			delete(a.degradedSince, t.ID)
			a.mu.Unlock()
			continue
		}

		if a.degradedSince[t.ID].IsZero() {
			a.degradedSince[t.ID] = now
		}
		dur := now.Sub(a.degradedSince[t.ID])
		inCooldown := !a.lastSwitch[t.ID].IsZero() && now.Sub(a.lastSwitch[t.ID]) < a.cfg.SwitchCooldown
		if dur < a.cfg.DegradeThreshold || inCooldown {
			a.mu.Unlock()
			continue
		}

		a.lastSwitch[t.ID] = now
		delete(a.degradedSince, t.ID)
		a.mu.Unlock()

		reason := fmt.Sprintf("Auto-Pilot detected sustained degradation (loss=%.1f%%, rtt=%.0fms for %s)",
			sample.LossPct, sample.RTTMs, dur.Round(time.Second))

		if t.ActiveMode != "backup" && t.BackupMethod != "" {
			if err := a.failover.TriggerFailover(ctx, &t); err != nil {
				a.logger.Error("autopilot failover failed", slog.String("tunnel", t.Name), slog.String("err", err.Error()))
				continue
			}
			_ = a.store.AddEvent(ctx, &config.Event{
				TunnelID: t.ID,
				Level:    config.LevelWarn,
				Kind:     "autopilot_switch",
				Message:  reason + " -> switched to backup carrier " + string(t.BackupMethod),
			})
		} else if len(t.SpareAddrs) > 0 {
			if err := a.failover.TriggerAddressFailover(ctx, &t); err != nil {
				a.logger.Error("autopilot addr failover failed", slog.String("tunnel", t.Name), slog.String("err", err.Error()))
				continue
			}
			_ = a.store.AddEvent(ctx, &config.Event{
				TunnelID: t.ID,
				Level:    config.LevelWarn,
				Kind:     "autopilot_switch",
				Message:  reason + " -> rotated to spare address " + t.ActiveAddr,
			})
		}
	}
	return nil
}

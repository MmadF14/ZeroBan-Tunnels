package agent

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/health"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// Default failover timings.
const (
	DefaultFailoverCheckInterval = 5 * time.Second
	DefaultFailoverThreshold     = 45 * time.Second
	DefaultPrimaryRetryInterval  = 1 * time.Hour
	DefaultMaxClockSkew          = 2 * time.Second
)

// HealthProvider queries the latest health status of a tunnel.
type HealthProvider interface {
	GetStatus(name string) (health.TunnelHealth, bool)
}

// FailoverConfig configures the FailoverManager.
type FailoverConfig struct {
	CheckInterval        time.Duration
	FailoverThreshold    time.Duration
	PrimaryRetryInterval time.Duration
	MaxClockSkew         time.Duration
	ClockSkewFn          func(ctx context.Context, t *config.Tunnel) (time.Duration, error)
}

// FailoverManager monitors tunnel health and executes automatic failovers to backup
// transport methods, ports, and spare Iran addresses, with deterministic hourly primary retries.
type FailoverManager struct {
	store   *store.Store
	health  HealthProvider
	units   UnitManager
	cfg     FailoverConfig
	logger  *slog.Logger

	mu              sync.Mutex
	downSince       map[int64]time.Time
	failedOverAt    map[int64]time.Time
	lastHourlyRetry map[int64]time.Time
}

// NewFailoverManager creates a new FailoverManager instance.
func NewFailoverManager(st *store.Store, hp HealthProvider, units UnitManager, cfg FailoverConfig, logger *slog.Logger) *FailoverManager {
	if units == nil {
		units = NewSystemdUnitManager()
	}
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.CheckInterval <= 0 {
		cfg.CheckInterval = DefaultFailoverCheckInterval
	}
	if cfg.FailoverThreshold <= 0 {
		cfg.FailoverThreshold = DefaultFailoverThreshold
	}
	if cfg.PrimaryRetryInterval <= 0 {
		cfg.PrimaryRetryInterval = DefaultPrimaryRetryInterval
	}
	if cfg.MaxClockSkew <= 0 {
		cfg.MaxClockSkew = DefaultMaxClockSkew
	}

	return &FailoverManager{
		store:           st,
		health:          hp,
		units:           units,
		cfg:             cfg,
		logger:          logger.With(slog.String("subsystem", "failover")),
		downSince:       make(map[int64]time.Time),
		failedOverAt:    make(map[int64]time.Time),
		lastHourlyRetry: make(map[int64]time.Time),
	}
}

// Run periodically checks tunnels for failover conditions until ctx is cancelled.
func (f *FailoverManager) Run(ctx context.Context) error {
	f.logger.Info("failover manager started",
		slog.Duration("interval", f.cfg.CheckInterval),
		slog.Duration("threshold", f.cfg.FailoverThreshold),
		slog.Duration("retry_interval", f.cfg.PrimaryRetryInterval))

	ticker := time.NewTicker(f.cfg.CheckInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			f.logger.Info("failover manager stopped")
			return ctx.Err()
		case <-ticker.C:
			if err := f.CheckTunnelsOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
				f.logger.Error("failover check failed", slog.String("err", err.Error()))
			}
		}
	}
}

// CheckTunnelsOnce evaluates all tunnels and performs failovers or scheduled retries.
func (f *FailoverManager) CheckTunnelsOnce(ctx context.Context) error {
	tunnels, err := f.store.ListTunnels(ctx)
	if err != nil {
		return fmt.Errorf("list tunnels: %w", err)
	}

	now := time.Now()

	for _, t := range tunnels {
		if !t.Enabled {
			f.mu.Lock()
			delete(f.downSince, t.ID)
			f.mu.Unlock()
			continue
		}

		hasBackupMethod := t.BackupMethod != "" && t.BackupPort > 0
		hasSpareAddrs := len(t.SpareAddrs) > 0

		if !hasBackupMethod && !hasSpareAddrs {
			continue
		}

		// Check health if provider is available
		var isDown bool
		if f.health != nil {
			if h, ok := f.health.GetStatus(t.Name); ok {
				// L1 (carrier) or L2 (tunnel IP / agent) failure triggers failover
				if h.State == health.StateDown || h.FailedLevel == "L1" || h.FailedLevel == "L2" {
					isDown = true
				}
			}
		}

		f.mu.Lock()
		if isDown {
			if f.downSince[t.ID].IsZero() {
				f.downSince[t.ID] = now
			}
			downDuration := now.Sub(f.downSince[t.ID])

			if downDuration >= f.cfg.FailoverThreshold {
				// If currently on primary, failover to backup
				if t.ActiveMode != "backup" && hasBackupMethod {
					f.mu.Unlock()
					if err := f.TriggerFailover(ctx, &t); err != nil {
						f.logger.Error("trigger failover failed", "tunnel", t.Name, "err", err)
					}
					continue
				}

				// If Kharej and has spare addresses, cycle through addresses
				if t.Role == config.RoleKharej && hasSpareAddrs {
					f.mu.Unlock()
					if err := f.TriggerAddressFailover(ctx, &t); err != nil {
						f.logger.Error("trigger address failover failed", "tunnel", t.Name, "err", err)
					}
					continue
				}
			}
			f.mu.Unlock()
		} else {
			// Healthy
			delete(f.downSince, t.ID)

			// If in backup mode, check hourly primary retry schedule
			if t.ActiveMode == "backup" {
				lastRetry := f.lastHourlyRetry[t.ID]
				if lastRetry.IsZero() {
					lastRetry = f.failedOverAt[t.ID]
				}
				if !lastRetry.IsZero() && now.Sub(lastRetry) >= f.cfg.PrimaryRetryInterval {
					f.lastHourlyRetry[t.ID] = now
					f.mu.Unlock()
					if err := f.TriggerPrimaryRetry(ctx, &t); err != nil {
						f.logger.Error("trigger primary retry failed", "tunnel", t.Name, "err", err)
					}
					continue
				}
			}
			f.mu.Unlock()
		}
	}

	return nil
}

// TriggerFailover switches a tunnel from primary to backup method and port.
func (f *FailoverManager) TriggerFailover(ctx context.Context, t *config.Tunnel) error {
	// Guard against clock skew > MaxClockSkew
	if f.cfg.ClockSkewFn != nil {
		skew, err := f.cfg.ClockSkewFn(ctx, t)
		if err != nil {
			f.logger.Warn("clock skew undetermined, refusing failover", "tunnel", t.Name, "err", err)
			return fmt.Errorf("clock skew check: %w", err)
		}
		if skew > f.cfg.MaxClockSkew || skew < -f.cfg.MaxClockSkew {
			f.logger.Warn("refusing failover: clock skew exceeds limit",
				"tunnel", t.Name, "skew", skew, "limit", f.cfg.MaxClockSkew)
			return fmt.Errorf("clock skew %v exceeds limit %v", skew, f.cfg.MaxClockSkew)
		}
	}

	t.ActiveMode = "backup"
	if err := f.store.UpdateTunnel(ctx, t); err != nil {
		return fmt.Errorf("update tunnel active mode: %w", err)
	}

	f.mu.Lock()
	f.failedOverAt[t.ID] = time.Now()
	f.lastHourlyRetry[t.ID] = time.Now()
	f.downSince[t.ID] = time.Time{}
	f.mu.Unlock()

	unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
	if err := f.units.Restart(ctx, unitName); err != nil {
		f.logger.Error("restart engine unit on failover failed", "tunnel", t.Name, "unit", unitName, "err", err)
	}

	_ = f.store.AddEvent(ctx, &config.Event{
		TunnelID: t.ID,
		Level:    config.LevelWarn,
		Kind:     "failover",
		Message:  fmt.Sprintf("Tunnel %q switched to backup carrier %s on port %d", t.Name, t.EffectiveMethod(), t.EffectivePort()),
	})

	f.logger.Warn("tunnel switched to backup carrier",
		"tunnel", t.Name, "method", t.EffectiveMethod(), "port", t.EffectivePort())
	return nil
}

// TriggerPrimaryRetry attempts to return a tunnel to its primary method and port.
func (f *FailoverManager) TriggerPrimaryRetry(ctx context.Context, t *config.Tunnel) error {
	t.ActiveMode = "primary"
	t.ActiveAddr = t.IranAddr

	if err := f.store.UpdateTunnel(ctx, t); err != nil {
		return fmt.Errorf("update tunnel active mode: %w", err)
	}

	f.mu.Lock()
	delete(f.failedOverAt, t.ID)
	f.downSince[t.ID] = time.Time{}
	f.mu.Unlock()

	unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
	if err := f.units.Restart(ctx, unitName); err != nil {
		f.logger.Error("restart engine unit on primary retry failed", "tunnel", t.Name, "unit", unitName, "err", err)
	}

	_ = f.store.AddEvent(ctx, &config.Event{
		TunnelID: t.ID,
		Level:    config.LevelInfo,
		Kind:     "failover_retry",
		Message:  fmt.Sprintf("Tunnel %q retrying primary carrier %s on port %d", t.Name, t.EffectiveMethod(), t.EffectivePort()),
	})

	f.logger.Info("tunnel retrying primary carrier",
		"tunnel", t.Name, "method", t.EffectiveMethod(), "port", t.EffectivePort())
	return nil
}

// TriggerAddressFailover cycles Kharej to the next available spare Iran address.
func (f *FailoverManager) TriggerAddressFailover(ctx context.Context, t *config.Tunnel) error {
	nextAddr := t.NextSpareAddr()
	if nextAddr == "" || nextAddr == t.EffectiveAddr() {
		return nil
	}

	t.ActiveAddr = nextAddr
	if err := f.store.UpdateTunnel(ctx, t); err != nil {
		return fmt.Errorf("update tunnel active address: %w", err)
	}

	f.mu.Lock()
	f.downSince[t.ID] = time.Now()
	f.mu.Unlock()

	unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
	if err := f.units.Restart(ctx, unitName); err != nil {
		f.logger.Error("restart engine unit on address failover failed", "tunnel", t.Name, "unit", unitName, "err", err)
	}

	_ = f.store.AddEvent(ctx, &config.Event{
		TunnelID: t.ID,
		Level:    config.LevelWarn,
		Kind:     "addr_failover",
		Message:  fmt.Sprintf("Tunnel %q switched to Iran address %s", t.Name, t.EffectiveAddr()),
	})

	f.logger.Warn("tunnel switched to spare Iran address", "tunnel", t.Name, "addr", t.EffectiveAddr())
	return nil
}

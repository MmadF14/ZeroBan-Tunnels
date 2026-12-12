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

// AutoRestartManager monitors tunnels and restarts them on scheduled intervals.
type AutoRestartManager struct {
	store           *store.Store
	units           UnitManager
	logger          *slog.Logger
	interval        time.Duration
	OnBeforeRestart func(ctx context.Context, tun *config.Tunnel)
	mu              sync.Mutex
	lastRestart     map[int64]time.Time
}

// NewAutoRestartManager creates a new AutoRestartManager.
func NewAutoRestartManager(st *store.Store, units UnitManager, logger *slog.Logger) *AutoRestartManager {
	if units == nil {
		units = NewSystemdUnitManager()
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &AutoRestartManager{
		store:       st,
		units:       units,
		logger:      logger.With(slog.String("subsystem", "autorestart")),
		interval:    30 * time.Second,
		lastRestart: make(map[int64]time.Time),
	}
}

// Run checks tunnels periodically until ctx is cancelled.
func (a *AutoRestartManager) Run(ctx context.Context) error {
	a.logger.Info("auto-restart manager started")
	ticker := time.NewTicker(a.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			a.logger.Info("auto-restart manager stopped")
			return ctx.Err()
		case <-ticker.C:
			a.CheckOnce(ctx)
		}
	}
}

// CheckOnce checks all enabled tunnels with AutoRestart > 0 and restarts those that are due.
func (a *AutoRestartManager) CheckOnce(ctx context.Context) {
	tunnels, err := a.store.ListTunnels(ctx)
	if err != nil {
		return
	}

	now := time.Now()
	for _, t := range tunnels {
		if !t.Enabled || t.AutoRestart <= 0 {
			a.mu.Lock()
			delete(a.lastRestart, t.ID)
			a.mu.Unlock()
			continue
		}

		targetInterval := time.Duration(t.AutoRestart) * time.Minute

		a.mu.Lock()
		last, ok := a.lastRestart[t.ID]
		if !ok {
			// Initialize to now so it doesn't immediately restart on boot
			a.lastRestart[t.ID] = now
			a.mu.Unlock()
			continue
		}

		if now.Sub(last) >= targetInterval {
			a.lastRestart[t.ID] = now
			a.mu.Unlock()

			unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
			a.logger.Info("triggering scheduled auto-restart for tunnel",
				slog.String("tunnel", t.Name),
				slog.Int("interval_minutes", t.AutoRestart))

			if a.OnBeforeRestart != nil {
				tCopy := t
				a.OnBeforeRestart(ctx, &tCopy)
			}

			if err := a.units.Restart(ctx, unitName); err != nil {
				a.logger.Error("auto-restart failed for tunnel unit",
					slog.String("tunnel", t.Name),
					slog.String("unit", unitName),
					slog.String("err", err.Error()))
			}

			_ = a.store.AddEvent(ctx, &config.Event{
				TunnelID: t.ID,
				Level:    config.LevelInfo,
				Kind:     "auto_restart",
				Message:  fmt.Sprintf("ری‌استارت خودکار زمان‌بندی‌شده تانل %s با موفقیت انجام شد (بازه: هر %d دقیقه).", t.Name, t.AutoRestart),
			})
		} else {
			a.mu.Unlock()
		}
	}
}

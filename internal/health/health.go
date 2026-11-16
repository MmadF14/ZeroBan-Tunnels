package health

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// Operational health states.
type State string

const (
	StateUnknown State = "unknown"
	StateUp      State = "up"
	StateDown    State = "down"
)

// Hysteresis thresholds.
const (
	FailsBeforeDown = 3
	PassesBeforeUp  = 2
)

// Prober abstracts the L0-L3 health probe execution.
type Prober interface {
	CheckL0(ctx context.Context, t *config.Tunnel) error
	CheckL1(ctx context.Context, t *config.Tunnel) error
	CheckL2(ctx context.Context, t *config.Tunnel) error
	CheckL3(ctx context.Context, t *config.Tunnel, forwards []config.Forward) error
}

// TunnelHealth records the latest health status and hysteresis counters for a tunnel.
type TunnelHealth struct {
	TunnelID          int64     `json:"tunnel_id"`
	TunnelName        string    `json:"tunnel_name"`
	State             State     `json:"state"`
	FailedLevel       string    `json:"failed_level,omitempty"` // "L0", "L1", "L2", "L3" or ""
	FailureReason     string    `json:"failure_reason,omitempty"`
	LastCheck         time.Time `json:"last_check"`
	LastTransition    time.Time `json:"last_transition"`
	ConsecutivePasses int       `json:"consecutive_passes"`
	ConsecutiveFails  int       `json:"consecutive_fails"`
}

// Checker coordinates scheduled health checks with hysteresis for all active tunnels.
type Checker struct {
	store    *store.Store
	prober   Prober
	interval time.Duration

	mu      sync.RWMutex
	tunnels map[string]*TunnelHealth

	closeChan chan struct{}
	wg        sync.WaitGroup
}

// NewChecker creates a new Checker instance.
func NewChecker(st *store.Store, p Prober, interval time.Duration) *Checker {
	if interval <= 0 {
		interval = 5 * time.Second
	}
	return &Checker{
		store:     st,
		prober:    p,
		interval:  interval,
		tunnels:   make(map[string]*TunnelHealth),
		closeChan: make(chan struct{}),
	}
}

// GetStatus returns the current health status of a tunnel by name.
func (c *Checker) GetStatus(name string) (TunnelHealth, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	h, ok := c.tunnels[name]
	if !ok {
		return TunnelHealth{}, false
	}
	return *h, true
}

// CheckTunnelOnce runs an immediate L0-L3 check with hysteresis for a single tunnel.
func (c *Checker) CheckTunnelOnce(ctx context.Context, t *config.Tunnel, forwards []config.Forward) TunnelHealth {
	c.mu.Lock()
	defer c.mu.Unlock()

	h, ok := c.tunnels[t.Name]
	if !ok {
		h = &TunnelHealth{
			TunnelID:       t.ID,
			TunnelName:     t.Name,
			State:          StateUnknown,
			LastTransition: time.Now(),
		}
		c.tunnels[t.Name] = h
	}

	h.LastCheck = time.Now()

	// Execute L0-L3 checks sequentially
	failedLevel, failErr := c.runChecks(ctx, t, forwards)

	if failErr == nil {
		// All checks passed
		h.ConsecutivePasses++
		h.ConsecutiveFails = 0

		if h.State != StateUp && h.ConsecutivePasses >= PassesBeforeUp {
			h.State = StateUp
			h.FailedLevel = ""
			h.FailureReason = ""
			h.LastTransition = time.Now()
			c.recordEvent(ctx, t.ID, config.LevelInfo, "tunnel_health",
				fmt.Sprintf("Tunnel %q health changed to UP (all L0-L3 checks passing)", t.Name))
		}
	} else {
		// Check failed at failedLevel
		h.ConsecutiveFails++
		h.ConsecutivePasses = 0

		if h.State == StateUp && h.ConsecutiveFails >= FailsBeforeDown {
			h.State = StateDown
			h.FailedLevel = failedLevel
			h.FailureReason = failErr.Error()
			h.LastTransition = time.Now()
			c.recordEvent(ctx, t.ID, config.LevelWarn, "tunnel_health",
				fmt.Sprintf("Tunnel %q health changed to DOWN at level %s: %v", t.Name, failedLevel, failErr))
		} else if h.State != StateUp {
			h.FailedLevel = failedLevel
			h.FailureReason = failErr.Error()
			if h.State == StateUnknown && h.ConsecutiveFails >= FailsBeforeDown {
				h.State = StateDown
				h.LastTransition = time.Now()
				c.recordEvent(ctx, t.ID, config.LevelWarn, "tunnel_health",
					fmt.Sprintf("Tunnel %q initial health DOWN at level %s: %v", t.Name, failedLevel, failErr))
			}
		}
	}

	return *h
}

func (c *Checker) runChecks(ctx context.Context, t *config.Tunnel, forwards []config.Forward) (string, error) {
	// L0: Process
	if err := c.prober.CheckL0(ctx, t); err != nil {
		return "L0", err
	}

	// L1: Carrier
	if err := c.prober.CheckL1(ctx, t); err != nil {
		return "L1", err
	}

	// L2: Tunnel network (ICMP + Agent)
	if err := c.prober.CheckL2(ctx, t); err != nil {
		return "L2", err
	}

	// L3: Forwarded services
	if err := c.prober.CheckL3(ctx, t, forwards); err != nil {
		return "L3", err
	}

	return "", nil
}

func (c *Checker) recordEvent(ctx context.Context, tunnelID int64, level config.Level, kind, msg string) {
	if c.store == nil {
		return
	}
	err := c.store.AddEvent(ctx, &config.Event{
		TunnelID: tunnelID,
		At:       time.Now(),
		Level:    level,
		Kind:     kind,
		Message:  msg,
	})
	if err != nil {
		// Event logging error is recorded via slog if needed
		_ = err
	}
}

// Start begins periodic background checks for all active tunnels in the store.
func (c *Checker) Start(ctx context.Context) {
	c.wg.Add(1)
	go func() {
		defer c.wg.Done()
		ticker := time.NewTicker(c.interval)
		defer ticker.Stop()

		for {
			select {
			case <-c.closeChan:
				return
			case <-ctx.Done():
				return
			case <-ticker.C:
				c.checkAll(ctx)
			}
		}
	}()
}

func (c *Checker) checkAll(ctx context.Context) {
	if c.store == nil {
		return
	}
	tunnels, err := c.store.ListTunnels(ctx)
	if err != nil {
		return
	}

	for _, t := range tunnels {
		if !t.Enabled {
			continue
		}
		forwards, _ := c.store.ListForwardsByTunnel(ctx, t.ID)
		_ = c.CheckTunnelOnce(ctx, &t, forwards)
	}
}

// Stop stops the background health checker.
func (c *Checker) Stop() {
	close(c.closeChan)
	c.wg.Wait()
}

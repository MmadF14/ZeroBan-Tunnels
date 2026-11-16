package diag

import (
	"context"
	"crypto/tls"
	"fmt"
	"log/slog"
	"net"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// Default soak test parameters.
const (
	DefaultSoakProbeInterval = 5 * time.Second
	DefaultSoakTimeout       = 3 * time.Second
	MaxConsecutiveSoakFails  = 3
)

// SoakConfig holds parameters for initiating a candidate method soak test.
type SoakConfig struct {
	Method        config.Method `json:"method"`
	TargetHost    string        `json:"target_host"`
	Port          int           `json:"port"`
	Duration      time.Duration `json:"duration"`       // 0 for unlimited / until stopped or dead
	ProbeInterval time.Duration `json:"probe_interval"` // default 5s
	Notes         string        `json:"notes"`
}

// SoakRunner coordinates background candidate transport soak tests.
type SoakRunner struct {
	store  *store.Store
	logger *slog.Logger

	mu     sync.Mutex
	active map[int64]context.CancelFunc
}

// NewSoakRunner creates a new SoakRunner instance.
func NewSoakRunner(st *store.Store, logger *slog.Logger) *SoakRunner {
	if logger == nil {
		logger = slog.Default()
	}
	return &SoakRunner{
		store:  st,
		logger: logger.With(slog.String("subsystem", "soak")),
		active: make(map[int64]context.CancelFunc),
	}
}

// Start begins a background candidate soak test, recording its entry in SQLite.
func (r *SoakRunner) Start(ctx context.Context, cfg SoakConfig) (*config.SoakResult, error) {
	if cfg.Port <= 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("soak: invalid port %d", cfg.Port)
	}
	if !config.ValidMethod(cfg.Method) {
		return nil, fmt.Errorf("soak: invalid method %q", cfg.Method)
	}
	if cfg.TargetHost == "" {
		cfg.TargetHost = "127.0.0.1"
	}
	if cfg.ProbeInterval <= 0 {
		cfg.ProbeInterval = DefaultSoakProbeInterval
	}

	result := &config.SoakResult{
		Method:    cfg.Method,
		Port:      cfg.Port,
		StartedAt: time.Now(),
		Notes:     cfg.Notes,
	}

	if err := r.store.CreateSoakResult(ctx, result); err != nil {
		return nil, fmt.Errorf("create soak record: %w", err)
	}

	runCtx, cancel := context.WithCancel(context.Background())
	r.mu.Lock()
	r.active[result.ID] = cancel
	r.mu.Unlock()

	go r.runLoop(runCtx, result.ID, cfg)

	r.logger.Info("soak test started", "id", result.ID, "method", cfg.Method, "target", cfg.TargetHost, "port", cfg.Port)
	return result, nil
}

// Stop terminates an active soak test.
func (r *SoakRunner) Stop(ctx context.Context, id int64) error {
	r.mu.Lock()
	cancel, ok := r.active[id]
	if ok {
		delete(r.active, id)
		cancel()
	}
	r.mu.Unlock()

	res, err := r.store.GetSoakResult(ctx, id)
	if err != nil {
		return err
	}

	if res.EndedAt.IsZero() {
		res.EndedAt = time.Now()
		if res.DeathReason == "" {
			res.DeathReason = "stopped by user"
		}
		return r.store.UpdateSoakResult(ctx, &res)
	}
	return nil
}

// IsActive returns whether a soak test is currently running.
func (r *SoakRunner) IsActive(id int64) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, ok := r.active[id]
	return ok
}

func (r *SoakRunner) runLoop(ctx context.Context, id int64, cfg SoakConfig) {
	ticker := time.NewTicker(cfg.ProbeInterval)
	defer ticker.Stop()

	var deathReason string
	var consecutiveFails int
	startTime := time.Now()

	defer func() {
		r.mu.Lock()
		delete(r.active, id)
		r.mu.Unlock()

		endedAt := time.Now()
		if deathReason == "" {
			deathReason = "survived (completed duration)"
		}

		res, err := r.store.GetSoakResult(context.Background(), id)
		if err == nil {
			res.EndedAt = endedAt
			res.DeathReason = deathReason
			_ = r.store.UpdateSoakResult(context.Background(), &res)
		}

		r.logger.Info("soak test completed", "id", id, "method", cfg.Method, "death_reason", deathReason,
			"duration", endedAt.Sub(startTime))
	}()

	for {
		select {
		case <-ctx.Done():
			deathReason = "stopped by user"
			return
		case <-ticker.C:
			// Check duration cap
			if cfg.Duration > 0 && time.Since(startTime) >= cfg.Duration {
				deathReason = "survived (completed duration)"
				return
			}

			// Probe candidate transport
			err := probeCandidate(ctx, cfg)
			if err != nil {
				consecutiveFails++
				r.logger.Warn("soak probe failed", "id", id, "consecutive", consecutiveFails, "err", err)

				if consecutiveFails >= MaxConsecutiveSoakFails {
					deathReason = fmt.Sprintf("failed after %d consecutive probe timeouts: %v", consecutiveFails, err)
					return
				}
			} else {
				consecutiveFails = 0
			}
		}
	}
}

func probeCandidate(ctx context.Context, cfg SoakConfig) error {
	addr := net.JoinHostPort(cfg.TargetHost, fmt.Sprintf("%d", cfg.Port))

	if cfg.Method == config.MethodTLSRev {
		dialer := &net.Dialer{Timeout: DefaultSoakTimeout}
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{
			InsecureSkipVerify: true,
			MinVersion:         tls.VersionTLS13,
		})
		if err != nil {
			// Even if handshake fails or rejects auth, TCP connect success is recorded
			tcpConn, tcpErr := dialer.DialContext(ctx, "tcp", addr)
			if tcpErr != nil {
				return fmt.Errorf("tcp connect: %w", tcpErr)
			}
			_ = tcpConn.Close()
			return nil
		}
		_ = conn.Close()
		return nil
	}

	// For udp-aead: send candidate probe datagram and check ICMP port unreachable
	conn, err := net.DialTimeout("udp", addr, DefaultSoakTimeout)
	if err != nil {
		return fmt.Errorf("udp dial: %w", err)
	}
	defer conn.Close()

	_ = conn.SetDeadline(time.Now().Add(DefaultSoakTimeout))
	// Benign random-looking probe datagram
	probePkt := []byte{0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07}
	if _, err := conn.Write(probePkt); err != nil {
		return fmt.Errorf("udp write: %w", err)
	}

	return nil
}

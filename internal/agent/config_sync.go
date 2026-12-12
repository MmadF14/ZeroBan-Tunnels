package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// ConfigSyncRequest proposes a tunnel configuration change to be applied safely with an auto-rollback timer.
type ConfigSyncRequest struct {
	TxID        string        `json:"tx_id"`
	Method      config.Method `json:"method,omitempty"`
	Port        int           `json:"port,omitempty"`
	MTU         int           `json:"mtu,omitempty"`
	SNI         string        `json:"sni,omitempty"`
	Profile     string        `json:"profile,omitempty"`
	RollbackSec int           `json:"rollback_sec,omitempty"`
}

// ConfigSyncResponse acknowledges a staged config sync transaction.
type ConfigSyncResponse struct {
	Accepted    bool   `json:"accepted"`
	TxID        string `json:"tx_id"`
	RollbackSec int    `json:"rollback_sec"`
	Error       string `json:"error,omitempty"`
}

// ConfigCommitRequest confirms a pending config sync transaction and cancels auto-rollback.
type ConfigCommitRequest struct {
	TxID string `json:"tx_id"`
}

// ConfigSyncer applies and commits/rolls back tunnel config changes safely.
type ConfigSyncer interface {
	StageSync(ctx context.Context, tunnelName string, req ConfigSyncRequest) (ConfigSyncResponse, error)
	CommitSync(ctx context.Context, tunnelName string, txID string) error
}

// SafeConfigSyncer manages staged tunnel updates with an automatic rollback timer.
type SafeConfigSyncer struct {
	store  *store.Store
	units  UnitManager
	logger *slog.Logger

	mu      sync.Mutex
	pending map[string]*pendingSyncTx
}

type pendingSyncTx struct {
	txID     string
	snapshot config.Tunnel
	timer    *time.Timer
}

// NewSafeConfigSyncer creates a new SafeConfigSyncer.
func NewSafeConfigSyncer(st *store.Store, units UnitManager, logger *slog.Logger) *SafeConfigSyncer {
	if units == nil {
		units = NewSystemdUnitManager()
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &SafeConfigSyncer{
		store:   st,
		units:   units,
		logger:  logger.With(slog.String("subsystem", "config_sync")),
		pending: make(map[string]*pendingSyncTx),
	}
}

// StageSync snapshots the tunnel, applies the requested fields, restarts the engine,
// and arms a rollback timer that reverts the snapshot unless CommitSync is called in time.
func (sc *SafeConfigSyncer) StageSync(ctx context.Context, tunnelName string, req ConfigSyncRequest) (ConfigSyncResponse, error) {
	if req.TxID == "" {
		return ConfigSyncResponse{}, errors.New("tx_id is required")
	}
	t, err := sc.store.GetTunnelByName(ctx, tunnelName)
	if err != nil {
		return ConfigSyncResponse{}, fmt.Errorf("load tunnel %s: %w", tunnelName, err)
	}

	rollbackSec := req.RollbackSec
	if rollbackSec <= 0 {
		rollbackSec = 25
	}
	if rollbackSec < 1 {
		rollbackSec = 1
	}
	if rollbackSec > 120 {
		rollbackSec = 120
	}

	snapshot := t
	if req.Method != "" {
		t.Method = req.Method
	}
	if req.Port > 0 {
		t.Port = req.Port
	}
	if req.MTU > 0 {
		t.MTU = req.MTU
	}
	if req.SNI != "" {
		t.SNI = req.SNI
	}
	if req.Profile != "" {
		t.Profile = req.Profile
	}

	if err := t.Validate(); err != nil {
		return ConfigSyncResponse{Accepted: false, TxID: req.TxID, Error: err.Error()}, err
	}
	if err := sc.store.UpdateTunnel(ctx, &t); err != nil {
		return ConfigSyncResponse{}, fmt.Errorf("apply synced config: %w", err)
	}

	unit := "zeroban-engine@" + tunnelName + ".service"
	_ = sc.units.Restart(ctx, unit)

	sc.mu.Lock()
	if prev, ok := sc.pending[tunnelName]; ok && prev.timer != nil {
		prev.timer.Stop()
	}
	tx := &pendingSyncTx{
		txID:     req.TxID,
		snapshot: snapshot,
	}
	tx.timer = time.AfterFunc(time.Duration(rollbackSec)*time.Second, func() {
		sc.rollback(tunnelName, req.TxID)
	})
	sc.pending[tunnelName] = tx
	sc.mu.Unlock()

	_ = sc.store.AddEvent(ctx, &config.Event{
		TunnelID: t.ID,
		Level:    config.LevelInfo,
		Kind:     "config_sync_staged",
		Message:  fmt.Sprintf("Staged synced config (tx=%s, rollback in %ds)", req.TxID, rollbackSec),
	})

	return ConfigSyncResponse{
		Accepted:    true,
		TxID:        req.TxID,
		RollbackSec: rollbackSec,
	}, nil
}

// CommitSync cancels the pending rollback timer for txID.
func (sc *SafeConfigSyncer) CommitSync(ctx context.Context, tunnelName string, txID string) error {
	sc.mu.Lock()
	tx, ok := sc.pending[tunnelName]
	if !ok || tx.txID != txID {
		sc.mu.Unlock()
		return fmt.Errorf("no matching pending sync tx %q for tunnel %s", txID, tunnelName)
	}
	if tx.timer != nil {
		tx.timer.Stop()
	}
	delete(sc.pending, tunnelName)
	snapID := tx.snapshot.ID
	sc.mu.Unlock()

	_ = sc.store.AddEvent(ctx, &config.Event{
		TunnelID: snapID,
		Level:    config.LevelInfo,
		Kind:     "config_sync_committed",
		Message:  fmt.Sprintf("Committed synced config (tx=%s)", txID),
	})
	return nil
}

func (sc *SafeConfigSyncer) rollback(tunnelName, txID string) {
	sc.mu.Lock()
	tx, ok := sc.pending[tunnelName]
	if !ok || tx.txID != txID {
		sc.mu.Unlock()
		return
	}
	snap := tx.snapshot
	delete(sc.pending, tunnelName)
	sc.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := sc.store.UpdateTunnel(ctx, &snap); err != nil {
		sc.logger.Error("config sync rollback DB restore failed",
			slog.String("tunnel", tunnelName),
			slog.String("tx", txID),
			slog.String("err", err.Error()))
		return
	}
	_ = sc.units.Restart(ctx, "zeroban-engine@"+tunnelName+".service")
	_ = sc.store.AddEvent(ctx, &config.Event{
		TunnelID: snap.ID,
		Level:    config.LevelWarn,
		Kind:     "config_sync_rollback",
		Message:  fmt.Sprintf("Auto-rolled back unconfirmed synced config (tx=%s)", txID),
	})
	sc.logger.Warn("auto-rolled back unconfirmed synced config",
		slog.String("tunnel", tunnelName),
		slog.String("tx", txID))
}

// PushConfigSync sends a staged config update to the remote peer over the control channel.
func (c *ControlClient) PushConfigSync(ctx context.Context, req ConfigSyncRequest) (*ConfigSyncResponse, error) {
	bodyBytes, err := json.Marshal(req)
	if err != nil {
		return nil, fmt.Errorf("marshal config sync request: %w", err)
	}
	var resp ConfigSyncResponse
	if err := c.doRequest(ctx, http.MethodPost, "/v1/config-sync", bodyBytes, &resp); err != nil {
		return nil, err
	}
	return &resp, nil
}

// CommitConfigSync confirms a staged config update on the remote peer, cancelling auto-rollback.
func (c *ControlClient) CommitConfigSync(ctx context.Context, txID string) error {
	bodyBytes, err := json.Marshal(ConfigCommitRequest{TxID: txID})
	if err != nil {
		return fmt.Errorf("marshal config commit request: %w", err)
	}
	var resp map[string]any
	return c.doRequest(ctx, http.MethodPost, "/v1/config-sync/commit", bodyBytes, &resp)
}

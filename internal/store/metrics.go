package store

import (
	"context"
	"fmt"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// RecordMetric inserts a historical metric sample for a tunnel.
func (s *Store) RecordMetric(ctx context.Context, p *config.MetricPoint) error {
	if p == nil || p.TunnelID <= 0 {
		return fmt.Errorf("record metric: valid tunnel_id required")
	}
	at := p.At
	if at.IsZero() {
		at = time.Now()
	}
	up := 0
	if p.Up {
		up = 1
	}
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO tunnel_metrics (tunnel_id, at, rx_bytes, tx_bytes, rtt_ms, loss_pct, up)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		p.TunnelID, at.Unix(), p.RxBytes, p.TxBytes, p.RTTMs, p.LossPct, up,
	)
	if err != nil {
		return fmt.Errorf("record metric: %w", err)
	}
	id, err := res.LastInsertId()
	if err == nil {
		p.ID = id
	}
	p.At = at
	return nil
}

// ListMetrics returns historical metric samples for a tunnel since the given time, ordered oldest-first.
func (s *Store) ListMetrics(ctx context.Context, tunnelID int64, since time.Time, limit int) ([]config.MetricPoint, error) {
	if limit <= 0 || limit > 5000 {
		limit = 1000
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, tunnel_id, at, rx_bytes, tx_bytes, rtt_ms, loss_pct, up
		 FROM tunnel_metrics
		 WHERE tunnel_id = ? AND at >= ?
		 ORDER BY at ASC
		 LIMIT ?`,
		tunnelID, since.Unix(), limit,
	)
	if err != nil {
		return nil, fmt.Errorf("list metrics: %w", err)
	}
	defer rows.Close()

	var out []config.MetricPoint
	for rows.Next() {
		var p config.MetricPoint
		var atUnix int64
		var up int
		if err := rows.Scan(&p.ID, &p.TunnelID, &atUnix, &p.RxBytes, &p.TxBytes, &p.RTTMs, &p.LossPct, &up); err != nil {
			return nil, fmt.Errorf("scan metric: %w", err)
		}
		p.At = time.Unix(atUnix, 0).UTC()
		p.Up = up != 0
		out = append(out, p)
	}
	return out, rows.Err()
}

// PruneOldMetrics deletes metric samples older than cutoff.
func (s *Store) PruneOldMetrics(ctx context.Context, olderThan time.Time) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM tunnel_metrics WHERE at < ?`, olderThan.Unix())
	return err
}

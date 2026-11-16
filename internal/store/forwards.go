package store

import (
	"context"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

const forwardCols = `id, tunnel_id, proto, public_port, dest_port, target_addr, target_port, mode, enabled, created_at, updated_at`

func scanForward(r scanner) (config.Forward, error) {
	var f config.Forward
	var created, updated int64
	err := r.Scan(&f.ID, &f.TunnelID, &f.Proto, &f.PublicPort, &f.DestPort, &f.TargetAddr, &f.TargetPort,
		&f.Mode, &f.Enabled, &created, &updated)
	f.CreatedAt, f.UpdatedAt = fromUnix(created), fromUnix(updated)
	return f, err
}

// CreateForward validates and inserts f, setting its ID and timestamps.
func (s *Store) CreateForward(ctx context.Context, f *config.Forward) error {
	if err := f.Validate(); err != nil {
		return err
	}
	ts := now()
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO forwards (tunnel_id, proto, public_port, dest_port, target_addr, target_port, mode, enabled,
			created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
		f.TunnelID, f.Proto, f.PublicPort, f.DestPort, f.TargetAddr, f.TargetPort, f.Mode, f.Enabled, unix(ts), unix(ts))
	if err != nil {
		return mapErr("create forward", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return mapErr("create forward", err)
	}
	f.ID, f.CreatedAt, f.UpdatedAt = id, fromUnix(unix(ts)), fromUnix(unix(ts))
	return nil
}

// GetForward returns the forward with the given ID.
func (s *Store) GetForward(ctx context.Context, id int64) (config.Forward, error) {
	f, err := scanForward(s.db.QueryRowContext(ctx, "SELECT "+forwardCols+" FROM forwards WHERE id = ?", id))
	return f, mapErr("get forward", err)
}

// ListForwards returns all forwards ordered by proto and public port.
func (s *Store) ListForwards(ctx context.Context) ([]config.Forward, error) {
	return s.listForwards(ctx, "SELECT "+forwardCols+" FROM forwards ORDER BY proto, public_port")
}

// ListForwardsByTunnel returns the forwards of one tunnel.
func (s *Store) ListForwardsByTunnel(ctx context.Context, tunnelID int64) ([]config.Forward, error) {
	return s.listForwards(ctx,
		"SELECT "+forwardCols+" FROM forwards WHERE tunnel_id = ? ORDER BY proto, public_port", tunnelID)
}

func (s *Store) listForwards(ctx context.Context, query string, args ...any) ([]config.Forward, error) {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, mapErr("list forwards", err)
	}
	defer rows.Close()
	var out []config.Forward
	for rows.Next() {
		f, err := scanForward(rows)
		if err != nil {
			return nil, mapErr("list forwards", err)
		}
		out = append(out, f)
	}
	return out, mapErr("list forwards", rows.Err())
}

// UpdateForward validates and saves f (matched by ID), refreshing UpdatedAt.
func (s *Store) UpdateForward(ctx context.Context, f *config.Forward) error {
	if err := f.Validate(); err != nil {
		return err
	}
	ts := now()
	err := s.execOne(ctx, "update forward",
		`UPDATE forwards SET tunnel_id=?, proto=?, public_port=?, dest_port=?, target_addr=?, target_port=?, mode=?, enabled=?,
			updated_at=? WHERE id=?`,
		f.TunnelID, f.Proto, f.PublicPort, f.DestPort, f.TargetAddr, f.TargetPort, f.Mode, f.Enabled, unix(ts), f.ID)
	if err == nil {
		f.UpdatedAt = fromUnix(unix(ts))
	}
	return err
}

// DeleteForward removes a forward.
func (s *Store) DeleteForward(ctx context.Context, id int64) error {
	return s.execOne(ctx, "delete forward", "DELETE FROM forwards WHERE id = ?", id)
}

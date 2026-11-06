package store

import (
	"context"
	"database/sql"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

const soakCols = "id, method, port, started_at, ended_at, death_reason, notes"

func scanSoak(r scanner) (config.SoakResult, error) {
	var x config.SoakResult
	var started int64
	var ended sql.NullInt64
	err := r.Scan(&x.ID, &x.Method, &x.Port, &started, &ended, &x.DeathReason, &x.Notes)
	x.StartedAt, x.EndedAt = fromUnix(started), fromNullUnix(ended)
	return x, err
}

// CreateSoakResult validates and inserts r, setting its ID.
func (s *Store) CreateSoakResult(ctx context.Context, r *config.SoakResult) error {
	if err := r.Validate(); err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO soak_results (method, port, started_at, ended_at, death_reason, notes)
		 VALUES (?,?,?,?,?,?)`,
		r.Method, r.Port, unix(r.StartedAt), nullUnix(r.EndedAt), r.DeathReason, r.Notes)
	if err != nil {
		return mapErr("create soak result", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return mapErr("create soak result", err)
	}
	r.ID = id
	return nil
}

// GetSoakResult returns one soak result.
func (s *Store) GetSoakResult(ctx context.Context, id int64) (config.SoakResult, error) {
	r, err := scanSoak(s.db.QueryRowContext(ctx, "SELECT "+soakCols+" FROM soak_results WHERE id = ?", id))
	return r, mapErr("get soak result", err)
}

// ListSoakResults returns soak results, newest first; an empty method means all.
func (s *Store) ListSoakResults(ctx context.Context, method config.Method) ([]config.SoakResult, error) {
	q := "SELECT " + soakCols + " FROM soak_results"
	var args []any
	if method != "" {
		q += " WHERE method = ?"
		args = append(args, method)
	}
	rows, err := s.db.QueryContext(ctx, q+" ORDER BY started_at DESC, id DESC", args...)
	if err != nil {
		return nil, mapErr("list soak results", err)
	}
	defer rows.Close()
	var out []config.SoakResult
	for rows.Next() {
		r, err := scanSoak(rows)
		if err != nil {
			return nil, mapErr("list soak results", err)
		}
		out = append(out, r)
	}
	return out, mapErr("list soak results", rows.Err())
}

// UpdateSoakResult validates and saves r (matched by ID).
func (s *Store) UpdateSoakResult(ctx context.Context, r *config.SoakResult) error {
	if err := r.Validate(); err != nil {
		return err
	}
	return s.execOne(ctx, "update soak result",
		`UPDATE soak_results SET method=?, port=?, started_at=?, ended_at=?, death_reason=?, notes=?
		 WHERE id=?`,
		r.Method, r.Port, unix(r.StartedAt), nullUnix(r.EndedAt), r.DeathReason, r.Notes, r.ID)
}

// DeleteSoakResult removes a soak result.
func (s *Store) DeleteSoakResult(ctx context.Context, id int64) error {
	return s.execOne(ctx, "delete soak result", "DELETE FROM soak_results WHERE id = ?", id)
}

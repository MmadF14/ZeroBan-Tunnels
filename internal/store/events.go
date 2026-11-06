package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// DefaultEventLimit caps ListEvents when no limit is given.
const DefaultEventLimit = 200

// EventFilter selects events. Zero values mean "any".
type EventFilter struct {
	TunnelID int64
	Since    time.Time
	Limit    int
}

// AddEvent validates and appends an event. A zero At is set to now.
func (s *Store) AddEvent(ctx context.Context, e *config.Event) error {
	if err := e.Validate(); err != nil {
		return err
	}
	if e.At.IsZero() {
		e.At = now()
	}
	res, err := s.db.ExecContext(ctx,
		"INSERT INTO events (tunnel_id, at, level, kind, message) VALUES (?,?,?,?,?)",
		nullID(e.TunnelID), e.At.UnixMilli(), e.Level, e.Kind, e.Message)
	if err != nil {
		return mapErr("add event", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return mapErr("add event", err)
	}
	e.ID = id
	return nil
}

// GetEvent returns one event.
func (s *Store) GetEvent(ctx context.Context, id int64) (config.Event, error) {
	e, err := scanEvent(s.db.QueryRowContext(ctx,
		"SELECT id, tunnel_id, at, level, kind, message FROM events WHERE id = ?", id))
	return e, mapErr("get event", err)
}

// ListEvents returns matching events, newest first.
func (s *Store) ListEvents(ctx context.Context, f EventFilter) ([]config.Event, error) {
	q := "SELECT id, tunnel_id, at, level, kind, message FROM events WHERE 1=1"
	var args []any
	if f.TunnelID != 0 {
		q += " AND tunnel_id = ?"
		args = append(args, f.TunnelID)
	}
	if !f.Since.IsZero() {
		q += " AND at >= ?"
		args = append(args, f.Since.UnixMilli())
	}
	limit := f.Limit
	if limit <= 0 {
		limit = DefaultEventLimit
	}
	q += fmt.Sprintf(" ORDER BY at DESC, id DESC LIMIT %d", limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, mapErr("list events", err)
	}
	defer rows.Close()
	var out []config.Event
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, mapErr("list events", err)
		}
		out = append(out, e)
	}
	return out, mapErr("list events", rows.Err())
}

// DeleteEventsBefore prunes events older than t and returns how many were removed.
func (s *Store) DeleteEventsBefore(ctx context.Context, t time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, "DELETE FROM events WHERE at < ?", t.UnixMilli())
	if err != nil {
		return 0, mapErr("prune events", err)
	}
	n, err := res.RowsAffected()
	return n, mapErr("prune events", err)
}

func scanEvent(r scanner) (config.Event, error) {
	var e config.Event
	var tid sql.NullInt64
	var at int64
	err := r.Scan(&e.ID, &tid, &at, &e.Level, &e.Kind, &e.Message)
	e.TunnelID, e.At = tid.Int64, time.UnixMilli(at).UTC()
	return e, err
}

package store

import (
	"context"
	"strings"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

const tunnelCols = `id, name, role, method, iran_addr, port, secret, sni, profile, subnet, mtu,
	enabled, backup_method, backup_port, spare_addrs, active_mode, active_addr, created_at, updated_at`

type scanner interface{ Scan(dest ...any) error }

func joinAddrs(addrs []string) string {
	return strings.Join(addrs, ",")
}

func splitAddrs(s string) []string {
	if s == "" {
		return nil
	}
	var res []string
	for _, a := range strings.Split(s, ",") {
		a = strings.TrimSpace(a)
		if a != "" {
			res = append(res, a)
		}
	}
	return res
}

func scanTunnel(r scanner) (config.Tunnel, error) {
	var t config.Tunnel
	var created, updated int64
	var spareAddrs string
	err := r.Scan(&t.ID, &t.Name, &t.Role, &t.Method, &t.IranAddr, &t.Port, &t.Secret, &t.SNI,
		&t.Profile, &t.Subnet, &t.MTU, &t.Enabled, &t.BackupMethod, &t.BackupPort, &spareAddrs,
		&t.ActiveMode, &t.ActiveAddr, &created, &updated)
	t.SpareAddrs = splitAddrs(spareAddrs)
	if t.ActiveMode == "" {
		t.ActiveMode = "primary"
	}
	t.CreatedAt, t.UpdatedAt = fromUnix(created), fromUnix(updated)
	return t, err
}

// CreateTunnel validates and inserts t, setting its ID and timestamps.
func (s *Store) CreateTunnel(ctx context.Context, t *config.Tunnel) error {
	if err := t.Validate(); err != nil {
		return err
	}
	if t.ActiveMode == "" {
		t.ActiveMode = "primary"
	}
	if t.ActiveAddr == "" {
		t.ActiveAddr = t.IranAddr
	}
	ts := now()
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO tunnels (name, role, method, iran_addr, port, secret, sni, profile, subnet,
			mtu, enabled, backup_method, backup_port, spare_addrs, active_mode, active_addr, created_at, updated_at)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		t.Name, t.Role, t.Method, t.IranAddr, t.Port, t.Secret, t.SNI, t.Profile, t.Subnet,
		t.MTU, t.Enabled, t.BackupMethod, t.BackupPort, joinAddrs(t.SpareAddrs), t.ActiveMode, t.ActiveAddr,
		unix(ts), unix(ts))
	if err != nil {
		return mapErr("create tunnel "+t.Name, err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return mapErr("create tunnel "+t.Name, err)
	}
	t.ID, t.CreatedAt, t.UpdatedAt = id, fromUnix(unix(ts)), fromUnix(unix(ts))
	return nil
}

// GetTunnel returns the tunnel with the given ID.
func (s *Store) GetTunnel(ctx context.Context, id int64) (config.Tunnel, error) {
	t, err := scanTunnel(s.db.QueryRowContext(ctx, "SELECT "+tunnelCols+" FROM tunnels WHERE id = ?", id))
	return t, mapErr("get tunnel", err)
}

// GetTunnelByName returns the tunnel with the given name.
func (s *Store) GetTunnelByName(ctx context.Context, name string) (config.Tunnel, error) {
	t, err := scanTunnel(s.db.QueryRowContext(ctx, "SELECT "+tunnelCols+" FROM tunnels WHERE name = ?", name))
	return t, mapErr("get tunnel "+name, err)
}

// ListTunnels returns all tunnels ordered by name.
func (s *Store) ListTunnels(ctx context.Context) ([]config.Tunnel, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+tunnelCols+" FROM tunnels ORDER BY name")
	if err != nil {
		return nil, mapErr("list tunnels", err)
	}
	defer rows.Close()
	var out []config.Tunnel
	for rows.Next() {
		t, err := scanTunnel(rows)
		if err != nil {
			return nil, mapErr("list tunnels", err)
		}
		out = append(out, t)
	}
	return out, mapErr("list tunnels", rows.Err())
}

// UpdateTunnel validates and saves t (matched by ID), refreshing UpdatedAt.
func (s *Store) UpdateTunnel(ctx context.Context, t *config.Tunnel) error {
	if err := t.Validate(); err != nil {
		return err
	}
	if t.ActiveMode == "" {
		t.ActiveMode = "primary"
	}
	if t.ActiveAddr == "" {
		t.ActiveAddr = t.IranAddr
	}
	ts := now()
	err := s.execOne(ctx, "update tunnel "+t.Name,
		`UPDATE tunnels SET name=?, role=?, method=?, iran_addr=?, port=?, secret=?, sni=?,
			profile=?, subnet=?, mtu=?, enabled=?, backup_method=?, backup_port=?, spare_addrs=?,
			active_mode=?, active_addr=?, updated_at=? WHERE id=?`,
		t.Name, t.Role, t.Method, t.IranAddr, t.Port, t.Secret, t.SNI, t.Profile, t.Subnet,
		t.MTU, t.Enabled, t.BackupMethod, t.BackupPort, joinAddrs(t.SpareAddrs), t.ActiveMode, t.ActiveAddr,
		unix(ts), t.ID)
	if err == nil {
		t.UpdatedAt = fromUnix(unix(ts))
	}
	return err
}

// DeleteTunnel removes a tunnel and its forwards.
func (s *Store) DeleteTunnel(ctx context.Context, id int64) error {
	return s.execOne(ctx, "delete tunnel", "DELETE FROM tunnels WHERE id = ?", id)
}

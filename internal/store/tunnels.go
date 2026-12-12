package store

import (
	"context"
	"strings"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

const tunnelCols = `id, name, role, method, iran_addr, port, secret, sni, profile, subnet, mtu,
	enabled, backup_method, backup_port, spare_addrs, active_mode, active_addr, decoy_addr,
	awg_jc, awg_jmin, awg_jmax, awg_s1, awg_s2, awg_h1, awg_h2, awg_h3, awg_h4,
	fec_enabled, fec_data, fec_parity, fec_timeout_ms, fec_adaptive, entropy_mode,
	auto_restart, rx_bytes, tx_bytes, iface_index, iface_rx, iface_tx, created_at, updated_at`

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
	var fecEnabled, fecAdaptive int
	err := r.Scan(&t.ID, &t.Name, &t.Role, &t.Method, &t.IranAddr, &t.Port, &t.Secret, &t.SNI,
		&t.Profile, &t.Subnet, &t.MTU, &t.Enabled, &t.BackupMethod, &t.BackupPort, &spareAddrs,
		&t.ActiveMode, &t.ActiveAddr, &t.DecoyAddr,
		&t.AWGJc, &t.AWGJmin, &t.AWGJmax, &t.AWGS1, &t.AWGS2, &t.AWGH1, &t.AWGH2, &t.AWGH3, &t.AWGH4,
		&fecEnabled, &t.FECData, &t.FECParity, &t.FECTimeoutMS, &fecAdaptive, &t.EntropyMode,
		&t.AutoRestart, &t.RxBytes, &t.TxBytes, &t.IfaceIndex, &t.IfaceRx, &t.IfaceTx,
		&created, &updated)
	t.FECEnabled = fecEnabled == 1
	t.FECAdaptive = fecAdaptive == 1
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
	fecEnabledInt := 0
	if t.FECEnabled {
		fecEnabledInt = 1
	}
	fecAdaptiveInt := 0
	if t.FECAdaptive {
		fecAdaptiveInt = 1
	}
	if t.FECData <= 0 {
		t.FECData = 10
	}
	if t.FECParity <= 0 {
		t.FECParity = 3
	}
	if t.FECTimeoutMS <= 0 {
		t.FECTimeoutMS = 10
	}
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO tunnels (name, role, method, iran_addr, port, secret, sni, profile, subnet,
			mtu, enabled, backup_method, backup_port, spare_addrs, active_mode, active_addr, decoy_addr,
			awg_jc, awg_jmin, awg_jmax, awg_s1, awg_s2, awg_h1, awg_h2, awg_h3, awg_h4,
			fec_enabled, fec_data, fec_parity, fec_timeout_ms, fec_adaptive, entropy_mode,
			auto_restart, rx_bytes, tx_bytes, iface_index, iface_rx, iface_tx, created_at, updated_at)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		t.Name, t.Role, t.Method, t.IranAddr, t.Port, t.Secret, t.SNI, t.Profile, t.Subnet,
		t.MTU, t.Enabled, t.BackupMethod, t.BackupPort, joinAddrs(t.SpareAddrs), t.ActiveMode, t.ActiveAddr, t.DecoyAddr,
		t.AWGJc, t.AWGJmin, t.AWGJmax, t.AWGS1, t.AWGS2, t.AWGH1, t.AWGH2, t.AWGH3, t.AWGH4,
		fecEnabledInt, t.FECData, t.FECParity, t.FECTimeoutMS, fecAdaptiveInt, t.EntropyMode,
		t.AutoRestart, t.RxBytes, t.TxBytes, t.IfaceIndex, t.IfaceRx, t.IfaceTx,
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

// UpdateTunnel validates and saves t's configuration fields (matched by ID), refreshing UpdatedAt.
// Cumulative traffic columns (rx_bytes, tx_bytes, iface_*) are intentionally preserved so
// concurrent traffic sampling is never clobbered by configuration edits.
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
	fecEnabledInt := 0
	if t.FECEnabled {
		fecEnabledInt = 1
	}
	fecAdaptiveInt := 0
	if t.FECAdaptive {
		fecAdaptiveInt = 1
	}
	if t.FECData <= 0 {
		t.FECData = 10
	}
	if t.FECParity <= 0 {
		t.FECParity = 3
	}
	if t.FECTimeoutMS <= 0 {
		t.FECTimeoutMS = 10
	}
	err := s.execOne(ctx, "update tunnel "+t.Name,
		`UPDATE tunnels SET name=?, role=?, method=?, iran_addr=?, port=?, secret=?, sni=?,
			profile=?, subnet=?, mtu=?, enabled=?, backup_method=?, backup_port=?, spare_addrs=?,
			active_mode=?, active_addr=?, decoy_addr=?,
			awg_jc=?, awg_jmin=?, awg_jmax=?, awg_s1=?, awg_s2=?, awg_h1=?, awg_h2=?, awg_h3=?, awg_h4=?,
			fec_enabled=?, fec_data=?, fec_parity=?, fec_timeout_ms=?, fec_adaptive=?, entropy_mode=?,
			auto_restart=?,
			updated_at=? WHERE id=?`,
		t.Name, t.Role, t.Method, t.IranAddr, t.Port, t.Secret, t.SNI, t.Profile, t.Subnet,
		t.MTU, t.Enabled, t.BackupMethod, t.BackupPort, joinAddrs(t.SpareAddrs), t.ActiveMode, t.ActiveAddr,
		t.DecoyAddr,
		t.AWGJc, t.AWGJmin, t.AWGJmax, t.AWGS1, t.AWGS2, t.AWGH1, t.AWGH2, t.AWGH3, t.AWGH4,
		fecEnabledInt, t.FECData, t.FECParity, t.FECTimeoutMS, fecAdaptiveInt, t.EntropyMode,
		t.AutoRestart,
		unix(ts), t.ID)
	if err == nil {
		t.UpdatedAt = fromUnix(unix(ts))
	}
	return err
}

// UpdateTunnelTraffic explicitly sets cumulative rx/tx bytes for a tunnel.
func (s *Store) UpdateTunnelTraffic(ctx context.Context, id int64, rxBytes uint64, txBytes uint64) error {
	return s.execOne(ctx, "update tunnel traffic",
		"UPDATE tunnels SET rx_bytes = ?, tx_bytes = ? WHERE id = ?",
		rxBytes, txBytes, id)
}

// RecordTunnelInterfaceSample monotonically accumulates kernel interface counters into persistent
// rx_bytes/tx_bytes across interface recreations, tunnel restarts, panel restarts, and OS reboots.
func (s *Store) RecordTunnelInterfaceSample(ctx context.Context, id int64, ifindex int, curRx uint64, curTx uint64) (totalRx uint64, totalTx uint64, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, mapErr("begin traffic sample tx", err)
	}
	defer func() { _ = tx.Rollback() }()

	var rxBytes, txBytes, prevIfaceRx, prevIfaceTx uint64
	var prevIfindex int
	if err := tx.QueryRowContext(ctx,
		"SELECT rx_bytes, tx_bytes, iface_index, iface_rx, iface_tx FROM tunnels WHERE id = ?", id,
	).Scan(&rxBytes, &txBytes, &prevIfindex, &prevIfaceRx, &prevIfaceTx); err != nil {
		return 0, 0, mapErr("read tunnel traffic baseline", err)
	}

	var deltaRx, deltaTx uint64
	if prevIfindex != 0 && ifindex != 0 && ifindex != prevIfindex {
		// Brand-new kernel interface created after a tunnel restart or failover!
		deltaRx = curRx
		deltaTx = curTx
	} else {
		if curRx >= prevIfaceRx {
			deltaRx = curRx - prevIfaceRx
		} else {
			// Counter wrapped or interface recreated with same ifindex after reboot
			deltaRx = curRx
		}
		if curTx >= prevIfaceTx {
			deltaTx = curTx - prevIfaceTx
		} else {
			deltaTx = curTx
		}
	}

	totalRx = rxBytes + deltaRx
	totalTx = txBytes + deltaTx

	if deltaRx > 0 || deltaTx > 0 || ifindex != prevIfindex || curRx != prevIfaceRx || curTx != prevIfaceTx {
		if _, err := tx.ExecContext(ctx,
			"UPDATE tunnels SET rx_bytes = ?, tx_bytes = ?, iface_index = ?, iface_rx = ?, iface_tx = ? WHERE id = ?",
			totalRx, totalTx, ifindex, curRx, curTx, id,
		); err != nil {
			return rxBytes, txBytes, mapErr("persist tunnel traffic sample", err)
		}
		if err := tx.Commit(); err != nil {
			return rxBytes, txBytes, mapErr("commit tunnel traffic sample", err)
		}
	}

	return totalRx, totalTx, nil
}

// DeleteTunnel removes a tunnel and its forwards.
func (s *Store) DeleteTunnel(ctx context.Context, id int64) error {
	return s.execOne(ctx, "delete tunnel", "DELETE FROM tunnels WHERE id = ?", id)
}

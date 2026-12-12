package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func openTest(t *testing.T) *Store {
	t.Helper()
	s, err := Open(context.Background(), filepath.Join(t.TempDir(), "zb.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Errorf("close: %v", err)
		}
	})
	return s
}

func TestMigrateFromEmpty(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "zb.db")
	s, err := Open(ctx, path)
	if err != nil {
		t.Fatalf("open empty db: %v", err)
	}
	v, err := s.SchemaVersion(ctx)
	if err != nil || v != config.SchemaVersion() {
		t.Fatalf("version = %d, %v; want %d", v, err, config.SchemaVersion())
	}
	for _, table := range []string{"settings", "tunnels", "forwards", "events", "soak_results"} {
		var name string
		err := s.db.QueryRowContext(ctx,
			"SELECT name FROM sqlite_master WHERE type='table' AND name=?", table).Scan(&name)
		if err != nil {
			t.Errorf("table %s missing: %v", table, err)
		}
	}
	var fk int
	if err := s.db.QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&fk); err != nil || fk != 1 {
		t.Errorf("foreign_keys = %d, %v; want 1", fk, err)
	}
	if err := s.SetSetting(ctx, "k", "v"); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}

	// Reopening an up-to-date DB is a no-op and keeps data.
	s2, err := Open(ctx, path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer s2.Close()
	if got, err := s2.GetSetting(ctx, "k"); err != nil || got != "v" {
		t.Errorf("after reopen got %q, %v", got, err)
	}
}

func TestOpenRejectsNewerSchema(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "zb.db")
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("PRAGMA user_version = 999"); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(ctx, path); !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("got %v, want ErrSchemaTooNew", err)
	}
}

func TestSettingsCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	steps := []struct {
		name string
		run  func() error
		want error
	}{
		{"get missing", func() error { _, err := s.GetSetting(ctx, "a"); return err }, ErrNotFound},
		{"set", func() error { return s.SetSetting(ctx, "a", "1") }, nil},
		{"overwrite", func() error { return s.SetSetting(ctx, "a", "2") }, nil},
		{"set second", func() error { return s.SetSetting(ctx, "b", "x") }, nil},
		{"empty key", func() error { return s.SetSetting(ctx, "", "x") }, errAny},
		{"delete", func() error { return s.DeleteSetting(ctx, "b") }, nil},
		{"delete missing", func() error { return s.DeleteSetting(ctx, "b") }, ErrNotFound},
	}
	runSteps(t, steps)
	if v, err := s.GetSetting(ctx, "a"); err != nil || v != "2" {
		t.Errorf("get a = %q, %v; want 2", v, err)
	}
	all, err := s.ListSettings(ctx)
	if err != nil || len(all) != 1 || all["a"] != "2" {
		t.Errorf("list = %v, %v", all, err)
	}
}

func newTunnel(name string) *config.Tunnel {
	return &config.Tunnel{
		Name: name, Role: config.RoleIran, Method: config.MethodUDPAEAD, IranAddr: "203.0.113.1",
		Port: 4443, Secret: bytes.Repeat([]byte{7}, config.SecretSize), Profile: "quic",
		Subnet: "10.88.1.0/30", MTU: 1380, Enabled: true,
	}
}

func TestTunnelsCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	a, b := newTunnel("alpha"), newTunnel("beta")
	bad := newTunnel("bad")
	bad.Port = 0
	steps := []struct {
		name string
		run  func() error
		want error
	}{
		{"create a", func() error { return s.CreateTunnel(ctx, a) }, nil},
		{"create b", func() error { return s.CreateTunnel(ctx, b) }, nil},
		{"duplicate name", func() error { return s.CreateTunnel(ctx, newTunnel("alpha")) }, ErrConflict},
		{"invalid", func() error { return s.CreateTunnel(ctx, bad) }, config.ErrInvalid},
		{"get missing", func() error { _, err := s.GetTunnel(ctx, 999); return err }, ErrNotFound},
		{"get by missing name", func() error { _, err := s.GetTunnelByName(ctx, "zz"); return err }, ErrNotFound},
		{"update", func() error { a.Port, a.SNI = 8443, "example.com"; return s.UpdateTunnel(ctx, a) }, nil},
		{"update to dup name", func() error { c := *b; c.Name = "alpha"; return s.UpdateTunnel(ctx, &c) }, ErrConflict},
		{"update missing", func() error { c := *b; c.ID = 999; return s.UpdateTunnel(ctx, &c) }, ErrNotFound},
		{"delete b", func() error { return s.DeleteTunnel(ctx, b.ID) }, nil},
		{"delete missing", func() error { return s.DeleteTunnel(ctx, b.ID) }, ErrNotFound},
	}
	runSteps(t, steps)

	got, err := s.GetTunnel(ctx, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Port != 8443 || got.SNI != "example.com" || !bytes.Equal(got.Secret, a.Secret) ||
		got.Name != "alpha" || !got.Enabled || got.CreatedAt.IsZero() {
		t.Errorf("get = %+v", got)
	}
	byName, err := s.GetTunnelByName(ctx, "alpha")
	if err != nil || byName.ID != a.ID {
		t.Errorf("get by name = %+v, %v", byName, err)
	}
	list, err := s.ListTunnels(ctx)
	if err != nil || len(list) != 1 || list[0].ID != a.ID {
		t.Errorf("list = %+v, %v", list, err)
	}
}

func TestForwardsCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	tun := newTunnel("t1")
	if err := s.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}
	f1 := &config.Forward{TunnelID: tun.ID, Proto: config.ProtoTCP, PublicPort: 443, DestPort: 8443, Mode: config.ModePreserveIP, Enabled: true}
	f2 := &config.Forward{TunnelID: tun.ID, Proto: config.ProtoUDP, PublicPort: 443, DestPort: 51820, Mode: config.ModeSNAT}
	steps := []struct {
		name string
		run  func() error
		want error
	}{
		{"create tcp", func() error { return s.CreateForward(ctx, f1) }, nil},
		{"same port udp", func() error { return s.CreateForward(ctx, f2) }, nil},
		{"dup proto+port", func() error { c := *f1; return s.CreateForward(ctx, &c) }, ErrConflict},
		{"missing tunnel", func() error { c := *f1; c.TunnelID, c.PublicPort = 999, 80; return s.CreateForward(ctx, &c) }, config.ErrInvalid},
		{"invalid", func() error { c := *f1; c.Mode = "x"; return s.CreateForward(ctx, &c) }, config.ErrInvalid},
		{"get missing", func() error { _, err := s.GetForward(ctx, 999); return err }, ErrNotFound},
		{"update", func() error { f1.DestPort = 9443; return s.UpdateForward(ctx, f1) }, nil},
		{"update missing", func() error { c := *f1; c.ID = 999; return s.UpdateForward(ctx, &c) }, ErrNotFound},
		{"delete f2", func() error { return s.DeleteForward(ctx, f2.ID) }, nil},
		{"delete missing", func() error { return s.DeleteForward(ctx, f2.ID) }, ErrNotFound},
	}
	runSteps(t, steps)

	got, err := s.GetForward(ctx, f1.ID)
	if err != nil || got.DestPort != 9443 || got.Mode != config.ModePreserveIP || !got.Enabled {
		t.Errorf("get = %+v, %v", got, err)
	}
	all, err := s.ListForwards(ctx)
	if err != nil || len(all) != 1 {
		t.Errorf("list = %+v, %v", all, err)
	}
	byTun, err := s.ListForwardsByTunnel(ctx, tun.ID)
	if err != nil || len(byTun) != 1 {
		t.Errorf("list by tunnel = %+v, %v", byTun, err)
	}

	// Deleting the tunnel cascades to its forwards.
	if err := s.DeleteTunnel(ctx, tun.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetForward(ctx, f1.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("forward survived tunnel delete: %v", err)
	}
}

func TestEventsCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	tun := newTunnel("t1")
	if err := s.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	evs := []*config.Event{
		{TunnelID: tun.ID, At: base, Level: config.LevelInfo, Kind: "up", Message: "a"},
		{TunnelID: tun.ID, At: base.Add(time.Minute), Level: config.LevelError, Kind: "down", Message: "b"},
		{At: base.Add(2 * time.Minute), Level: config.LevelWarn, Kind: "system", Message: "c"},
	}
	for _, e := range evs {
		if err := s.AddEvent(ctx, e); err != nil {
			t.Fatalf("add: %v", err)
		}
	}
	if err := s.AddEvent(ctx, &config.Event{Level: "bad", Kind: "x"}); !errors.Is(err, config.ErrInvalid) {
		t.Errorf("invalid event: %v", err)
	}
	noTime := &config.Event{Level: config.LevelInfo, Kind: "now"}
	if err := s.AddEvent(ctx, noTime); err != nil || noTime.At.IsZero() {
		t.Errorf("event without time: %v, at=%v", err, noTime.At)
	}

	got, err := s.GetEvent(ctx, evs[1].ID)
	if err != nil || got.Message != "b" || !got.At.Equal(evs[1].At) || got.TunnelID != tun.ID {
		t.Errorf("get = %+v, %v", got, err)
	}
	if _, err := s.GetEvent(ctx, 999); !errors.Is(err, ErrNotFound) {
		t.Errorf("get missing: %v", err)
	}

	tests := []struct {
		name   string
		filter EventFilter
		want   []string
	}{
		{"by tunnel newest first", EventFilter{TunnelID: tun.ID}, []string{"b", "a"}},
		{"since", EventFilter{Since: base.Add(time.Minute), Limit: 2}, []string{"", "c"}},
		{"limit", EventFilter{Limit: 1}, []string{""}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			list, err := s.ListEvents(ctx, tt.filter)
			if err != nil {
				t.Fatal(err)
			}
			var msgs []string
			for _, e := range list {
				msgs = append(msgs, e.Message)
			}
			if len(msgs) != len(tt.want) {
				t.Fatalf("got %q, want %q", msgs, tt.want)
			}
			for i := range msgs {
				if msgs[i] != tt.want[i] {
					t.Fatalf("got %q, want %q", msgs, tt.want)
				}
			}
		})
	}

	n, err := s.DeleteEventsBefore(ctx, base.Add(90*time.Second))
	if err != nil || n != 2 {
		t.Errorf("prune = %d, %v; want 2", n, err)
	}

	// Deleting a tunnel keeps its remaining events, detached.
	if err := s.DeleteTunnel(ctx, tun.ID); err != nil {
		t.Fatal(err)
	}
	if got, err := s.GetEvent(ctx, evs[2].ID); err != nil || got.TunnelID != 0 {
		t.Errorf("event after tunnel delete = %+v, %v", got, err)
	}
}

func TestSoakResultsCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	start := time.Date(2026, 2, 1, 10, 0, 0, 0, time.UTC)
	r1 := &config.SoakResult{Method: config.MethodTLSRev, Port: 443, StartedAt: start}
	r2 := &config.SoakResult{Method: config.MethodUDPAEAD, Port: 4443, StartedAt: start.Add(time.Hour)}
	steps := []struct {
		name string
		run  func() error
		want error
	}{
		{"create r1", func() error { return s.CreateSoakResult(ctx, r1) }, nil},
		{"create r2", func() error { return s.CreateSoakResult(ctx, r2) }, nil},
		{"invalid", func() error { return s.CreateSoakResult(ctx, &config.SoakResult{Method: "x"}) }, config.ErrInvalid},
		{"get missing", func() error { _, err := s.GetSoakResult(ctx, 999); return err }, ErrNotFound},
		{"finish r1", func() error {
			r1.EndedAt, r1.DeathReason = start.Add(3*time.Hour), "stream_dead"
			return s.UpdateSoakResult(ctx, r1)
		}, nil},
		{"update missing", func() error { c := *r1; c.ID = 999; return s.UpdateSoakResult(ctx, &c) }, ErrNotFound},
		{"delete r2", func() error { return s.DeleteSoakResult(ctx, r2.ID) }, nil},
		{"delete missing", func() error { return s.DeleteSoakResult(ctx, r2.ID) }, ErrNotFound},
	}
	runSteps(t, steps)

	got, err := s.GetSoakResult(ctx, r1.ID)
	if err != nil || !got.EndedAt.Equal(r1.EndedAt) || got.DeathReason != "stream_dead" || !got.StartedAt.Equal(start) {
		t.Errorf("get = %+v, %v", got, err)
	}
	if err := s.CreateSoakResult(ctx, r2); err != nil {
		t.Fatal(err)
	}
	running, err := s.GetSoakResult(ctx, r2.ID)
	if err != nil || !running.EndedAt.IsZero() {
		t.Errorf("running result = %+v, %v", running, err)
	}
	all, err := s.ListSoakResults(ctx, "")
	if err != nil || len(all) != 2 || all[0].ID != r2.ID {
		t.Errorf("list all = %+v, %v", all, err)
	}
	tls, err := s.ListSoakResults(ctx, config.MethodTLSRev)
	if err != nil || len(tls) != 1 || tls[0].ID != r1.ID {
		t.Errorf("list tls-rev = %+v, %v", tls, err)
	}
}

func TestRecordTunnelInterfaceSample_PersistsAcrossRestarts(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	tun := newTunnel("persist")
	if err := s.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}

	// Sample 1: ifindex 12 starts accumulating traffic
	rx, tx, err := s.RecordTunnelInterfaceSample(ctx, tun.ID, 12, 1000, 2000)
	if err != nil || rx != 1000 || tx != 2000 {
		t.Fatalf("sample 1 = (%d, %d, %v); want (1000, 2000, nil)", rx, tx, err)
	}

	// Sample 2: same ifindex 12 grows to 3500 / 5000
	rx, tx, err = s.RecordTunnelInterfaceSample(ctx, tun.ID, 12, 3500, 5000)
	if err != nil || rx != 3500 || tx != 5000 {
		t.Fatalf("sample 2 = (%d, %d, %v); want (3500, 5000, nil)", rx, tx, err)
	}

	// Sample 3: tunnel restarts! Kernel assigns new ifindex 19 starting at 0/0 -> cumulative stays 3500 / 5000
	rx, tx, err = s.RecordTunnelInterfaceSample(ctx, tun.ID, 19, 0, 0)
	if err != nil || rx != 3500 || tx != 5000 {
		t.Fatalf("sample 3 after restart = (%d, %d, %v); want (3500, 5000, nil)", rx, tx, err)
	}

	// Sample 4: new interface transfers 500 / 1200 -> cumulative becomes 4000 / 6200
	rx, tx, err = s.RecordTunnelInterfaceSample(ctx, tun.ID, 19, 500, 1200)
	if err != nil || rx != 4000 || tx != 6200 {
		t.Fatalf("sample 4 = (%d, %d, %v); want (4000, 6200, nil)", rx, tx, err)
	}

	// Sample 5: OS reboot happens to reuse same ifindex 19 but counters dropped to 100 / 300 -> adds 100 / 300
	rx, tx, err = s.RecordTunnelInterfaceSample(ctx, tun.ID, 19, 100, 300)
	if err != nil || rx != 4100 || tx != 6500 {
		t.Fatalf("sample 5 after reboot = (%d, %d, %v); want (4100, 6500, nil)", rx, tx, err)
	}

	// Updating tunnel config must preserve cumulative rx_bytes/tx_bytes!
	got, err := s.GetTunnel(ctx, tun.ID)
	if err != nil {
		t.Fatal(err)
	}
	got.MTU = 1360
	if err := s.UpdateTunnel(ctx, &got); err != nil {
		t.Fatal(err)
	}
	afterUpdate, err := s.GetTunnel(ctx, tun.ID)
	if err != nil || afterUpdate.RxBytes != 4100 || afterUpdate.TxBytes != 6500 {
		t.Fatalf("after UpdateTunnel = (%d, %d, %v); want (4100, 6500, nil)", afterUpdate.RxBytes, afterUpdate.TxBytes, err)
	}
}

// errAny matches any non-nil error in runSteps.
var errAny = errors.New("any error")

func runSteps(t *testing.T, steps []struct {
	name string
	run  func() error
	want error
}) {
	t.Helper()
	for _, st := range steps {
		err := st.run()
		switch {
		case st.want == nil && err != nil:
			t.Fatalf("%s: unexpected error: %v", st.name, err)
		case st.want == errAny && err == nil:
			t.Fatalf("%s: expected an error", st.name)
		case st.want != nil && st.want != errAny && !errors.Is(err, st.want):
			t.Fatalf("%s: got %v, want %v", st.name, err, st.want)
		}
	}
}

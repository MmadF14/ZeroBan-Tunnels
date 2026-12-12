package store

import (
	"bytes"
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestTunnelMetricsCRUDAndPrune(t *testing.T) {
	ctx := context.Background()
	st, err := Open(ctx, filepath.Join(t.TempDir(), "metrics.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	tun := &config.Tunnel{
		Name:     "met1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   bytes.Repeat([]byte{0x07}, config.SecretSize),
		Subnet:   "10.88.7.0/30",
		MTU:      1380,
		Enabled:  true,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	old := now.Add(-10 * 24 * time.Hour)

	if err := st.RecordMetric(ctx, &config.MetricPoint{
		TunnelID: tun.ID, At: old, RxBytes: 100, TxBytes: 200, RTTMs: 42.5, LossPct: 1.2, Up: true,
	}); err != nil {
		t.Fatal(err)
	}
	if err := st.RecordMetric(ctx, &config.MetricPoint{
		TunnelID: tun.ID, At: now, RxBytes: 5000, TxBytes: 8000, RTTMs: 31.0, LossPct: 0.0, Up: true,
	}); err != nil {
		t.Fatal(err)
	}

	// Prune older than 7 days
	if err := st.PruneOldMetrics(ctx, now.Add(-7*24*time.Hour)); err != nil {
		t.Fatal(err)
	}

	pts, err := st.ListMetrics(ctx, tun.ID, now.Add(-24*time.Hour), 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(pts) != 1 || pts[0].RxBytes != 5000 || pts[0].RTTMs != 31.0 {
		t.Fatalf("unexpected metrics after prune: %+v", pts)
	}
}

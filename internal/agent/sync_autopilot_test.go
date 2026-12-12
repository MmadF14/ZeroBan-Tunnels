package agent

import (
	"bytes"
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

type stubUnitMgr struct {
	restarts []string
}

func (m *stubUnitMgr) IsActive(ctx context.Context, unit string) (bool, error) { return true, nil }
func (m *stubUnitMgr) Start(ctx context.Context, unit string) error            { return nil }
func (m *stubUnitMgr) Stop(ctx context.Context, unit string) error             { return nil }
func (m *stubUnitMgr) Restart(ctx context.Context, unit string) error {
	m.restarts = append(m.restarts, unit)
	return nil
}

type stubQualityProvider struct {
	samples map[string]QualitySample
}

func (q *stubQualityProvider) GetQuality(name string) (QualitySample, bool) {
	s, ok := q.samples[name]
	return s, ok
}

func TestSafeConfigSyncCommitAndAutoRollback(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "sync.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	secret := bytes.Repeat([]byte{0x55}, config.SecretSize)
	tun := &config.Tunnel{
		Name:     "synctun",
		Role:     config.RoleKharej,
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.10",
		Port:     4433,
		Secret:   secret,
		Subnet:   "10.88.9.0/30",
		MTU:      1380,
		Enabled:  true,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}

	units := &stubUnitMgr{}
	syncer := NewSafeConfigSyncer(st, units, nil)

	cs := NewControlServer(ControlServerConfig{
		TunnelName: "synctun",
		Role:       config.RoleKharej,
		Secret:     secret,
		ListenAddr: "127.0.0.1:0",
	}, nil, nil, nil)
	cs.SetConfigSyncer(syncer)
	if err := cs.Start(); err != nil {
		t.Fatal(err)
	}
	defer cs.Stop(ctx)

	client := NewControlClient(cs.Addr(), secret, 3*time.Second)

	// 1. Stage a port change with 1s rollback and DO NOT commit -> should auto-rollback to 4433
	resp, err := client.PushConfigSync(ctx, ConfigSyncRequest{
		TxID:        "tx-rollback",
		Port:        5544,
		RollbackSec: 1,
	})
	if err != nil || !resp.Accepted {
		t.Fatalf("stage rollback tx failed: err=%v resp=%+v", err, resp)
	}
	got, _ := st.GetTunnelByName(ctx, "synctun")
	if got.Port != 5544 {
		t.Fatalf("expected staged port 5544, got %d", got.Port)
	}

	time.Sleep(1300 * time.Millisecond)
	got, _ = st.GetTunnelByName(ctx, "synctun")
	if got.Port != 4433 {
		t.Fatalf("expected auto-rollback to port 4433, got %d", got.Port)
	}

	// 2. Stage a port change and COMMIT -> should stay at 6655
	resp, err = client.PushConfigSync(ctx, ConfigSyncRequest{
		TxID:        "tx-commit",
		Port:        6655,
		RollbackSec: 1,
	})
	if err != nil || !resp.Accepted {
		t.Fatalf("stage commit tx failed: err=%v resp=%+v", err, resp)
	}
	if err := client.CommitConfigSync(ctx, "tx-commit"); err != nil {
		t.Fatalf("commit failed: %v", err)
	}
	time.Sleep(1200 * time.Millisecond)
	got, _ = st.GetTunnelByName(ctx, "synctun")
	if got.Port != 6655 {
		t.Fatalf("expected committed port 6655, got %d", got.Port)
	}
}

func TestAutoPilotQualityDegradationSwitch(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "autopilot.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	tun := &config.Tunnel{
		Name:         "aptun",
		Role:         config.RoleIran,
		Method:       config.MethodUDPAEAD,
		IranAddr:     "198.51.100.20",
		Port:         4433,
		BackupMethod: config.MethodTLSRev,
		BackupPort:   8443,
		ActiveMode:   "primary",
		Secret:       bytes.Repeat([]byte{0x66}, config.SecretSize),
		Subnet:       "10.88.10.0/30",
		MTU:          1380,
		Enabled:      true,
	}
	if err := st.CreateTunnel(ctx, tun); err != nil {
		t.Fatal(err)
	}

	units := &stubUnitMgr{}
	fm := NewFailoverManager(st, nil, units, FailoverConfig{}, nil)
	qp := &stubQualityProvider{
		samples: map[string]QualitySample{
			"aptun": {RTTMs: 600, LossPct: 22.5},
		},
	}
	ap := NewAutoPilot(st, fm, qp, AutoPilotConfig{
		MaxLossPct:       15.0,
		MaxRTTMs:         450.0,
		DegradeThreshold: 20 * time.Second,
		SwitchCooldown:   5 * time.Minute,
	}, nil)

	t0 := time.Now()
	if err := ap.EvaluateOnce(ctx, t0); err != nil {
		t.Fatal(err)
	}
	got, _ := st.GetTunnelByName(ctx, "aptun")
	if got.ActiveMode != "primary" {
		t.Fatalf("should not switch before threshold, got %s", got.ActiveMode)
	}

	// After 25s of sustained degradation -> Auto-Pilot switches to backup
	if err := ap.EvaluateOnce(ctx, t0.Add(25*time.Second)); err != nil {
		t.Fatal(err)
	}
	got, _ = st.GetTunnelByName(ctx, "aptun")
	if got.ActiveMode != "backup" {
		t.Fatalf("expected Auto-Pilot to switch to backup, got %s", got.ActiveMode)
	}
}

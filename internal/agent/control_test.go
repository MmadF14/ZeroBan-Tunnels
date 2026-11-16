package agent

import (
	"context"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

type mockCountersProvider struct {
	counters map[string]uint64
}

func (m *mockCountersProvider) GetCounters(ctx context.Context, tunnelName string) (map[string]uint64, error) {
	return m.counters, nil
}

type mockBanChecker struct {
	banned bool
	rules  []string
}

func (m *mockBanChecker) CheckBan(ctx context.Context, peerIP netip.Addr) (BanReport, error) {
	return BanReport{
		Banned:       m.banned,
		MatchedRules: m.rules,
	}, nil
}

func TestControlChannelFlows(t *testing.T) {
	secret := []byte("01234567890123456789012345678901") // 32 bytes
	ctx := context.Background()

	counters := &mockCountersProvider{
		counters: map[string]uint64{
			"rx_packets": 1234,
			"tx_packets": 5678,
			"auth_fail":  2,
		},
	}

	banChecker := &mockBanChecker{
		banned: true,
		rules:  []string{"-A INPUT -s 10.88.1.1/32 -j DROP"},
	}

	srv := NewControlServer(ControlServerConfig{
		TunnelName: "t-test",
		Role:       config.RoleKharej,
		Secret:     secret,
		ListenAddr: "127.0.0.1:0",
	}, counters, banChecker, nil)

	if err := srv.Start(); err != nil {
		t.Fatalf("srv.Start: %v", err)
	}
	defer srv.Stop(ctx)

	serverAddr := srv.Addr()
	client := NewControlClient(serverAddr, secret, 2*time.Second)

	// 1. Test Ping
	t.Run("Ping", func(t *testing.T) {
		resp, err := client.Ping(ctx)
		if err != nil {
			t.Fatalf("Ping: %v", err)
		}
		if !resp.Pong {
			t.Errorf("expected pong true, got false")
		}
		if resp.Tunnel != "t-test" {
			t.Errorf("expected tunnel t-test, got %s", resp.Tunnel)
		}
		if resp.Role != config.RoleKharej {
			t.Errorf("expected role kharej, got %s", resp.Role)
		}
	})

	// 2. Test Clock Skew
	t.Run("ClockSkew", func(t *testing.T) {
		skew, err := client.ClockSkew(ctx)
		if err != nil {
			t.Fatalf("ClockSkew: %v", err)
		}
		if skew < -time.Second || skew > time.Second {
			t.Errorf("expected local clock skew near 0, got %v", skew)
		}
	})

	// 3. Test Counters
	t.Run("Counters", func(t *testing.T) {
		cnts, err := client.Counters(ctx)
		if err != nil {
			t.Fatalf("Counters: %v", err)
		}
		if cnts["rx_packets"] != 1234 || cnts["tx_packets"] != 5678 || cnts["auth_fail"] != 2 {
			t.Errorf("unexpected counters: %+v", cnts)
		}
	})

	// 4. Test BanCheck
	t.Run("BanCheck", func(t *testing.T) {
		rep, err := client.BanCheck(ctx, netip.MustParseAddr("10.88.1.1"))
		if err != nil {
			t.Fatalf("BanCheck: %v", err)
		}
		if !rep.Banned {
			t.Errorf("expected banned true")
		}
		if len(rep.MatchedRules) != 1 || !strings.Contains(rep.MatchedRules[0], "10.88.1.1/32") {
			t.Errorf("unexpected matched rules: %+v", rep.MatchedRules)
		}
	})

	// 5. Test Unauthorized (wrong secret)
	t.Run("Unauthorized_WrongSecret", func(t *testing.T) {
		badClient := NewControlClient(serverAddr, []byte("wrongsecretwrongsecretwrongsecre"), 2*time.Second)
		_, err := badClient.Ping(ctx)
		if err == nil {
			t.Fatal("expected error with wrong secret, got nil")
		}
		if !strings.Contains(err.Error(), "401") {
			t.Errorf("expected 401 error, got: %v", err)
		}
	})
}

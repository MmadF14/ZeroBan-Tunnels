package diag

import (
	"context"
	"fmt"
	"net"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestSearchPMTU(t *testing.T) {
	ctx := context.Background()

	// Mock probe: payload <= 1392 (MTU 1420) succeeds, > 1392 fails
	probeMTUFunc = func(ctx context.Context, target string, payload int, timeout time.Duration) bool {
		return payload <= 1392
	}
	defer func() { probeMTUFunc = probeMTUDefault }()

	res, err := SearchPMTU(ctx, "1.1.1.1", 1200, 1500, time.Second)
	if err != nil {
		t.Fatalf("SearchPMTU: %v", err)
	}

	if res.MTU != 1420 {
		t.Errorf("expected MTU 1420, got %d", res.MTU)
	}
}

func TestCheckTCP(t *testing.T) {
	ctx := context.Background()

	// 1. Success case: start temporary listener
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("net.Listen: %v", err)
	}
	defer ln.Close()

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			_ = conn.Close()
		}
	}()

	res := CheckTCP(ctx, ln.Addr().String(), time.Second)
	if !res.Success {
		t.Fatalf("expected success, got error: %s", res.Error)
	}
	if res.Latency < 0 {
		t.Errorf("expected non-negative latency, got %v", res.Latency)
	}

	// 2. Failure case: closed port
	failRes := CheckTCP(ctx, "127.0.0.1:54321", 100*time.Millisecond)
	if failRes.Success {
		t.Fatal("expected failure on closed port, got success")
	}
}

func TestTraceroute(t *testing.T) {
	ctx := context.Background()

	// Mock ping: hop 1 returns ttl exceeded, hop 2 returns success
	pingTTLFunc = func(ctx context.Context, target string, ttl int, timeout time.Duration) ([]byte, error) {
		if ttl == 1 {
			return []byte("From 192.168.1.1: icmp_seq=1 Time to live exceeded"), fmt.Errorf("exit 1")
		}
		return []byte("64 bytes from 8.8.8.8: icmp_seq=1 ttl=64 time=10.2 ms"), nil
	}
	defer func() { pingTTLFunc = pingTTLDefault }()

	hops, err := Traceroute(ctx, "8.8.8.8", 10, time.Second)
	if err != nil {
		t.Fatalf("Traceroute: %v", err)
	}

	if len(hops) != 2 {
		t.Fatalf("expected 2 hops, got %d", len(hops))
	}
	if hops[0].Host != "192.168.1.1" || hops[0].Reached {
		t.Errorf("unexpected hop 0: %+v", hops[0])
	}
	if hops[1].Host != "8.8.8.8" || !hops[1].Reached {
		t.Errorf("unexpected hop 1: %+v", hops[1])
	}
}

func TestMeasureClockSkew(t *testing.T) {
	secret := []byte("01234567890123456789012345678901")
	ctx := context.Background()

	srv := agent.NewControlServer(agent.ControlServerConfig{
		TunnelName: "skew-test",
		Role:       config.RoleKharej,
		Secret:     secret,
		ListenAddr: "127.0.0.1:0",
	}, nil, nil, nil)

	if err := srv.Start(); err != nil {
		t.Fatalf("srv.Start: %v", err)
	}
	defer srv.Stop(ctx)

	client := agent.NewControlClient(srv.Addr(), secret, 2*time.Second)
	res, err := MeasureClockSkew(ctx, client)
	if err != nil {
		t.Fatalf("MeasureClockSkew: %v", err)
	}

	if res.Skew < -time.Second || res.Skew > time.Second {
		t.Errorf("expected local clock skew near 0, got %v", res.Skew)
	}
	if res.LocalTime.IsZero() || res.PeerTime.IsZero() {
		t.Errorf("expected non-zero times: local=%v, peer=%v", res.LocalTime, res.PeerTime)
	}
}

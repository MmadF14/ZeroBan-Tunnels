package rathole

import (
	"bytes"
	"context"
	"net"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestCarrier_EndToEnd(t *testing.T) {
	secret := make([]byte, config.SecretSize)
	for i := range secret {
		secret[i] = byte(i + 13)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Iran (Server)
	srvCarrier, err := New(Config{
		TunnelName:        "zb-rathole-test",
		Role:              config.RoleIran,
		Port:              port,
		ListenAddr:        "127.0.0.1",
		Secret:            secret,
		PoolSize:          2,
		HeartbeatInterval: 1 * time.Second,
		HeartbeatTimeout:  3 * time.Second,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srvCarrier.Close()

	if err := srvCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}

	// 2. Kharej (Client)
	clientCarrier, err := New(Config{
		TunnelName:        "zb-rathole-test",
		Role:              config.RoleKharej,
		IranAddr:          "127.0.0.1",
		Port:              port,
		Secret:            secret,
		PoolSize:          2,
		HeartbeatInterval: 1 * time.Second,
		HeartbeatTimeout:  3 * time.Second,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer clientCarrier.Close()

	if err := clientCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}

	// Wait for StateUp
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if srvCarrier.State() == carrier.StateUp && clientCarrier.State() == carrier.StateUp {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if srvCarrier.State() != carrier.StateUp || clientCarrier.State() != carrier.StateUp {
		t.Fatalf("carriers not up: srv=%s, client=%s", srvCarrier.State(), clientCarrier.State())
	}

	// 3. Test multi-packet transfer Kharej -> Iran
	testPkts := [][]byte{
		[]byte("RATHOLE-PACKET-1"),
		[]byte("RATHOLE-PACKET-2"),
		[]byte("RATHOLE-PACKET-3"),
		[]byte("RATHOLE-PACKET-4"),
	}

	recvBuf := make([]byte, 1500)
	for _, pkt := range testPkts {
		if err := clientCarrier.Send(pkt); err != nil {
			t.Fatalf("client send failed: %v", err)
		}
		n, err := srvCarrier.Recv(recvBuf)
		if err != nil {
			t.Fatalf("server recv failed: %v", err)
		}
		if !bytes.Equal(recvBuf[:n], pkt) {
			t.Fatalf("payload mismatch: expected %q, got %q", pkt, recvBuf[:n])
		}
	}

	// 4. Test Iran -> Kharej transfer
	for _, pkt := range testPkts {
		if err := srvCarrier.Send(pkt); err != nil {
			t.Fatalf("server send failed: %v", err)
		}
		n, err := clientCarrier.Recv(recvBuf)
		if err != nil {
			t.Fatalf("client recv failed: %v", err)
		}
		if !bytes.Equal(recvBuf[:n], pkt) {
			t.Fatalf("payload mismatch: expected %q, got %q", pkt, recvBuf[:n])
		}
	}

	// 5. Verify resilience: close one channel explicitly and verify other keeps working
	clientCarrier.mu.RLock()
	if len(clientCarrier.channels) > 0 {
		chToKill := clientCarrier.channels[0]
		clientCarrier.mu.RUnlock()
		clientCarrier.closeChannel(chToKill)
	} else {
		clientCarrier.mu.RUnlock()
	}

	// Packet should still go through on surviving channel
	failoverPkt := []byte("FAILOVER-PACKET-AFTER-CHANNEL-KILL")
	if err := clientCarrier.Send(failoverPkt); err != nil {
		t.Fatalf("failover send failed: %v", err)
	}
	n, err := srvCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("failover recv failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], failoverPkt) {
		t.Fatalf("failover payload mismatch: expected %q, got %q", failoverPkt, recvBuf[:n])
	}
}

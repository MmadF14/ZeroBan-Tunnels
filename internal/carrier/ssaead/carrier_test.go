package ssaead

import (
	"bytes"
	"context"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestChunkReadWrite(t *testing.T) {
	secret := make([]byte, 32)
	for i := range secret {
		secret[i] = 0x5a
	}
	salt := make([]byte, 32)
	for i := range salt {
		salt[i] = 0x12
	}

	aead, err := deriveAEAD(secret, salt)
	if err != nil {
		t.Fatal(err)
	}

	var writeNonce, readNonce atomic.Uint64
	var buf bytes.Buffer

	testData := []byte("hello-shadowsocks-aead-chunk-test")
	if err := writeChunk(&buf, aead, &writeNonce, testData); err != nil {
		t.Fatalf("writeChunk failed: %v", err)
	}

	readBack, err := readChunk(&buf, aead, &readNonce)
	if err != nil {
		t.Fatalf("readChunk failed: %v", err)
	}

	if !bytes.Equal(readBack, testData) {
		t.Fatalf("mismatch: expected %q, got %q", testData, readBack)
	}

	// Test tamper detection
	buf.Reset()
	_ = writeChunk(&buf, aead, &writeNonce, testData)
	tampered := buf.Bytes()
	tampered[len(tampered)-1] ^= 0xff // flip bit

	readNonce.Store(writeNonce.Load() - 2)
	_, err = readChunk(bytes.NewReader(tampered), aead, &readNonce)
	if err == nil {
		t.Fatal("expected error on tampered chunk, got nil")
	}
}

func TestCarrier_EndToEnd(t *testing.T) {
	secret := make([]byte, config.SecretSize)
	for i := range secret {
		secret[i] = byte(i + 42)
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
		TunnelName: "zb-ss-test",
		Role:       config.RoleIran,
		Port:       port,
		ListenAddr: "127.0.0.1",
		Secret:     secret,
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
		TunnelName: "zb-ss-test",
		Role:       config.RoleKharej,
		IranAddr:   "127.0.0.1",
		Port:       port,
		Secret:     secret,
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

	// 3. Kharej -> Iran
	pkt1 := []byte("SS-AEAD-PACKET-1")
	if err := clientCarrier.Send(pkt1); err != nil {
		t.Fatalf("send pkt1 failed: %v", err)
	}

	recvBuf := make([]byte, 1500)
	n, err := srvCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("recv pkt1 failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], pkt1) {
		t.Fatalf("pkt1 mismatch: got %q", recvBuf[:n])
	}

	// 4. Iran -> Kharej
	pkt2 := []byte("SS-AEAD-PACKET-2")
	if err := srvCarrier.Send(pkt2); err != nil {
		t.Fatalf("send pkt2 failed: %v", err)
	}

	n, err = clientCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("recv pkt2 failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], pkt2) {
		t.Fatalf("pkt2 mismatch: got %q", recvBuf[:n])
	}

	// Verify counters
	if srvCarrier.Counters().RxPackets != 1 || srvCarrier.Counters().TxPackets != 1 {
		t.Errorf("server counters mismatch: %+v", srvCarrier.Counters())
	}
	if clientCarrier.Counters().RxPackets != 1 || clientCarrier.Counters().TxPackets != 1 {
		t.Errorf("client counters mismatch: %+v", clientCarrier.Counters())
	}
}

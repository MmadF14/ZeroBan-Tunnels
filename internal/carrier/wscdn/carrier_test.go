package wscdn

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestWebSocketFraming(t *testing.T) {
	var buf bytes.Buffer
	testPayload := []byte("hello-websocket-frame-1234567890")

	// 1. Binary masked frame
	if err := WriteFrame(&buf, OpcodeBinary, testPayload, true); err != nil {
		t.Fatalf("WriteFrame failed: %v", err)
	}

	opcode, payload, err := ReadFrame(&buf)
	if err != nil {
		t.Fatalf("ReadFrame failed: %v", err)
	}
	if opcode != OpcodeBinary {
		t.Errorf("expected OpcodeBinary (0x2), got %d", opcode)
	}
	if !bytes.Equal(payload, testPayload) {
		t.Errorf("payload mismatch: expected %q, got %q", testPayload, payload)
	}

	// 2. Ping unmasked frame
	pingPayload := []byte("ping-test")
	if err := WriteFrame(&buf, OpcodePing, pingPayload, false); err != nil {
		t.Fatalf("WriteFrame ping failed: %v", err)
	}

	opcode, payload, err = ReadFrame(&buf)
	if err != nil {
		t.Fatalf("ReadFrame ping failed: %v", err)
	}
	if opcode != OpcodePing {
		t.Errorf("expected OpcodePing (0x9), got %d", opcode)
	}
	if !bytes.Equal(payload, pingPayload) {
		t.Errorf("ping payload mismatch: expected %q, got %q", pingPayload, payload)
	}
}

func TestHandshakeSuccess(t *testing.T) {
	c1, c2 := net.Pipe()
	defer c1.Close()
	defer c2.Close()

	errChan := make(chan error, 2)

	go func() {
		upgraded, err := ServerHandshake(c1, "/test-ws", 2*time.Second)
		if err != nil {
			errChan <- err
			return
		}
		if !upgraded {
			errChan <- fmt.Errorf("server handshake failed to upgrade")
			return
		}
		errChan <- nil
	}()

	go func() {
		err := ClientHandshake(c2, "example.com", "/test-ws", 2*time.Second)
		errChan <- err
	}()

	for i := 0; i < 2; i++ {
		select {
		case err := <-errChan:
			if err != nil {
				t.Fatalf("handshake error: %v", err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("handshake timed out")
		}
	}
}

func TestCarrier_EndToEnd(t *testing.T) {
	secret := make([]byte, config.SecretSize)
	for i := range secret {
		secret[i] = byte(i + 1)
	}

	// Pick a free local TCP port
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
		TunnelName: "zb-test",
		Role:       config.RoleIran,
		Port:       port,
		ListenAddr: "127.0.0.1",
		Secret:     secret,
		Path:       "/zb-stream",
	}, nil)
	if err != nil {
		t.Fatalf("create server carrier: %v", err)
	}
	defer srvCarrier.Close()

	if err := srvCarrier.Start(ctx); err != nil {
		t.Fatalf("start server carrier: %v", err)
	}

	// 2. Kharej (Client)
	clientCarrier, err := New(Config{
		TunnelName: "zb-test",
		Role:       config.RoleKharej,
		IranAddr:   "127.0.0.1",
		Port:       port,
		Secret:     secret,
		Path:       "/zb-stream",
	}, nil)
	if err != nil {
		t.Fatalf("create client carrier: %v", err)
	}
	defer clientCarrier.Close()

	if err := clientCarrier.Start(ctx); err != nil {
		t.Fatalf("start client carrier: %v", err)
	}

	// Wait for connection to come up
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if srvCarrier.State() == carrier.StateUp && clientCarrier.State() == carrier.StateUp {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if srvCarrier.State() != carrier.StateUp || clientCarrier.State() != carrier.StateUp {
		t.Fatalf("carriers did not reach up state: srv=%s, client=%s", srvCarrier.State(), clientCarrier.State())
	}

	// 3. Test Kharej -> Iran packet delivery
	testPkt1 := []byte("IP-PACKET-DATA-KHAREJ-TO-IRAN-001")
	if err := clientCarrier.Send(testPkt1); err != nil {
		t.Fatalf("client send failed: %v", err)
	}

	recvBuf := make([]byte, 1500)
	n, err := srvCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("server recv failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], testPkt1) {
		t.Fatalf("server received payload mismatch: expected %q, got %q", testPkt1, recvBuf[:n])
	}

	// 4. Test Iran -> Kharej packet delivery
	testPkt2 := []byte("IP-PACKET-DATA-IRAN-TO-KHAREJ-002")
	if err := srvCarrier.Send(testPkt2); err != nil {
		t.Fatalf("server send failed: %v", err)
	}

	n, err = clientCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("client recv failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], testPkt2) {
		t.Fatalf("client received payload mismatch: expected %q, got %q", testPkt2, recvBuf[:n])
	}

	// Check counters
	srvCounters := srvCarrier.Counters()
	clientCounters := clientCarrier.Counters()

	if srvCounters.RxPackets != 1 || srvCounters.TxPackets != 1 {
		t.Errorf("server counters mismatch: rx=%d, tx=%d", srvCounters.RxPackets, srvCounters.TxPackets)
	}
	if clientCounters.RxPackets != 1 || clientCounters.TxPackets != 1 {
		t.Errorf("client counters mismatch: rx=%d, tx=%d", clientCounters.RxPackets, clientCounters.TxPackets)
	}
}

func TestCarrier_EndToEnd_TLS(t *testing.T) {
	secret := make([]byte, config.SecretSize)
	for i := range secret {
		secret[i] = byte(i + 1)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Iran (Server with TLS)
	srvCarrier, err := New(Config{
		TunnelName: "zb-tls-test",
		Role:       config.RoleIran,
		Port:       port,
		ListenAddr: "127.0.0.1",
		Secret:     secret,
		Path:       "/zb-stream",
		UseTLS:     true,
	}, nil)
	if err != nil {
		t.Fatalf("create server carrier: %v", err)
	}
	defer srvCarrier.Close()

	if err := srvCarrier.Start(ctx); err != nil {
		t.Fatalf("start server carrier: %v", err)
	}

	// 2. Kharej (Client with TLS)
	clientCarrier, err := New(Config{
		TunnelName: "zb-tls-test",
		Role:       config.RoleKharej,
		IranAddr:   "127.0.0.1",
		Port:       port,
		Secret:     secret,
		Path:       "/zb-stream",
		UseTLS:     true,
		SNI:        "speedtest.net",
	}, nil)
	if err != nil {
		t.Fatalf("create client carrier: %v", err)
	}
	defer clientCarrier.Close()

	if err := clientCarrier.Start(ctx); err != nil {
		t.Fatalf("start client carrier: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if srvCarrier.State() == carrier.StateUp && clientCarrier.State() == carrier.StateUp {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if srvCarrier.State() != carrier.StateUp || clientCarrier.State() != carrier.StateUp {
		t.Fatalf("carriers did not reach up state with TLS: srv=%s, client=%s", srvCarrier.State(), clientCarrier.State())
	}
}

func TestCarrier_EndToEnd_TLS_Direct(t *testing.T) {
	secret := make([]byte, config.SecretSize)
	for i := range secret {
		secret[i] = byte(i + 1)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// In DIRECT mode:
	// Kharej is the Server listening on port
	kharejCarrier, err := New(Config{
		TunnelName: "zb-tls-direct",
		Role:       config.RoleKharej,
		Port:       port,
		ListenAddr: "127.0.0.1",
		Secret:     secret,
		Profile:    "direct",
		Path:       "/zb-stream",
		UseTLS:     true,
	}, nil)
	if err != nil {
		t.Fatalf("create kharej direct carrier: %v", err)
	}
	defer kharejCarrier.Close()

	if err := kharejCarrier.Start(ctx); err != nil {
		t.Fatalf("start kharej direct carrier: %v", err)
	}

	// Iran is the Client dialing Kharej
	iranCarrier, err := New(Config{
		TunnelName: "zb-tls-direct",
		Role:       config.RoleIran,
		IranAddr:   "127.0.0.1", // In direct mode on Iran, IranAddr holds remote Kharej target host
		Port:       port,
		Secret:     secret,
		Profile:    "direct",
		Path:       "/zb-stream",
		UseTLS:     true,
		SNI:        "speedtest.net",
	}, nil)
	if err != nil {
		t.Fatalf("create iran direct carrier: %v", err)
	}
	defer iranCarrier.Close()

	if err := iranCarrier.Start(ctx); err != nil {
		t.Fatalf("start iran direct carrier: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if kharejCarrier.State() == carrier.StateUp && iranCarrier.State() == carrier.StateUp {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if kharejCarrier.State() != carrier.StateUp || iranCarrier.State() != carrier.StateUp {
		t.Fatalf("direct carriers did not reach up state with TLS: kharej=%s, iran=%s", kharejCarrier.State(), iranCarrier.State())
	}
}

func TestCarrier_DecoyOnProbe(t *testing.T) {
	secret := make([]byte, config.SecretSize)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srvCarrier, err := New(Config{
		TunnelName: "zb-test",
		Role:       config.RoleIran,
		Port:       port,
		ListenAddr: "127.0.0.1",
		Secret:     secret,
		Path:       "/zb-stream",
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srvCarrier.Close()

	if err := srvCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}

	time.Sleep(100 * time.Millisecond)

	// Make ordinary HTTP GET probe
	resp, err := http.Get(fmt.Sprintf("http://127.0.0.1:%d/random-path", port))
	if err != nil {
		t.Fatalf("HTTP probe failed: %v", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("expected decoy 404, got %d", resp.StatusCode)
	}
	if !strings.Contains(string(body), "404 Not Found") {
		t.Errorf("expected 404 body, got %s", string(body))
	}

	if srvCarrier.Counters().DecoyServed != 1 {
		t.Errorf("expected 1 decoy served, got %d", srvCarrier.Counters().DecoyServed)
	}
}

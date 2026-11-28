package tlsrev

import (
	"bytes"
	"context"
	"crypto/tls"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

var testSecret = bytes.Repeat([]byte{0x77}, config.SecretSize)

func TestAuthFrame(t *testing.T) {
	now := time.Now()
	streamID := uint32(42)

	frame := createAuthFrame(testSecret, streamID, now)
	if len(frame) != authFrameSize {
		t.Fatalf("auth frame size %d, want %d", len(frame), authFrameSize)
	}

	gotID, err := verifyAuthFrame(testSecret, frame, now)
	if err != nil {
		t.Fatalf("verifyAuthFrame failed: %v", err)
	}
	if gotID != streamID {
		t.Errorf("got streamID %d, want %d", gotID, streamID)
	}

	// Test wrong secret
	wrongSecret := bytes.Repeat([]byte{0x88}, config.SecretSize)
	if _, err := verifyAuthFrame(wrongSecret, frame, now); err != ErrAuthFailed {
		t.Errorf("expected ErrAuthFailed, got %v", err)
	}

	// Test clock skew
	oldTime := now.Add(8 * 24 * time.Hour)
	if _, err := verifyAuthFrame(testSecret, frame, oldTime); err == nil {
		t.Error("expected clock skew error, got nil")
	}
}

func TestDecoyServedOnInvalidAuth(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		ListenAddr:  "127.0.0.1",
		Port:        0,
		Secret:      testSecret,
		SNI:         "localhost",
		AuthTimeout: 200 * time.Millisecond,
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	_, portStr, err := net.SplitHostPort(iran.listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}

	// Dial with a standard TLS client and send garbage instead of auth frame
	tlsConn, err := tls.Dial("tcp", net.JoinHostPort("127.0.0.1", portStr), &tls.Config{
		InsecureSkipVerify: true,
		MinVersion:         tls.VersionTLS13,
		MaxVersion:         tls.VersionTLS13,
	})
	if err != nil {
		t.Fatalf("tls.Dial failed: %v", err)
	}
	defer tlsConn.Close()

	// Send an unauthenticated HTTP GET request as an active prober would
	_, _ = tlsConn.Write([]byte("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n"))

	// Read response: must be the decoy HTTP response
	respBuf := make([]byte, 512)
	n, err := tlsConn.Read(respBuf)
	if err != nil && err != io.EOF {
		t.Fatalf("read decoy response failed: %v", err)
	}

	respStr := string(respBuf[:n])
	if (!strings.Contains(respStr, "200 OK") && !strings.Contains(respStr, "404 Not Found")) || !strings.Contains(respStr, "nginx") {
		t.Fatalf("expected decoy response, got %q", respStr)
	}

	time.Sleep(50 * time.Millisecond)

	cnt := iran.Counters()
	if cnt.DecoyServed == 0 || cnt.AuthFail == 0 {
		t.Errorf("expected DecoyServed and AuthFail > 0, got %+v", cnt)
	}
}

func TestDecoyProxyToCustomServer(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Start mock local website on loopback
	decoyLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer decoyLn.Close()

	go func() {
		for {
			conn, err := decoyLn.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				buf := make([]byte, 512)
				_, _ = c.Read(buf)
				_, _ = c.Write([]byte("HTTP/1.1 200 OK\r\nServer: MyCustomSite\r\nContent-Length: 17\r\n\r\nHello Decoy World"))
			}(conn)
		}
	}()

	decoyAddr := decoyLn.Addr().String()

	// 2. Start Iran server configured with DecoyAddr
	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		ListenAddr:  "127.0.0.1",
		Port:        0,
		Secret:      testSecret,
		SNI:         "localhost",
		AuthTimeout: 200 * time.Millisecond,
		DecoyAddr:   decoyAddr,
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	_, portStr, err := net.SplitHostPort(iran.listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}

	// 3. Dial with standard TLS client as prober
	tlsConn, err := tls.Dial("tcp", net.JoinHostPort("127.0.0.1", portStr), &tls.Config{
		InsecureSkipVerify: true,
		MinVersion:         tls.VersionTLS13,
		MaxVersion:         tls.VersionTLS13,
	})
	if err != nil {
		t.Fatalf("tls.Dial failed: %v", err)
	}
	defer tlsConn.Close()

	// Send an unauthenticated HTTP GET probe
	_, _ = tlsConn.Write([]byte("GET /index.html HTTP/1.1\r\nHost: localhost\r\n\r\n"))

	// 4. Verify received response came from the custom decoy backend!
	respBuf := make([]byte, 512)
	n, err := tlsConn.Read(respBuf)
	if err != nil && err != io.EOF {
		t.Fatalf("read custom decoy response failed: %v", err)
	}

	respStr := string(respBuf[:n])
	if !strings.Contains(respStr, "Hello Decoy World") || !strings.Contains(respStr, "MyCustomSite") {
		t.Fatalf("expected custom decoy site response, got %q", respStr)
	}

	time.Sleep(50 * time.Millisecond)

	cnt := iran.Counters()
	if cnt.DecoyServed == 0 || cnt.AuthFail == 0 {
		t.Errorf("expected DecoyServed and AuthFail > 0, got %+v", cnt)
	}
}

func TestHash5Tuple(t *testing.T) {
	// Synthesize IPv4 TCP packet (20 bytes IP header + 20 bytes TCP header)
	pkt1 := make([]byte, 40)
	pkt1[0] = 0x45 // IPv4, IHL = 5 (20 bytes)
	pkt1[9] = 6    // TCP
	copy(pkt1[12:16], []byte{192, 168, 1, 10})
	copy(pkt1[16:20], []byte{10, 0, 0, 1})
	pkt1[20], pkt1[21] = 0x1f, 0x90 // SrcPort: 8080
	pkt1[22], pkt1[23] = 0x01, 0xbb // DstPort: 443

	h1 := Hash5Tuple(pkt1)
	h2 := Hash5Tuple(pkt1)
	if h1 != h2 {
		t.Errorf("Hash5Tuple not deterministic: %d vs %d", h1, h2)
	}

	// Change destination port
	pkt2 := make([]byte, 40)
	copy(pkt2, pkt1)
	pkt2[22], pkt2[23] = 0x00, 0x50 // DstPort: 80

	h3 := Hash5Tuple(pkt2)
	if h1 == h3 {
		t.Errorf("Hash5Tuple must produce different hashes for different ports: %d == %d", h1, h3)
	}
}

func TestTLSRev_PoolCommunication(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Start Iran server with 3 streams
	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		ListenAddr:  "127.0.0.1",
		Port:        0,
		Secret:      testSecret,
		StreamCount: 3,
		SNI:         "localhost",
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	_, portStr, _ := net.SplitHostPort(iran.listener.Addr().String())
	var iranPort int
	for _, c := range portStr {
		iranPort = iranPort*10 + int(c-'0')
	}

	// 2. Start Kharej client with 3 streams
	kharejCfg := Config{
		TunnelName:  "zb-kharej",
		Role:        config.RoleKharej,
		ListenAddr:  "127.0.0.1",
		IranAddr:    "127.0.0.1",
		Port:        iranPort,
		Secret:      testSecret,
		StreamCount: 3,
		SNI:         "localhost",
	}

	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Wait for 3 streams to connect and authenticate
	var connected bool
	for i := 0; i < 20; i++ {
		time.Sleep(100 * time.Millisecond)
		if iran.pool.healthyCount() == 3 && kharej.pool.healthyCount() == 3 {
			connected = true
			break
		}
	}
	if !connected {
		t.Fatalf("streams failed to connect: iran has %d, kharej has %d (want 3)",
			iran.pool.healthyCount(), kharej.pool.healthyCount())
	}

	if iran.State() != carrier.StateUp || kharej.State() != carrier.StateUp {
		t.Fatalf("states want up, got iran=%v, kharej=%v", iran.State(), kharej.State())
	}

	// 3. Send 10 packets from Kharej to Iran
	for i := 0; i < 10; i++ {
		pkt := []byte("packet-data-from-kharej")
		if err := kharej.Send(pkt); err != nil {
			t.Fatalf("send packet %d failed: %v", i, err)
		}

		buf := make([]byte, 1024)
		n, err := iran.Recv(buf)
		if err != nil {
			t.Fatalf("recv packet %d failed: %v", i, err)
		}
		if !bytes.Equal(buf[:n], pkt) {
			t.Fatalf("packet %d content mismatch", i)
		}
	}

	// 4. Send 10 packets from Iran to Kharej
	for i := 0; i < 10; i++ {
		pkt := []byte("packet-data-from-iran")
		if err := iran.Send(pkt); err != nil {
			t.Fatalf("send reply %d failed: %v", i, err)
		}

		buf := make([]byte, 1024)
		n, err := kharej.Recv(buf)
		if err != nil {
			t.Fatalf("recv reply %d failed: %v", i, err)
		}
		if !bytes.Equal(buf[:n], pkt) {
			t.Fatalf("reply %d content mismatch", i)
		}
	}

	// Verify counters
	if kharej.Counters().TxPackets != 10 || kharej.Counters().RxPackets != 10 {
		t.Errorf("kharej packet count mismatch: %+v", kharej.Counters())
	}
	if iran.Counters().TxPackets != 10 || iran.Counters().RxPackets != 10 {
		t.Errorf("iran packet count mismatch: %+v", iran.Counters())
	}
}

func TestStreamDeadAndReplaced(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		ListenAddr:  "127.0.0.1",
		Port:        0,
		Secret:      testSecret,
		StreamCount: 2,
		SNI:         "localhost",
		AuthTimeout: 500 * time.Millisecond,
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	_, portStr, _ := net.SplitHostPort(iran.listener.Addr().String())
	var iranPort int
	for _, c := range portStr {
		iranPort = iranPort*10 + int(c-'0')
	}

	kharejCfg := Config{
		TunnelName:  "zb-kharej",
		Role:        config.RoleKharej,
		ListenAddr:  "127.0.0.1",
		IranAddr:    "127.0.0.1",
		Port:        iranPort,
		Secret:      testSecret,
		StreamCount: 2,
		SNI:         "localhost",
	}

	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Wait for 2 streams to be healthy
	for i := 0; i < 20; i++ {
		time.Sleep(100 * time.Millisecond)
		if kharej.pool.healthyCount() == 2 && iran.pool.healthyCount() == 2 {
			break
		}
	}
	if kharej.pool.healthyCount() != 2 {
		t.Fatalf("expected 2 streams, got %d", kharej.pool.healthyCount())
	}

	// Kill one stream from kharej's pool
	kharej.pool.mu.RLock()
	var victim *Stream
	for _, s := range kharej.pool.streams {
		victim = s
		break
	}
	kharej.pool.mu.RUnlock()

	if victim == nil {
		t.Fatal("no victim stream found")
	}

	// Close victim connection
	victim.markDead("test killing stream")

	// Wait for stream dead counter and replacement
	var replaced bool
	for i := 0; i < 30; i++ {
		time.Sleep(100 * time.Millisecond)
		if kharej.Counters().StreamDead >= 1 && kharej.pool.healthyCount() == 2 {
			replaced = true
			break
		}
	}

	if !replaced {
		t.Errorf("stream was not replaced: streamDead=%d, healthyCount=%d",
			kharej.Counters().StreamDead, kharej.pool.healthyCount())
	}
}

func TestStreamRotation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		ListenAddr:  "127.0.0.1",
		Port:        0,
		Secret:      testSecret,
		StreamCount: 2,
		SNI:         "localhost",
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	_, portStr, _ := net.SplitHostPort(iran.listener.Addr().String())
	var iranPort int
	for _, c := range portStr {
		iranPort = iranPort*10 + int(c-'0')
	}

	kharejCfg := Config{
		TunnelName:  "zb-kharej",
		Role:        config.RoleKharej,
		ListenAddr:  "127.0.0.1",
		IranAddr:    "127.0.0.1",
		Port:        iranPort,
		Secret:      testSecret,
		StreamCount: 2,
		SNI:         "localhost",
		MinRotate:   60 * time.Millisecond,
		MaxRotate:   120 * time.Millisecond,
	}

	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Wait for 2 streams to be healthy
	for i := 0; i < 20; i++ {
		time.Sleep(50 * time.Millisecond)
		if kharej.pool.healthyCount() == 2 && iran.pool.healthyCount() == 2 {
			break
		}
	}
	if kharej.pool.healthyCount() != 2 {
		t.Fatalf("expected 2 healthy streams, got %d", kharej.pool.healthyCount())
	}

	// Send an initial packet to verify connectivity before rotation
	testPkt := []byte{0x45, 0x00, 0x00, 0x1c, 0x00, 0x01, 0x00, 0x00, 0x40, 0x01, 0x00, 0x00, 10, 88, 1, 2, 10, 88, 1, 1}
	if err := kharej.Send(testPkt); err != nil {
		t.Fatalf("send before rotation failed: %v", err)
	}
	recvBuf := make([]byte, 1500)
	n, err := iran.Recv(recvBuf)
	if err != nil || !bytes.Equal(recvBuf[:n], testPkt) {
		t.Fatalf("recv before rotation failed: n=%d, err=%v", n, err)
	}

	// Wait for rotation to occur (MinRotate is 60ms, wait up to 2.5s)
	var rotated bool
	for i := 0; i < 50; i++ {
		time.Sleep(50 * time.Millisecond)
		if kharej.Counters().StreamRotated >= 1 && iran.Counters().StreamRotated >= 1 {
			rotated = true
			break
		}
	}

	if !rotated {
		t.Fatalf("stream was not rotated in time: kharej_rotated=%d, iran_rotated=%d",
			kharej.Counters().StreamRotated, iran.Counters().StreamRotated)
	}

	// Verify no false stream_dead on Iran
	if iran.Counters().StreamDead != 0 {
		t.Errorf("iran StreamDead = %d, expected 0 during clean rotation", iran.Counters().StreamDead)
	}

	// Send another packet after rotation to verify connectivity continues smoothly
	testPkt2 := []byte{0x45, 0x00, 0x00, 0x1c, 0x00, 0x02, 0x00, 0x00, 0x40, 0x01, 0x00, 0x00, 10, 88, 1, 2, 10, 88, 1, 1}
	if err := kharej.Send(testPkt2); err != nil {
		t.Fatalf("send after rotation failed: %v", err)
	}
	n2, err := iran.Recv(recvBuf)
	if err != nil || !bytes.Equal(recvBuf[:n2], testPkt2) {
		t.Fatalf("recv after rotation failed: n=%d, err=%v", n2, err)
	}

	// Pool should maintain stream count
	if kharej.pool.healthyCount() < 2 {
		t.Errorf("kharej healthy count = %d, expected >= 2", kharej.pool.healthyCount())
	}
}


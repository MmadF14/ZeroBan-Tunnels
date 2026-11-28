package udpaead

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"math/bits"
	"math/rand"
	"net"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

var testSecret = bytes.Repeat([]byte{0x42}, config.SecretSize)

func TestSeqObfuscator(t *testing.T) {
	obfs := newSeqObfuscator(testSecret)

	testSeqs := []uint64{
		0, 1, 2, 3, 4, 5, 100, 255, 1024, 65535,
		1 << 31, 1 << 32, (1 << 32) + 1, 1 << 48, math.MaxUint64 - 1, math.MaxUint64,
	}

	for _, s := range testSeqs {
		encoded := obfs.Obfuscate(s)
		decoded := obfs.Deobfuscate(encoded)
		if decoded != s {
			t.Fatalf("seq %d: got decoded %d (encoded was %d)", s, decoded, encoded)
		}
	}

	// Test bit diffusion (Avalanche effect)
	s1 := uint64(1000)
	s2 := uint64(1001) // 1-bit difference
	e1 := obfs.Obfuscate(s1)
	e2 := obfs.Obfuscate(s2)
	diffBits := bits.OnesCount64(e1 ^ e2)

	// In a good 64-bit permutation, 1-bit input difference flips roughly 32 bits (at least 16)
	if diffBits < 16 {
		t.Errorf("poor avalanche effect: 1-bit difference resulted in only %d flipped bits", diffBits)
	}
}

func TestProfiles(t *testing.T) {
	t.Run("plain", func(t *testing.T) {
		p, err := NewProfile(ProfilePlain, testSecret)
		if err != nil {
			t.Fatal(err)
		}
		if p.Name() != ProfilePlain || p.HeaderSize() != 4 {
			t.Fatalf("unexpected profile: %s, size: %d", p.Name(), p.HeaderSize())
		}
		hdr, err := p.BuildHeader(nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(hdr) != 4 {
			t.Fatalf("header length %d, want 4", len(hdr))
		}
		if err := p.ValidateHeader(hdr); err != nil {
			t.Errorf("validate failed: %v", err)
		}
		if err := p.ValidateHeader([]byte{1, 2, 3}); err == nil {
			t.Error("expected error for short header, got nil")
		}
	})

	t.Run("quic", func(t *testing.T) {
		p, err := NewProfile(ProfileQUIC, testSecret)
		if err != nil {
			t.Fatal(err)
		}
		if p.Name() != ProfileQUIC || p.HeaderSize() != 9 {
			t.Fatalf("unexpected profile: %s, size: %d", p.Name(), p.HeaderSize())
		}
		hdr, err := p.BuildHeader(nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(hdr) != 9 || hdr[0] != 0x43 {
			t.Fatalf("invalid quic header: %x", hdr)
		}
		if err := p.ValidateHeader(hdr); err != nil {
			t.Errorf("validate failed: %v", err)
		}
		// Corrupt DCID
		corrupted := make([]byte, 9)
		copy(corrupted, hdr)
		corrupted[8] ^= 0xff
		if err := p.ValidateHeader(corrupted); err == nil {
			t.Error("expected error for corrupted DCID, got nil")
		}
	})

	t.Run("dtls", func(t *testing.T) {
		p, err := NewProfile(ProfileDTLS, testSecret)
		if err != nil {
			t.Fatal(err)
		}
		if p.Name() != ProfileDTLS || p.HeaderSize() != 13 {
			t.Fatalf("unexpected profile: %s, size: %d", p.Name(), p.HeaderSize())
		}
		hdr, err := p.BuildHeader(nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(hdr) != 13 || hdr[0] != 0x17 || hdr[1] != 0xfe || hdr[2] != 0xfd {
			t.Fatalf("invalid dtls header: %x", hdr)
		}
		if err := p.ValidateHeader(hdr); err != nil {
			t.Errorf("validate failed: %v", err)
		}
	})

	t.Run("dns", func(t *testing.T) {
		p, err := NewProfile(ProfileDNS, testSecret)
		if err != nil {
			t.Fatal(err)
		}
		if p.Name() != ProfileDNS || p.HeaderSize() != 12 {
			t.Fatalf("unexpected profile: %s, size: %d", p.Name(), p.HeaderSize())
		}
		hdr, err := p.BuildHeader(nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(hdr) != 12 || hdr[2] != 0x01 || hdr[3] != 0x00 {
			t.Fatalf("invalid dns header: %x", hdr)
		}
		if err := p.ValidateHeader(hdr); err != nil {
			t.Errorf("validate failed: %v", err)
		}
	})
}

func TestFramePackUnpack(t *testing.T) {
	payload := []byte("hello-ip-packet-content")
	padLen := 12

	pt, err := packPlaintext(msgData, payload, padLen)
	if err != nil {
		t.Fatal(err)
	}
	if len(pt) != 1+2+len(payload)+padLen {
		t.Fatalf("unexpected plaintext length: %d", len(pt))
	}

	msgType, gotPayload, err := unpackPlaintext(pt)
	if err != nil {
		t.Fatal(err)
	}
	if msgType != msgData {
		t.Errorf("msgType = %d, want %d", msgType, msgData)
	}
	if !bytes.Equal(gotPayload, payload) {
		t.Errorf("got payload %q, want %q", gotPayload, payload)
	}

	// Test keepalive frame
	ptKeep, err := packPlaintext(msgKeepalive, nil, 20)
	if err != nil {
		t.Fatal(err)
	}
	msgTypeK, gotKPayload, err := unpackPlaintext(ptKeep)
	if err != nil {
		t.Fatal(err)
	}
	if msgTypeK != msgKeepalive || len(gotKPayload) != 0 {
		t.Errorf("keepalive mismatch: type=%d, len=%d", msgTypeK, len(gotKPayload))
	}
}

func TestUDPAEAD_Pair_Plain(t *testing.T) {
	testPairExchange(t, ProfilePlain)
}

func TestUDPAEAD_Pair_QUIC(t *testing.T) {
	testPairExchange(t, ProfileQUIC)
}

func testPairExchange(t *testing.T, profile string) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// 1. Iran starts listening on localhost:0
	iranCfg := Config{
		TunnelName:        "zb-iran",
		Role:              config.RoleIran,
		Profile:           profile,
		ListenAddr:        "127.0.0.1",
		Port:              0, // ephemeral port
		Secret:            testSecret,
		MTU:               1420,
		DeadAfter:         5 * time.Second,
		KeepaliveInterval: 1 * time.Second,
	}

	iranCarrier, err := New(iranCfg, nil)
	if err != nil {
		t.Fatalf("New iran: %v", err)
	}
	if err := iranCarrier.Start(ctx); err != nil {
		t.Fatalf("Start iran: %v", err)
	}
	defer iranCarrier.Close()

	iranPort := iranCarrier.conn.LocalAddr().(*net.UDPAddr).Port

	// 2. Kharej connects to Iran's port
	kharejCfg := Config{
		TunnelName:        "zb-kharej",
		Role:              config.RoleKharej,
		Profile:           profile,
		ListenAddr:        "127.0.0.1",
		IranAddr:          "127.0.0.1",
		Port:              iranPort,
		Secret:            testSecret,
		MTU:               1420,
		DeadAfter:         5 * time.Second,
		KeepaliveInterval: 1 * time.Second,
	}

	kharejCarrier, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatalf("New kharej: %v", err)
	}
	if err := kharejCarrier.Start(ctx); err != nil {
		t.Fatalf("Start kharej: %v", err)
	}
	defer kharejCarrier.Close()

	// Wait briefly for handshake / reverse address discovery
	time.Sleep(100 * time.Millisecond)

	// 3. Send packet from Kharej to Iran
	msg1 := []byte("packet-from-kharej-to-iran")
	if err := kharejCarrier.Send(msg1); err != nil {
		t.Fatalf("kharej Send failed: %v", err)
	}

	recvBuf := make([]byte, 2048)
	n, err := iranCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("iran Recv failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], msg1) {
		t.Fatalf("iran received %q, want %q", recvBuf[:n], msg1)
	}

	// 4. Send packet from Iran to Kharej (now that Iran learned Kharej's address)
	msg2 := []byte("reply-from-iran-to-kharej")
	if err := iranCarrier.Send(msg2); err != nil {
		t.Fatalf("iran Send failed: %v", err)
	}

	n, err = kharejCarrier.Recv(recvBuf)
	if err != nil {
		t.Fatalf("kharej Recv failed: %v", err)
	}
	if !bytes.Equal(recvBuf[:n], msg2) {
		t.Fatalf("kharej received %q, want %q", recvBuf[:n], msg2)
	}

	// Check states
	if iranCarrier.State() != carrier.StateUp {
		t.Errorf("iran state = %v, want %v", iranCarrier.State(), carrier.StateUp)
	}
	if kharejCarrier.State() != carrier.StateUp {
		t.Errorf("kharej state = %v, want %v", kharejCarrier.State(), carrier.StateUp)
	}

	// Check counters
	iranCnt := iranCarrier.Counters()
	kharejCnt := kharejCarrier.Counters()

	if iranCnt.RxPackets != 1 || iranCnt.TxPackets != 1 {
		t.Errorf("iran counters mismatch: %+v", iranCnt)
	}
	if kharejCnt.RxPackets != 1 || kharejCnt.TxPackets != 1 {
		t.Errorf("kharej counters mismatch: %+v", kharejCnt)
	}
	if iranCnt.AuthFail != 0 || iranCnt.DecryptFail != 0 || iranCnt.ReplayDrop != 0 {
		t.Errorf("unexpected security drop counts on iran: %+v", iranCnt)
	}
}

func TestUDPAEAD_Tamper_Dropped(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	iranCfg := Config{
		TunnelName: "zb-iran",
		Role:       config.RoleIran,
		Profile:    ProfilePlain,
		ListenAddr: "127.0.0.1",
		Port:       0,
		Secret:     testSecret,
	}

	iranCarrier, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iranCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iranCarrier.Close()

	iranAddr := iranCarrier.conn.LocalAddr().(*net.UDPAddr)

	// Send an unauthenticated garbage packet from an attacker
	attackerConn, err := net.DialUDP("udp", nil, iranAddr)
	if err != nil {
		t.Fatal(err)
	}
	defer attackerConn.Close()

	garbage := make([]byte, 100)
	rand.Read(garbage)
	_, _ = attackerConn.Write(garbage)

	time.Sleep(100 * time.Millisecond)

	cnt := iranCarrier.Counters()
	if cnt.AuthFail == 0 && cnt.DecryptFail == 0 {
		t.Errorf("expected AuthFail or DecryptFail > 0, got %+v", cnt)
	}
}

func TestUDPAEAD_DeadPeerDetection(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	deadAfter := 200 * time.Millisecond
	keepalive := 10 * time.Second // high so it doesn't auto-send during the silence test

	iranCfg := Config{
		TunnelName:        "zb-iran",
		Role:              config.RoleIran,
		Profile:           ProfilePlain,
		ListenAddr:        "127.0.0.1",
		Port:              0,
		Secret:            testSecret,
		DeadAfter:         deadAfter,
		KeepaliveInterval: keepalive,
	}

	iranCarrier, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iranCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iranCarrier.Close()

	iranPort := iranCarrier.conn.LocalAddr().(*net.UDPAddr).Port

	kharejCfg := Config{
		TunnelName:        "zb-kharej",
		Role:              config.RoleKharej,
		Profile:           ProfilePlain,
		ListenAddr:        "127.0.0.1",
		IranAddr:          "127.0.0.1",
		Port:              iranPort,
		Secret:            testSecret,
		DeadAfter:         deadAfter,
		KeepaliveInterval: keepalive,
	}

	kharejCarrier, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharejCarrier.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharejCarrier.Close()

	// 1. Send packet to bring state Up
	_ = kharejCarrier.Send([]byte("ping1"))
	buf := make([]byte, 64)
	n, err := iranCarrier.Recv(buf)
	if err != nil {
		t.Fatalf("recv error: %v", err)
	}
	if string(buf[:n]) != "ping1" {
		t.Fatalf("got %q, want ping1", string(buf[:n]))
	}

	if iranCarrier.State() != carrier.StateUp {
		t.Fatalf("iran state want up, got %v", iranCarrier.State())
	}

	// 2. Pause traffic for > DeadAfter (simulate link outage)
	time.Sleep(deadAfter + 150*time.Millisecond)

	// Iran must transition to StateDown without crashing or restarting
	if iranCarrier.State() != carrier.StateDown {
		t.Fatalf("iran state after peer silence want down, got %v", iranCarrier.State())
	}

	// 3. Resume traffic from the same carrier (link restored)
	_ = kharejCarrier.Send([]byte("ping2"))
	n, err = iranCarrier.Recv(buf)
	if err != nil {
		t.Fatalf("recv2 error: %v", err)
	}
	if string(buf[:n]) != "ping2" {
		t.Fatalf("got %q, want ping2", string(buf[:n]))
	}

	// Iran must automatically recover to StateUp without restarting the engine!
	if iranCarrier.State() != carrier.StateUp {
		t.Fatalf("iran state after link restore want up, got %v", iranCarrier.State())
	}
}

func TestPortHop_Derivation(t *testing.T) {
	basePort := 40000
	portRange := 20

	// Determinism test
	p1 := DeriveHopPort(testSecret, basePort, portRange, 100)
	p2 := DeriveHopPort(testSecret, basePort, portRange, 100)
	if p1 != p2 {
		t.Fatalf("DeriveHopPort not deterministic: %d vs %d", p1, p2)
	}

	// Boundary test
	for slot := int64(0); slot < 1000; slot++ {
		p := DeriveHopPort(testSecret, basePort, portRange, slot)
		if p < basePort || p >= basePort+portRange {
			t.Fatalf("port %d out of expected range [%d, %d)", p, basePort, basePort+portRange)
		}
	}

	// Different secrets produce different sequences
	secret2 := bytes.Repeat([]byte{0x99}, config.SecretSize)
	pDiff := DeriveHopPort(secret2, basePort, portRange, 100)
	if p1 == pDiff {
		// Try a few slots to ensure distinct mapping
		different := false
		for slot := int64(1); slot < 20; slot++ {
			if DeriveHopPort(testSecret, basePort, portRange, slot) != DeriveHopPort(secret2, basePort, portRange, slot) {
				different = true
				break
			}
		}
		if !different {
			t.Errorf("different secrets produced identical ports")
		}
	}
}

func TestPortHop_LiveTraffic(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	hopInterval := 100 * time.Millisecond
	hopRange := 10

	var basePort int
	for port := 35000; port < 36000; port += hopRange + 5 {
		free := true
		var listeners []net.PacketConn
		for p := port; p < port+hopRange+2; p++ {
			ln, err := net.ListenPacket("udp", fmt.Sprintf("127.0.0.1:%d", p))
			if err != nil {
				free = false
				break
			}
			listeners = append(listeners, ln)
		}
		for _, l := range listeners {
			_ = l.Close()
		}
		if free {
			basePort = port
			break
		}
	}
	if basePort == 0 {
		t.Skip("could not find free port range for hop test")
	}

	iranCfg := Config{
		TunnelName:  "zb-iran",
		Role:        config.RoleIran,
		Profile:     ProfilePlain,
		ListenAddr:  "127.0.0.1",
		Port:        basePort,
		Secret:      testSecret,
		HopInterval: hopInterval,
		HopRange:    hopRange,
	}

	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	kharejCfg := Config{
		TunnelName:  "zb-kharej",
		Role:        config.RoleKharej,
		Profile:     ProfilePlain,
		ListenAddr:  "127.0.0.1",
		IranAddr:    "127.0.0.1",
		Port:        basePort,
		Secret:      testSecret,
		HopInterval: hopInterval,
		HopRange:    hopRange,
	}

	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Send traffic before hop
	pkt1 := []byte("hello-before-hop")
	if err := kharej.Send(pkt1); err != nil {
		t.Fatalf("send before hop failed: %v", err)
	}
	buf := make([]byte, 1024)
	n, err := iran.Recv(buf)
	if err != nil || string(buf[:n]) != string(pkt1) {
		t.Fatalf("recv before hop failed: n=%d, err=%v, data=%q", n, err, string(buf[:n]))
	}

	// Wait for slot to transition and hop to happen
	var hopped bool
	for i := 0; i < 30; i++ {
		time.Sleep(30 * time.Millisecond)
		if kharej.Counters().HopSwitch >= 1 {
			hopped = true
			break
		}
	}
	if !hopped {
		t.Fatalf("kharej did not perform port hop in time: %d", kharej.Counters().HopSwitch)
	}

	// Send traffic during/after hop
	pkt2 := []byte("hello-after-hop")
	if err := kharej.Send(pkt2); err != nil {
		t.Fatalf("send after hop failed: %v", err)
	}
	n, err = iran.Recv(buf)
	if err != nil || string(buf[:n]) != string(pkt2) {
		t.Fatalf("recv after hop failed: n=%d, err=%v, data=%q", n, err, string(buf[:n]))
	}

	// Verify both sides switched
	if kharej.Counters().HopSwitch == 0 || iran.Counters().HopSwitch == 0 {
		t.Errorf("expected HopSwitch > 0 on both sides, got kharej=%d, iran=%d",
			kharej.Counters().HopSwitch, iran.Counters().HopSwitch)
	}
}

func TestPortHop_ClockSkewGuard(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	ln, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	basePort := ln.LocalAddr().(*net.UDPAddr).Port
	_ = ln.Close()

	var currentSkew time.Duration = 3 * time.Second // Exceeds 2s guard!

	kharejCfg := Config{
		TunnelName:   "zb-kharej",
		Role:         config.RoleKharej,
		Profile:      ProfilePlain,
		ListenAddr:   "127.0.0.1",
		IranAddr:     "127.0.0.1",
		Port:         basePort,
		Secret:       testSecret,
		HopInterval:  50 * time.Millisecond,
		HopRange:     10,
		MaxClockSkew: 2 * time.Second,
		ClockSkewFn: func() (time.Duration, error) {
			return currentSkew, nil
		},
	}

	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Wait 150ms with excessive clock skew: hop should be guarded / suspended!
	time.Sleep(150 * time.Millisecond)
	if kharej.Counters().HopSwitch != 0 {
		t.Fatalf("expected HopSwitch == 0 due to excessive clock skew (3s > 2s), got %d", kharej.Counters().HopSwitch)
	}

	// Now fix clock skew to 500ms (within 2s limit)
	currentSkew = 500 * time.Millisecond

	// Wait for hop to resume
	var resumed bool
	for i := 0; i < 20; i++ {
		time.Sleep(30 * time.Millisecond)
		if kharej.Counters().HopSwitch >= 1 {
			resumed = true
			break
		}
	}
	if !resumed {
		t.Fatalf("expected port hopping to resume once clock skew normalized, got %d", kharej.Counters().HopSwitch)
	}
}

func TestUDPAEAD_Pair_FEC_Gaming(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	iranCfg := Config{
		TunnelName:   "zb-iran",
		Role:         config.RoleIran,
		Profile:      ProfileGaming,
		ListenAddr:   "127.0.0.1",
		Port:         0,
		Secret:       testSecret,
		FECEnabled:   true,
		FECData:      5,
		FECParity:    2,
		FECTimeoutMS: 10,
		EntropyMode:  EntropyModeGaming,
	}
	iran, err := New(iranCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := iran.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer iran.Close()

	iranPort := iran.getConn().LocalAddr().(*net.UDPAddr).Port

	kharejCfg := Config{
		TunnelName:   "zb-kharej",
		Role:         config.RoleKharej,
		Profile:      ProfileGaming,
		ListenAddr:   "127.0.0.1",
		Port:         iranPort,
		IranAddr:     "127.0.0.1",
		Secret:       testSecret,
		FECEnabled:   true,
		FECData:      5,
		FECParity:    2,
		FECTimeoutMS: 10,
		EntropyMode:  EntropyModeGaming,
	}
	kharej, err := New(kharejCfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := kharej.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer kharej.Close()

	// Wait for peer discovery
	time.Sleep(50 * time.Millisecond)

	// Send 5 gaming packets from Kharej to Iran
	for i := 1; i <= 5; i++ {
		pkt := []byte(fmt.Sprintf("gaming-udp-packet-%d", i))
		if err := kharej.Send(pkt); err != nil {
			t.Fatalf("Send packet %d: %v", i, err)
		}
	}

	// Verify Iran receives all 5 packets
	buf := make([]byte, 1500)
	for i := 1; i <= 5; i++ {
		n, err := iran.Recv(buf)
		if err != nil {
			t.Fatalf("Recv %d: %v", i, err)
		}
		expected := fmt.Sprintf("gaming-udp-packet-%d", i)
		if string(buf[:n]) != expected {
			t.Fatalf("expected %q, got %q", expected, string(buf[:n]))
		}
	}
}

package udpaead

import (
	"bytes"
	"context"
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

package carrier

import (
	"context"
	"testing"
)

func TestCountersAdd(t *testing.T) {
	c1 := Counters{
		RxPackets:      10,
		TxPackets:      20,
		RxBytes:        1000,
		TxBytes:        2000,
		AuthFail:       1,
		ReplayDrop:     2,
		DecryptFail:    3,
		ShortPacket:    4,
		QueueDrop:      5,
		StreamDead:     6,
		StreamRotated:  7,
		DialFail:       8,
		HandshakeFail:  9,
		DecoyServed:    10,
		PeerAddrChange: 11,
		HopSwitch:      12,
	}

	c2 := Counters{
		RxPackets:      5,
		TxPackets:      10,
		RxBytes:        500,
		TxBytes:        1000,
		AuthFail:       2,
		ReplayDrop:     3,
		DecryptFail:    4,
		ShortPacket:    5,
		QueueDrop:      6,
		StreamDead:     7,
		StreamRotated:  8,
		DialFail:       9,
		HandshakeFail:  10,
		DecoyServed:    11,
		PeerAddrChange: 12,
		HopSwitch:      13,
	}

	sum := c1.Add(c2)

	if sum.RxPackets != 15 || sum.TxPackets != 30 {
		t.Errorf("unexpected rx/tx packets: %+v", sum)
	}
	if sum.RxBytes != 1500 || sum.TxBytes != 3000 {
		t.Errorf("unexpected rx/tx bytes: %+v", sum)
	}
	if sum.AuthFail != 3 || sum.ReplayDrop != 5 || sum.DecryptFail != 7 {
		t.Errorf("unexpected security drop counts: %+v", sum)
	}
	if sum.QueueDrop != 11 || sum.HopSwitch != 25 {
		t.Errorf("unexpected drop/hop counts: %+v", sum)
	}
}

func TestAtomicCounters(t *testing.T) {
	var a AtomicCounters

	a.AddRx(5, 500)
	a.AddTx(10, 1000)
	a.IncAuthFail()
	a.IncReplayDrop()
	a.IncDecryptFail()
	a.IncShortPacket()
	a.IncQueueDrop()
	a.IncStreamDead()
	a.IncStreamRotated()
	a.IncDialFail()
	a.IncHandshakeFail()
	a.IncDecoyServed()
	a.IncPeerAddrChange()
	a.IncHopSwitch()

	snap := a.Snapshot()

	if snap.RxPackets != 5 || snap.RxBytes != 500 {
		t.Errorf("rx: got (%d, %d), want (5, 500)", snap.RxPackets, snap.RxBytes)
	}
	if snap.TxPackets != 10 || snap.TxBytes != 1000 {
		t.Errorf("tx: got (%d, %d), want (10, 1000)", snap.TxPackets, snap.TxBytes)
	}
	if snap.AuthFail != 1 || snap.ReplayDrop != 1 || snap.DecryptFail != 1 {
		t.Errorf("security counters mismatch: %+v", snap)
	}
	if snap.ShortPacket != 1 || snap.QueueDrop != 1 || snap.StreamDead != 1 {
		t.Errorf("operational counters mismatch: %+v", snap)
	}
	if snap.StreamRotated != 1 || snap.DialFail != 1 || snap.HandshakeFail != 1 {
		t.Errorf("connection counters mismatch: %+v", snap)
	}
	if snap.DecoyServed != 1 || snap.PeerAddrChange != 1 || snap.HopSwitch != 1 {
		t.Errorf("adaptation counters mismatch: %+v", snap)
	}
}

func TestLoopbackEcho(t *testing.T) {
	lb := NewLoopback(4)
	if lb.State() != StateDown {
		t.Errorf("initial state = %v, want %v", lb.State(), StateDown)
	}

	ctx := context.Background()
	if err := lb.Start(ctx); err != nil {
		t.Fatalf("Start failed: %v", err)
	}
	if lb.State() != StateUp {
		t.Errorf("state after Start = %v, want %v", lb.State(), StateUp)
	}

	packet := []byte("hello-tun-packet")
	if err := lb.Send(packet); err != nil {
		t.Fatalf("Send failed: %v", err)
	}

	buf := make([]byte, 64)
	n, err := lb.Recv(buf)
	if err != nil {
		t.Fatalf("Recv failed: %v", err)
	}
	if string(buf[:n]) != string(packet) {
		t.Errorf("got %q, want %q", string(buf[:n]), string(packet))
	}

	cnt := lb.Counters()
	if cnt.TxPackets != 1 || cnt.TxBytes != uint64(len(packet)) {
		t.Errorf("tx counter mismatch: %+v", cnt)
	}
	if cnt.RxPackets != 1 || cnt.RxBytes != uint64(len(packet)) {
		t.Errorf("rx counter mismatch: %+v", cnt)
	}

	if err := lb.Close(); err != nil {
		t.Errorf("Close failed: %v", err)
	}
	if lb.State() != StateDown {
		t.Errorf("state after Close = %v, want %v", lb.State(), StateDown)
	}

	// Send after close
	if err := lb.Send([]byte("after-close")); err != ErrClosed {
		t.Errorf("Send after close got %v, want %v", err, ErrClosed)
	}
}

func TestLoopbackPair(t *testing.T) {
	a, b := NewLoopbackPair(4)
	ctx := context.Background()

	if err := a.Start(ctx); err != nil {
		t.Fatalf("a.Start failed: %v", err)
	}
	if err := b.Start(ctx); err != nil {
		t.Fatalf("b.Start failed: %v", err)
	}

	msgAtoB := []byte("ping from a to b")
	if err := a.Send(msgAtoB); err != nil {
		t.Fatalf("a.Send failed: %v", err)
	}

	bufB := make([]byte, 64)
	nB, err := b.Recv(bufB)
	if err != nil {
		t.Fatalf("b.Recv failed: %v", err)
	}
	if string(bufB[:nB]) != string(msgAtoB) {
		t.Errorf("b received %q, want %q", string(bufB[:nB]), string(msgAtoB))
	}

	msgBtoA := []byte("pong from b to a")
	if err := b.Send(msgBtoA); err != nil {
		t.Fatalf("b.Send failed: %v", err)
	}

	bufA := make([]byte, 64)
	nA, err := a.Recv(bufA)
	if err != nil {
		t.Fatalf("a.Recv failed: %v", err)
	}
	if string(bufA[:nA]) != string(msgBtoA) {
		t.Errorf("a received %q, want %q", string(bufA[:nA]), string(msgBtoA))
	}

	_ = a.Close()
	_ = b.Close()
}

func TestLoopbackShortBuffer(t *testing.T) {
	lb := NewLoopback(2)
	_ = lb.Start(context.Background())

	packet := []byte("packet-is-too-long-for-buffer")
	_ = lb.Send(packet)

	smallBuf := make([]byte, 5)
	_, err := lb.Recv(smallBuf)
	if err != ErrBufferTooSmall {
		t.Errorf("expected ErrBufferTooSmall, got %v", err)
	}
	if lb.Counters().ShortPacket != 1 {
		t.Errorf("ShortPacket count = %d, want 1", lb.Counters().ShortPacket)
	}
	_ = lb.Close()
}

func TestLoopbackQueueFull(t *testing.T) {
	lb := NewLoopback(1)
	_ = lb.Start(context.Background())

	if err := lb.Send([]byte("1")); err != nil {
		t.Fatalf("send 1 failed: %v", err)
	}

	err := lb.Send([]byte("2"))
	if err == nil {
		t.Fatal("expected queue full error, got nil")
	}
	if lb.Counters().QueueDrop != 1 {
		t.Errorf("QueueDrop count = %d, want 1", lb.Counters().QueueDrop)
	}
	_ = lb.Close()
}

package udpaead

import (
	"bytes"
	"fmt"
	"testing"
	"time"
)

func TestFECEncoderDecoder_NoLoss(t *testing.T) {
	enc, err := NewFECEncoder(FECConfig{
		DataShards:    5,
		ParityShards:  2,
		FlushInterval: 50 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}

	dec := NewFECDecoder()

	// Send 5 packets
	for i := 1; i <= 5; i++ {
		payload := []byte(fmt.Sprintf("packet-data-%d", i))
		dataPkt, parityPkts, err := enc.Input(payload)
		if err != nil {
			t.Fatal(err)
		}

		emit, recovered, err := dec.Input(dataPkt)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(emit, payload) {
			t.Fatalf("expected immediate emit %q, got %q", payload, emit)
		}
		if len(recovered) != 0 {
			t.Fatalf("expected no recovered packets on clean stream")
		}

		// On 5th packet, parity should have been generated
		if i == 5 {
			if len(parityPkts) != 2 {
				t.Fatalf("expected 2 parity packets, got %d", len(parityPkts))
			}
			for _, p := range parityPkts {
				_, _, err := dec.Input(p)
				if err != nil {
					t.Fatal(err)
				}
			}
		}
	}

	if dec.RecoveredCount() != 0 {
		t.Fatalf("expected 0 recovered packets, got %d", dec.RecoveredCount())
	}
}

func TestFECEncoderDecoder_ReconstructLostPackets(t *testing.T) {
	enc, err := NewFECEncoder(FECConfig{
		DataShards:    6,
		ParityShards:  3,
		FlushInterval: 50 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}

	dec := NewFECDecoder()

	var allDataPkts []FECPacket
	var parityPkts []FECPacket

	// Generate 6 data packets
	for i := 0; i < 6; i++ {
		payload := []byte(fmt.Sprintf("game-packet-sequence-%d", i))
		dp, pp, err := enc.Input(payload)
		if err != nil {
			t.Fatal(err)
		}
		allDataPkts = append(allDataPkts, dp)
		if len(pp) > 0 {
			parityPkts = pp
		}
	}

	if len(parityPkts) != 3 {
		t.Fatalf("expected 3 parity packets, got %d", len(parityPkts))
	}

	// Drop packets at index 1 and 4 (simulate 33% packet loss!)
	droppedIndices := map[int]bool{1: true, 4: true}

	var receivedData [][]byte
	for idx, dp := range allDataPkts {
		if droppedIndices[idx] {
			continue // Packet dropped by network!
		}
		emit, recovered, err := dec.Input(dp)
		if err != nil {
			t.Fatal(err)
		}
		receivedData = append(receivedData, emit)
		if len(recovered) > 0 {
			t.Fatalf("premature recovery before parity packets")
		}
	}

	// Now deliver parity packets to decoder
	var allRecovered [][]byte
	for _, pp := range parityPkts {
		_, rec, err := dec.Input(pp)
		if err != nil {
			t.Fatal(err)
		}
		if len(rec) > 0 {
			allRecovered = append(allRecovered, rec...)
		}
	}

	// Verify that exactly 2 packets were reconstructed
	if len(allRecovered) != 2 {
		t.Fatalf("expected 2 recovered packets, got %d", len(allRecovered))
	}

	// Verify the recovered payloads match the lost packets (index 1 and index 4)
	expectedPkt1 := allDataPkts[1].Payload
	expectedPkt4 := allDataPkts[4].Payload

	found1 := false
	found4 := false
	for _, rec := range allRecovered {
		if bytes.Equal(rec, expectedPkt1) {
			found1 = true
		}
		if bytes.Equal(rec, expectedPkt4) {
			found4 = true
		}
	}

	if !found1 || !found4 {
		t.Fatalf("recovered packets do not match original lost packets! found1=%v, found4=%v", found1, found4)
	}

	if dec.RecoveredCount() != 2 {
		t.Fatalf("expected RecoveredCount = 2, got %d", dec.RecoveredCount())
	}
}

func TestFEC_PackUnpackFrame(t *testing.T) {
	orig := FECPacket{
		GroupID:     42,
		ShardIdx:    3,
		TotalData:   10,
		TotalParity: 3,
		IsParity:    false,
		Payload:     []byte("test-payload-bytes"),
	}

	buf, err := PackFECFrame(orig, 16)
	if err != nil {
		t.Fatal(err)
	}

	unpacked, err := UnpackFECFrame(buf)
	if err != nil {
		t.Fatal(err)
	}

	if unpacked.GroupID != orig.GroupID ||
		unpacked.ShardIdx != orig.ShardIdx ||
		unpacked.TotalData != orig.TotalData ||
		unpacked.TotalParity != orig.TotalParity ||
		unpacked.IsParity != orig.IsParity ||
		!bytes.Equal(unpacked.Payload, orig.Payload) {
		t.Fatalf("unpacked frame mismatch: %+v vs %+v", unpacked, orig)
	}
}

func TestEntropy_ShannonEntropy(t *testing.T) {
	buf := make([]byte, 1024)
	fillEntropyPadding(buf)

	entropy := CalculateShannonEntropy(buf)
	if entropy < 7.5 {
		t.Fatalf("expected high Shannon entropy (>= 7.5), got %f", entropy)
	}
}

func TestFECEncoderDecoder_PartialFlushAndVariableSizes(t *testing.T) {
	enc, err := NewFECEncoder(FECConfig{
		DataShards:    10,
		ParityShards:  3,
		FlushInterval: 5 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}
	dec := NewFECDecoder()

	// Gaming scenario: 2 variable-length packets in a 5ms window (52B voice/input + 240B state update)
	pkt0 := bytes.Repeat([]byte{0x45, 0x10, 0xaa, 0xbb}, 13)             // 52 bytes
	pkt1 := bytes.Repeat([]byte{0x45, 0x00, 0xcc, 0xdd, 0xee, 0xff}, 40) // 240 bytes

	dp0, pp0, err := enc.Input(pkt0)
	if err != nil || len(pp0) != 0 {
		t.Fatalf("dp0 err=%v, pp0=%d", err, len(pp0))
	}
	dp1, pp1, err := enc.Input(pkt1)
	if err != nil || len(pp1) != 0 {
		t.Fatalf("dp1 err=%v, pp1=%d", err, len(pp1))
	}
	_ = dp0 // Simulate network dropping the 52-byte packet!

	// Deliver only dp1 (240B)
	emit, rec, err := dec.Input(dp1)
	if err != nil || !bytes.Equal(emit, pkt1) || len(rec) != 0 {
		t.Fatalf("dp1 decode err=%v, rec=%d", err, len(rec))
	}

	// Wait for partial gaming group flush
	time.Sleep(8 * time.Millisecond)
	flushed := enc.CheckFlush()
	if len(flushed) == 0 {
		t.Fatal("expected partial group parity flush")
	}

	var recovered [][]byte
	for _, pp := range flushed {
		_, r, err := dec.Input(pp)
		if err != nil {
			t.Fatalf("parity decode failed: %v", err)
		}
		recovered = append(recovered, r...)
	}

	if len(recovered) != 1 {
		t.Fatalf("expected 1 recovered packet from partial flush, got %d", len(recovered))
	}
	if len(recovered[0]) != len(pkt0) || !bytes.Equal(recovered[0], pkt0) {
		t.Fatalf("recovered packet length/content mismatch: got %d bytes, want exact %d bytes", len(recovered[0]), len(pkt0))
	}
}

func TestFEC_AdaptiveParityScaling(t *testing.T) {
	enc, err := NewFECEncoder(FECConfig{
		DataShards:    10,
		ParityShards:  3,
		FlushInterval: 10 * time.Millisecond,
		Adaptive:      true,
	})
	if err != nil {
		t.Fatal(err)
	}
	dec := NewFECDecoder()

	// Clean link (0% loss) -> 0 parity overhead, decoder emits directly
	enc.SetObservedLoss(0.0)
	if got := enc.EffectiveParity(); got != 0 {
		t.Fatalf("clean link parity = %d, want 0", got)
	}
	payload := []byte("clean-link-packet")
	dp, pp, err := enc.Input(payload)
	if err != nil || len(pp) != 0 || dp.TotalParity != 0 {
		t.Fatalf("clean link input err=%v pp=%d totalParity=%d", err, len(pp), dp.TotalParity)
	}
	emit, rec, err := dec.Input(dp)
	if err != nil || !bytes.Equal(emit, payload) || len(rec) != 0 {
		t.Fatalf("clean link decode failed: err=%v rec=%d", err, len(rec))
	}

	// Heavy loss (20% sustained) -> parity scales up to 2x base (6)
	for i := 0; i < 10; i++ {
		enc.SetObservedLoss(0.20)
	}
	if got := enc.EffectiveParity(); got != 6 {
		t.Fatalf("heavy loss parity = %d, want 6", got)
	}
}

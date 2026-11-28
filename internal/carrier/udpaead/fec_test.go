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

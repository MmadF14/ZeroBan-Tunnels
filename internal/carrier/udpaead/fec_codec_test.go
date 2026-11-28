package udpaead

import (
	"bytes"
	"crypto/rand"
	"testing"
)

func TestReedSolomonCodec_EncodeAndReconstruct(t *testing.T) {
	testCases := []struct {
		dataShards   int
		parityShards int
		shardLen     int
		lostIndices  []int
	}{
		{dataShards: 4, parityShards: 2, shardLen: 64, lostIndices: []int{0}},
		{dataShards: 4, parityShards: 2, shardLen: 64, lostIndices: []int{1, 3}},
		{dataShards: 10, parityShards: 3, shardLen: 128, lostIndices: []int{2, 5, 8}},
		{dataShards: 10, parityShards: 5, shardLen: 256, lostIndices: []int{0, 2, 4, 6, 8}},
		{dataShards: 10, parityShards: 3, shardLen: 1400, lostIndices: []int{3, 7}},
	}

	for _, tc := range testCases {
		codec, err := NewReedSolomonCodec(tc.dataShards, tc.parityShards)
		if err != nil {
			t.Fatalf("NewReedSolomonCodec(%d, %d) failed: %v", tc.dataShards, tc.parityShards, err)
		}

		// Generate random data shards
		originalData := make([][]byte, tc.dataShards)
		for i := 0; i < tc.dataShards; i++ {
			originalData[i] = make([]byte, tc.shardLen)
			_, _ = rand.Read(originalData[i])
		}

		// Encode
		parity, err := codec.Encode(originalData)
		if err != nil {
			t.Fatalf("Encode failed: %v", err)
		}
		if len(parity) != tc.parityShards {
			t.Fatalf("expected %d parity shards, got %d", tc.parityShards, len(parity))
		}

		// Assemble all shards
		allShards := make([][]byte, tc.dataShards+tc.parityShards)
		for i := 0; i < tc.dataShards; i++ {
			allShards[i] = make([]byte, tc.shardLen)
			copy(allShards[i], originalData[i])
		}
		for i := 0; i < tc.parityShards; i++ {
			allShards[tc.dataShards+i] = parity[i]
		}

		// Simulate packet loss by erasing shards at lostIndices
		for _, lostIdx := range tc.lostIndices {
			allShards[lostIdx] = nil
		}

		// Reconstruct
		if err := codec.Reconstruct(allShards); err != nil {
			t.Fatalf("Reconstruct failed for lost %v: %v", tc.lostIndices, err)
		}

		// Verify that all reconstructed data shards match original
		for i := 0; i < tc.dataShards; i++ {
			if !bytes.Equal(allShards[i], originalData[i]) {
				t.Fatalf("shard %d mismatch after reconstruction (data=%d, parity=%d)", i, tc.dataShards, tc.parityShards)
			}
		}
	}
}

func TestReedSolomonCodec_TooManyLosses(t *testing.T) {
	codec, err := NewReedSolomonCodec(4, 2)
	if err != nil {
		t.Fatal(err)
	}

	shards := make([][]byte, 6)
	for i := 0; i < 6; i++ {
		shards[i] = make([]byte, 32)
	}
	// Drop 3 shards (more than parity=2)
	shards[0] = nil
	shards[1] = nil
	shards[2] = nil

	if err := codec.Reconstruct(shards); err != ErrTooFewShards {
		t.Fatalf("expected ErrTooFewShards, got %v", err)
	}
}

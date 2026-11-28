package udpaead

import (
	"crypto/rand"
	"encoding/binary"
	"math"
)

const (
	EntropyModeGaming     = "gaming"
	EntropyModeBalanced   = "balanced"
	EntropyModeMaxStealth = "max-stealth"
)

// fillEntropyPadding fills dst with cryptographically random bytes.
func fillEntropyPadding(dst []byte) {
	if len(dst) == 0 {
		return
	}
	_, _ = rand.Read(dst)
}

// CalculateEntropyPadding calculates the optimal padding length to optimize for low latency
// while defeating DPI machine learning packet length classifiers.
func CalculateEntropyPadding(payLen int, maxMTU int, mode string) int {
	if maxMTU <= payLen {
		return 0
	}
	avail := maxMTU - payLen
	if avail <= 0 {
		return 0
	}

	switch mode {
	case EntropyModeGaming:
		// Online gaming requires low latency: small random padding (8-24 bytes)
		// to mask exact packet sizes without adding network serialization delay.
		maxP := 24
		if avail < maxP {
			maxP = avail
		}
		if maxP <= 4 {
			return 0
		}
		return randRange(4, maxP)

	case EntropyModeMaxStealth:
		// Pad to nearest power-of-two or standard MTU tiers (128, 256, 512, 1024, 1280, 1420)
		tiers := []int{128, 256, 512, 1024, 1280, maxMTU}
		for _, tier := range tiers {
			if tier >= payLen+16 && tier <= maxMTU {
				return tier - payLen
			}
		}
		return randRange(16, min(avail, 64))

	case EntropyModeBalanced, "":
		fallthrough
	default:
		// Balanced mode: random padding between 12 and 48 bytes
		maxP := 48
		if avail < maxP {
			maxP = avail
		}
		if maxP <= 8 {
			return 0
		}
		return randRange(8, maxP)
	}
}

// CalculateShannonEntropy computes Shannon entropy (in bits per byte, 0.0 - 8.0) of data.
// A truly random packet will have entropy close to 8.0.
func CalculateShannonEntropy(data []byte) float64 {
	if len(data) == 0 {
		return 0.0
	}
	var counts [256]int
	for _, b := range data {
		counts[b]++
	}

	length := float64(len(data))
	var entropy float64
	for _, count := range counts {
		if count > 0 {
			p := float64(count) / length
			entropy -= p * math.Log2(p)
		}
	}
	return entropy
}

func randRange(minVal, maxVal int) int {
	if maxVal <= minVal {
		return minVal
	}
	var b [2]byte
	_, _ = rand.Read(b[:])
	n := int(binary.BigEndian.Uint16(b[:]))
	return minVal + (n % (maxVal - minVal + 1))
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

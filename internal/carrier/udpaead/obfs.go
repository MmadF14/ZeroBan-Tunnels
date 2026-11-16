package udpaead

import (
	"crypto/sha256"
	"encoding/binary"

	"golang.org/x/crypto/hkdf"
)

// seqObfuscator implements a 4-round Feistel permutation on 64-bit integers.
// It maps sequence numbers to pseudo-random 64-bit values bijectively so that
// packet sequence numbers appear as uniform high-entropy noise on the wire.
type seqObfuscator struct {
	k0, k1, k2, k3 uint32
}

func newSeqObfuscator(secret []byte) *seqObfuscator {
	r := hkdf.New(sha256.New, secret, nil, []byte("zeroban udp-aead seq obfs v1"))
	var keyBytes [16]byte
	_, _ = r.Read(keyBytes[:])

	return &seqObfuscator{
		k0: binary.BigEndian.Uint32(keyBytes[0:4]),
		k1: binary.BigEndian.Uint32(keyBytes[4:8]),
		k2: binary.BigEndian.Uint32(keyBytes[8:12]),
		k3: binary.BigEndian.Uint32(keyBytes[12:16]),
	}
}

// roundF is a fast 32-bit avalanche mixing function.
func roundF(k, r uint32) uint32 {
	x := r ^ k
	x ^= x >> 16
	x *= 0x85ebca6b
	x ^= x >> 13
	x *= 0xc2b2ae35
	x ^= x >> 16
	return x
}

// Obfuscate maps an 8-byte sequence number to an obfuscated 8-byte value.
func (o *seqObfuscator) Obfuscate(seq uint64) uint64 {
	l := uint32(seq >> 32)
	r := uint32(seq)

	// Round 0
	l, r = r, l^roundF(o.k0, r)
	// Round 1
	l, r = r, l^roundF(o.k1, r)
	// Round 2
	l, r = r, l^roundF(o.k2, r)
	// Round 3
	l, r = r, l^roundF(o.k3, r)

	return (uint64(l) << 32) | uint64(r)
}

// Deobfuscate recovers the original 8-byte sequence number.
func (o *seqObfuscator) Deobfuscate(obfs uint64) uint64 {
	l := uint32(obfs >> 32)
	r := uint32(obfs)

	// Round 3 reverse
	l, r = r^roundF(o.k3, l), l
	// Round 2 reverse
	l, r = r^roundF(o.k2, l), l
	// Round 1 reverse
	l, r = r^roundF(o.k1, l), l
	// Round 0 reverse
	l, r = r^roundF(o.k0, l), l

	return (uint64(l) << 32) | uint64(r)
}

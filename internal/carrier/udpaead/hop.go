package udpaead

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"time"
)

// Default port hopping settings.
const (
	DefaultHopInterval  = 30 * time.Second
	DefaultHopRange     = 100
	DefaultMaxClockSkew = 2 * time.Second
)

// DeriveHopPort deterministically calculates the target port for a given time slot.
// Formula matching SPEC.md: HMAC(secret, slot) mod port_range + base_port.
func DeriveHopPort(secret []byte, basePort int, portRange int, slot int64) int {
	if portRange <= 1 {
		return basePort
	}
	var slotBytes [8]byte
	binary.BigEndian.PutUint64(slotBytes[:], uint64(slot))

	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("zeroban udp-aead hop v1:"))
	mac.Write(slotBytes[:])
	sum := mac.Sum(nil)

	offset := binary.BigEndian.Uint32(sum[0:4]) % uint32(portRange)
	return basePort + int(offset)
}

// CurrentHopSlot returns the integer slot index for a given time and interval.
func CurrentHopSlot(t time.Time, interval time.Duration) int64 {
	if interval <= 0 {
		return 0
	}
	return t.UnixNano() / int64(interval)
}

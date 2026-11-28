package tlsrev

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier/decoy"
)

// Auth frame constants.
const (
	authFrameSize = 4 + 8 + 32 // 4B streamID + 8B timestamp + 32B HMAC-SHA256 = 44 bytes
	authTimeout   = 5 * time.Second
	maxClockSkew  = 60 * time.Second
)

var (
	ErrShortAuthFrame = errors.New("tlsrev: auth frame too short")
	ErrAuthFailed     = errors.New("tlsrev: authentication failed")
	ErrClockSkew      = errors.New("tlsrev: auth timestamp outside acceptable window")
)

// createAuthFrame generates an authentication frame for a stream.
func createAuthFrame(secret []byte, streamID uint32, now time.Time) []byte {
	buf := make([]byte, authFrameSize)
	binary.BigEndian.PutUint32(buf[0:4], streamID)
	ts := now.Unix()
	binary.BigEndian.PutUint64(buf[4:12], uint64(ts))

	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("zeroban tls-rev auth v1:"))
	mac.Write(buf[0:12])
	expected := mac.Sum(nil)
	copy(buf[12:44], expected)

	return buf
}

// verifyAuthFrame verifies the stream authentication frame.
func verifyAuthFrame(secret []byte, raw []byte, now time.Time) (uint32, error) {
	if len(raw) < authFrameSize {
		return 0, ErrShortAuthFrame
	}

	streamID := binary.BigEndian.Uint32(raw[0:4])
	ts := int64(binary.BigEndian.Uint64(raw[4:12]))

	diff := now.Unix() - ts
	if diff < 0 {
		diff = -diff
	}
	// Tolerate clock skew up to 7 days so unsynchronized server clocks never break authentication
	if diff > int64(7*24*3600) {
		return 0, fmt.Errorf("%w: skew is %ds", ErrClockSkew, diff)
	}

	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("zeroban tls-rev auth v1:"))
	mac.Write(raw[0:12])
	expected := mac.Sum(nil)

	if !hmac.Equal(raw[12:44], expected) {
		return 0, ErrAuthFailed
	}

	return streamID, nil
}

// serveDecoy handles unauthenticated or invalid connections by returning
// a realistic decoy response (embedded cloud portal or proxying to a configured site)
// so active probing reveals an ordinary web server rather than a tunnel endpoint.
func serveDecoy(conn net.Conn, initialBytes []byte, decoyAddr string) {
	decoy.ServeRaw(conn, initialBytes, decoyAddr)
}

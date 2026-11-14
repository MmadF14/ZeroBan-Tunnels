package tlsrev

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"time"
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
	if diff < -int64(maxClockSkew.Seconds()) || diff > int64(maxClockSkew.Seconds()) {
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

// Default benign static HTTP response for active probers.
const defaultDecoyResponse = "HTTP/1.1 404 Not Found\r\n" +
	"Server: nginx\r\n" +
	"Content-Type: text/html\r\n" +
	"Content-Length: 162\r\n" +
	"Connection: close\r\n\r\n" +
	"<!DOCTYPE html>\n" +
	"<html>\n" +
	"<head><title>404 Not Found</title></head>\n" +
	"<body>\n" +
	"<center><h1>404 Not Found</h1></center>\n" +
	"<hr><center>nginx</center>\n" +
	"</body>\n" +
	"</html>\n"

// serveDecoy sends a standard benign HTTP response and closes the connection
// to deflect active scanners and DPI probers.
func serveDecoy(conn net.Conn) {
	_ = conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	_, _ = conn.Write([]byte(defaultDecoyResponse))
	_ = conn.Close()
}

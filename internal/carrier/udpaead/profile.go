package udpaead

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"

	"golang.org/x/crypto/hkdf"
)

// Supported framing profile names.
const (
	ProfilePlain = "plain"
	ProfileQUIC  = "quic"
)

var (
	ErrInvalidHeader = errors.New("udpaead: invalid profile header")
)

// Profile abstracts the wire header shaping for anti-DPI.
type Profile interface {
	Name() string
	HeaderSize() int
	BuildHeader(dst []byte) ([]byte, error)
	ValidateHeader(hdr []byte) error
}

// NewProfile returns the configured framing profile.
func NewProfile(name string, secret []byte) (Profile, error) {
	switch name {
	case "", ProfilePlain:
		return &plainProfile{}, nil
	case ProfileQUIC:
		r := hkdf.New(sha256.New, secret, nil, []byte("zeroban udp-aead quic dcid v1"))
		var dcid [8]byte
		if _, err := r.Read(dcid[:]); err != nil {
			return nil, fmt.Errorf("udpaead: derive quic dcid: %w", err)
		}
		return &quicProfile{dcid: dcid}, nil
	default:
		return nil, fmt.Errorf("udpaead: unknown profile %q", name)
	}
}

// plainProfile produces completely random-looking 4-byte headers per packet.
type plainProfile struct{}

func (p *plainProfile) Name() string     { return ProfilePlain }
func (p *plainProfile) HeaderSize() int { return 4 }

func (p *plainProfile) BuildHeader(dst []byte) ([]byte, error) {
	var hdr [4]byte
	if _, err := rand.Read(hdr[:]); err != nil {
		return nil, fmt.Errorf("plain profile: rand read: %w", err)
	}
	return append(dst, hdr[:]...), nil
}

func (p *plainProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 4 {
		return ErrInvalidHeader
	}
	// All 4-byte values are syntactically valid in plain profile.
	// Cryptographic integrity is verified by the AEAD tag over AD.
	return nil
}

// quicProfile mimics a QUIC 1-RTT short header with a fixed DCID.
// Byte 0: 0x43 (Header Form 0, Fixed Bit 1, Spin 0, Reserved 0, KeyPhase 0, PN Len 4 bytes)
// Bytes 1..8: Destination Connection ID (DCID).
type quicProfile struct {
	dcid [8]byte
}

func (q *quicProfile) Name() string     { return ProfileQUIC }
func (q *quicProfile) HeaderSize() int { return 9 }

func (q *quicProfile) BuildHeader(dst []byte) ([]byte, error) {
	dst = append(dst, 0x43)
	dst = append(dst, q.dcid[:]...)
	return dst, nil
}

func (q *quicProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 9 {
		return ErrInvalidHeader
	}
	// Check QUIC short header fixed bit (bit 6 must be 1, bit 7 must be 0)
	if hdr[0]&0xc0 != 0x40 {
		return ErrInvalidHeader
	}
	// Check DCID match
	if !bytes.Equal(hdr[1:9], q.dcid[:]) {
		return ErrInvalidHeader
	}
	return nil
}

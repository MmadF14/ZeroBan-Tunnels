package udpaead

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/hkdf"
)

// Supported framing profile names.
const (
	ProfilePlain         = "plain"
	ProfileQUIC          = "quic"
	ProfileDTLS          = "dtls"
	ProfileDNS           = "dns"
	ProfilePacketEntropy = "packet-entropy"
	ProfileGaming        = "gaming"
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
// It also tolerates direction prefixes/labels ("reverse", "direct", "forward")
// passed from the panel UI so directional profiles never break carrier startup.
func NewProfile(name string, secret []byte) (Profile, error) {
	lower := strings.ToLower(strings.TrimSpace(name))
	switch {
	case lower == "", lower == ProfilePlain, lower == "reverse", lower == "direct", lower == "forward":
		return &plainProfile{}, nil
	case lower == ProfileQUIC || strings.Contains(lower, ProfileQUIC):
		r := hkdf.New(sha256.New, secret, nil, []byte("zeroban udp-aead quic dcid v1"))
		var dcid [8]byte
		if _, err := r.Read(dcid[:]); err != nil {
			return nil, fmt.Errorf("udpaead: derive quic dcid: %w", err)
		}
		return &quicProfile{dcid: dcid}, nil
	case lower == ProfileDTLS || strings.Contains(lower, ProfileDTLS):
		return &dtlsProfile{}, nil
	case lower == ProfileDNS || strings.Contains(lower, ProfileDNS):
		return &dnsProfile{}, nil
	case lower == ProfilePacketEntropy || strings.Contains(lower, ProfilePacketEntropy):
		return &packetEntropyProfile{}, nil
	case lower == ProfileGaming || strings.Contains(lower, ProfileGaming):
		return &gamingProfile{}, nil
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

// dtlsProfile mimics DTLS 1.2 record layer headers (RFC 6347).
// Byte 0: 0x17 (Application Data)
// Bytes 1..2: 0xfe 0xfd (DTLS 1.2)
// Bytes 3..4: 0x00 0x01 (Epoch 1)
// Bytes 5..10: Sequence number (6 bytes)
// Bytes 11..12: Length (2 bytes)
type dtlsProfile struct{}

func (d *dtlsProfile) Name() string     { return ProfileDTLS }
func (d *dtlsProfile) HeaderSize() int { return 13 }

func (d *dtlsProfile) BuildHeader(dst []byte) ([]byte, error) {
	var seqAndLen [8]byte
	if _, err := rand.Read(seqAndLen[:]); err != nil {
		return nil, fmt.Errorf("dtls profile rand: %w", err)
	}

	dst = append(dst, 0x17, 0xfe, 0xfd, 0x00, 0x01)
	dst = append(dst, seqAndLen[:]...)
	return dst, nil
}

func (d *dtlsProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 13 {
		return ErrInvalidHeader
	}
	if hdr[0] != 0x17 || hdr[1] != 0xfe || hdr[2] != 0xfd {
		return ErrInvalidHeader
	}
	return nil
}

// dnsProfile mimics a standard DNS query packet header (RFC 1035).
// Bytes 0..1: Transaction ID (random)
// Bytes 2..3: Flags (0x0100: standard query, recursion desired)
// Bytes 4..5: Questions count (1)
// Bytes 6..11: Answer, authority, additional RRs (0)
type dnsProfile struct{}

func (p *dnsProfile) Name() string     { return ProfileDNS }
func (p *dnsProfile) HeaderSize() int { return 12 }

func (p *dnsProfile) BuildHeader(dst []byte) ([]byte, error) {
	var txID [2]byte
	if _, err := rand.Read(txID[:]); err != nil {
		return nil, fmt.Errorf("dns profile rand: %w", err)
	}

	dst = append(dst, txID[0], txID[1], 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00)
	return dst, nil
}

func (p *dnsProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 12 {
		return ErrInvalidHeader
	}
	// Check standard query flags and questions count
	if hdr[2] != 0x01 || hdr[3] != 0x00 || hdr[4] != 0x00 || hdr[5] != 0x01 {
		return ErrInvalidHeader
	}
	return nil
}

// packetEntropyProfile injects high-entropy pseudorandom 8-byte headers to defeat ML-based traffic classification.
type packetEntropyProfile struct{}

func (p *packetEntropyProfile) Name() string     { return ProfilePacketEntropy }
func (p *packetEntropyProfile) HeaderSize() int { return 8 }

func (p *packetEntropyProfile) BuildHeader(dst []byte) ([]byte, error) {
	var hdr [8]byte
	if _, err := rand.Read(hdr[:]); err != nil {
		return nil, fmt.Errorf("packet-entropy profile rand: %w", err)
	}
	return append(dst, hdr[:]...), nil
}

func (p *packetEntropyProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 8 {
		return ErrInvalidHeader
	}
	return nil
}

// gamingProfile uses an ultra-compact 4-byte high-entropy header optimized for zero latency and low overhead.
type gamingProfile struct{}

func (g *gamingProfile) Name() string     { return ProfileGaming }
func (g *gamingProfile) HeaderSize() int { return 4 }

func (g *gamingProfile) BuildHeader(dst []byte) ([]byte, error) {
	var hdr [4]byte
	if _, err := rand.Read(hdr[:]); err != nil {
		return nil, fmt.Errorf("gaming profile rand: %w", err)
	}
	return append(dst, hdr[:]...), nil
}

func (g *gamingProfile) ValidateHeader(hdr []byte) error {
	if len(hdr) != 4 {
		return ErrInvalidHeader
	}
	return nil
}

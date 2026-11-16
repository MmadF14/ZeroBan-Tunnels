package pairing

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

var testSecret = bytes.Repeat([]byte{0x33}, config.SecretSize)

func TestPairingRoundTrip(t *testing.T) {
	orig := &Link{
		Version:  1,
		Name:     "t1",
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   testSecret,
		Profile:  "quic",
		Subnet:   "10.88.1.0/30",
		MTU:      1400,
	}

	encoded, err := orig.Encode()
	if err != nil {
		t.Fatalf("Encode failed: %v", err)
	}

	if !strings.HasPrefix(encoded, "zb://") {
		t.Fatalf("expected zb:// prefix, got %s", encoded)
	}

	decoded, err := Decode(encoded)
	if err != nil {
		t.Fatalf("Decode failed: %v", err)
	}

	if decoded.Name != orig.Name || decoded.Method != orig.Method ||
		decoded.IranAddr != orig.IranAddr || decoded.Port != orig.Port ||
		!bytes.Equal(decoded.Secret, orig.Secret) || decoded.Profile != orig.Profile ||
		decoded.Subnet != orig.Subnet || decoded.MTU != orig.MTU {
		t.Errorf("decoded does not match orig: %+v vs %+v", decoded, orig)
	}

	// Test uppercase scheme ZB://
	upperEncoded := "ZB://" + encoded[5:]
	decodedUpper, err := Decode(upperEncoded)
	if err != nil {
		t.Fatalf("Decode uppercase scheme failed: %v", err)
	}
	if decodedUpper.Name != orig.Name {
		t.Errorf("decodedUpper name mismatch: %s", decodedUpper.Name)
	}
}

func TestPairingFromTunnel(t *testing.T) {
	tun := &config.Tunnel{
		Name:     "tls-tunnel",
		Role:     config.RoleIran,
		Method:   config.MethodTLSRev,
		IranAddr: "203.0.113.5",
		Port:     8443,
		Secret:   testSecret,
		SNI:      "example.com",
		Subnet:   "10.88.2.0/30",
		MTU:      1420,
	}

	link, err := FromTunnel(tun)
	if err != nil {
		t.Fatalf("FromTunnel failed: %v", err)
	}

	uri, err := link.Encode()
	if err != nil {
		t.Fatalf("Encode failed: %v", err)
	}

	kharejTun := link.ToTunnel(config.RoleKharej)
	if kharejTun.Role != config.RoleKharej {
		t.Errorf("expected role kharej, got %v", kharejTun.Role)
	}
	if kharejTun.SNI != "example.com" {
		t.Errorf("expected SNI example.com, got %s", kharejTun.SNI)
	}

	t.Logf("encoded URI: %s", uri)
}

func TestDecodeMalformed(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		wantErr error
	}{
		{"missing scheme", "https://something", ErrInvalidScheme},
		{"empty payload", "zb://", ErrEmptyPayload},
		{"invalid base64", "zb://!!!not-base64!!!", ErrMalformedLink},
		{"invalid json", "zb://bm90LWpzb24", ErrMalformedLink}, // "not-json"
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Decode(tt.input)
			if err == nil {
				t.Fatal("expected error, got nil")
			}
			if tt.wantErr != nil && !errors.Is(err, tt.wantErr) {
				t.Errorf("got error %v, want %v", err, tt.wantErr)
			}
		})
	}
}

func TestValidationErrors(t *testing.T) {
	base := Link{
		Version:  1,
		Name:     "t1",
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   testSecret,
		Subnet:   "10.88.1.0/30",
		MTU:      1400,
	}

	tests := []struct {
		name   string
		mutate func(l *Link)
	}{
		{"wrong version", func(l *Link) { l.Version = 2 }},
		{"invalid name", func(l *Link) { l.Name = "INVALID_NAME!" }},
		{"unknown method", func(l *Link) { l.Method = "bogus" }},
		{"empty iran addr", func(l *Link) { l.IranAddr = "" }},
		{"port 0", func(l *Link) { l.Port = 0 }},
		{"port 70000", func(l *Link) { l.Port = 70000 }},
		{"short secret", func(l *Link) { l.Secret = testSecret[:16] }},
		{"invalid subnet", func(l *Link) { l.Subnet = "10.0.0.0/24" }},
		{"low mtu", func(l *Link) { l.MTU = 100 }},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cp := base
			tt.mutate(&cp)
			_, err := cp.Encode()
			if err == nil {
				t.Errorf("expected validation error for %s, got nil", tt.name)
			}
		})
	}
}

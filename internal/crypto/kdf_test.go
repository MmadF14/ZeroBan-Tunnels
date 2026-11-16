package crypto

import (
	"bytes"
	"encoding/hex"
	"errors"
	"testing"
)

func TestDeriveKey(t *testing.T) {
	sessA := bytes.Repeat([]byte{0xa1}, SessionSize)
	sessB := bytes.Repeat([]byte{0xb2}, SessionSize)
	base, err := DeriveKey(testSecret, sessA, IranToKharej)
	if err != nil {
		t.Fatal(err)
	}
	if len(base) != KeySize {
		t.Fatalf("key length %d", len(base))
	}
	tests := []struct {
		name    string
		secret  []byte
		session []byte
		dir     Direction
		same    bool  // expect the same key as base
		wantErr error // expect this error instead of a key
	}{
		{"deterministic", testSecret, sessA, IranToKharej, true, nil},
		{"other direction", testSecret, sessA, KharejToIran, false, nil},
		{"other session", testSecret, sessB, IranToKharej, false, nil},
		{"other secret", bytes.Repeat([]byte{1}, SecretSize), sessA, IranToKharej, false, nil},
		{"short secret", testSecret[:31], sessA, IranToKharej, false, ErrBadInput},
		{"short session", testSecret, sessA[:8], IranToKharej, false, ErrBadInput},
		{"bad direction", testSecret, sessA, Direction(0), false, ErrBadInput},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			k, err := DeriveKey(tt.secret, tt.session, tt.dir)
			if tt.wantErr != nil {
				if !errors.Is(err, tt.wantErr) {
					t.Fatalf("got %v, want %v", err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if bytes.Equal(k, base) != tt.same {
				t.Fatalf("key %x, base %x, want same=%v", k, base, tt.same)
			}
		})
	}
}

// TestDeriveKeyVector pins the derivation so a change to the label or
// algorithm (which breaks wire compatibility) fails loudly.
func TestDeriveKeyVector(t *testing.T) {
	secret := make([]byte, SecretSize)
	session := make([]byte, SessionSize)
	for i := range secret {
		secret[i] = byte(i)
	}
	for i := range session {
		session[i] = byte(0xf0 + i)
	}
	k, err := DeriveKey(secret, session, IranToKharej)
	if err != nil {
		t.Fatal(err)
	}
	got := hex.EncodeToString(k)
	if got != pinnedVector {
		t.Fatalf("derived key changed: got %s, want %s", got, pinnedVector)
	}
}

// Cross-checked against an independent HKDF-SHA256 (Python hmac/hashlib):
// PRK = HMAC(salt=session, secret); OKM = HMAC(PRK, info || 0x01).
const pinnedVector = "ec46eacc8acb65709116ddd870266116f7a9947844f55baa001722a6875d98b3"

func TestNewSession(t *testing.T) {
	a, err := NewSession()
	if err != nil {
		t.Fatal(err)
	}
	b, err := NewSession()
	if err != nil {
		t.Fatal(err)
	}
	if len(a) != SessionSize || bytes.Equal(a, b) {
		t.Fatalf("sessions %x %x", a, b)
	}
}

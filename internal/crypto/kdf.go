package crypto

import (
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"

	"golang.org/x/crypto/hkdf"
)

// Sizes in bytes.
const (
	SecretSize  = 32
	SessionSize = 16
	KeySize     = 32
)

// ErrBadInput is returned for secrets, sessions or keys of the wrong size.
var ErrBadInput = errors.New("crypto: bad input")

// Direction is the way a key's packets travel.
type Direction uint8

const (
	IranToKharej Direction = iota + 1
	KharejToIran
)

func (d Direction) String() string {
	switch d {
	case IranToKharej:
		return "iran->kharej"
	case KharejToIran:
		return "kharej->iran"
	}
	return fmt.Sprintf("direction(%d)", d)
}

// kdfLabel versions the derivation; change it only together with the wire format.
const kdfLabel = "zeroban v1 packet key "

// NewSession returns a fresh random session ID. Call it once per sender start.
func NewSession() ([]byte, error) {
	s := make([]byte, SessionSize)
	if _, err := rand.Read(s); err != nil {
		return nil, fmt.Errorf("crypto: session id: %w", err)
	}
	return s, nil
}

// DeriveKey returns the KeySize-byte key for packets sent in direction dir
// during the sender's session.
func DeriveKey(secret, session []byte, dir Direction) ([]byte, error) {
	if len(secret) != SecretSize {
		return nil, fmt.Errorf("%w: secret is %d bytes, want %d", ErrBadInput, len(secret), SecretSize)
	}
	if len(session) != SessionSize {
		return nil, fmt.Errorf("%w: session is %d bytes, want %d", ErrBadInput, len(session), SessionSize)
	}
	if dir != IranToKharej && dir != KharejToIran {
		return nil, fmt.Errorf("%w: %v", ErrBadInput, dir)
	}
	key := make([]byte, KeySize)
	r := hkdf.New(sha256.New, secret, session, []byte(kdfLabel+dir.String()))
	if _, err := io.ReadFull(r, key); err != nil {
		return nil, fmt.Errorf("crypto: hkdf: %w", err)
	}
	return key, nil
}

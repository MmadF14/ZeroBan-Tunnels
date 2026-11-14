package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"runtime"
	"sync/atomic"

	"golang.org/x/crypto/chacha20poly1305"
	"golang.org/x/sys/cpu"
)

// Errors returned by Opener.Open and Sealer.Seal. Carriers count them:
// ErrDecrypt -> decrypt_fail, ErrReplay and ErrTooOld -> replay_drop.
var (
	ErrDecrypt      = errors.New("crypto: authentication failed")
	ErrReplay       = errors.New("crypto: replayed packet")
	ErrTooOld       = errors.New("crypto: packet older than replay window")
	ErrSeqExhausted = errors.New("crypto: sequence numbers exhausted, rekey required")
)

// Cipher selects the AEAD algorithm.
type Cipher uint8

const (
	AES256GCM Cipher = iota + 1
	ChaCha20Poly1305
)

func (c Cipher) String() string {
	switch c {
	case AES256GCM:
		return "aes-256-gcm"
	case ChaCha20Poly1305:
		return "chacha20-poly1305"
	}
	return fmt.Sprintf("cipher(%d)", c)
}

// Overhead is the AEAD tag size; both ciphers use 16 bytes.
const Overhead = 16

// DefaultCipher picks AES-256-GCM when the CPU has AES and carry-less multiply
// instructions, otherwise ChaCha20-Poly1305.
func DefaultCipher() Cipher {
	return pickCipher(runtime.GOARCH)
}

func pickCipher(arch string) Cipher {
	var hw bool
	switch arch {
	case "amd64":
		hw = cpu.X86.HasAES && cpu.X86.HasPCLMULQDQ
	case "arm64":
		hw = cpu.ARM64.HasAES && cpu.ARM64.HasPMULL
	case "s390x":
		hw = cpu.S390X.HasAES && cpu.S390X.HasGHASH
	}
	if hw {
		return AES256GCM
	}
	return ChaCha20Poly1305
}

// NewAEAD returns the AEAD for c keyed with a KeySize-byte key.
func NewAEAD(c Cipher, key []byte) (cipher.AEAD, error) {
	if len(key) != KeySize {
		return nil, fmt.Errorf("%w: key is %d bytes, want %d", ErrBadInput, len(key), KeySize)
	}
	switch c {
	case AES256GCM:
		block, err := aes.NewCipher(key)
		if err != nil {
			return nil, fmt.Errorf("crypto: aes: %w", err)
		}
		return cipher.NewGCM(block)
	case ChaCha20Poly1305:
		return chacha20poly1305.New(key)
	}
	return nil, fmt.Errorf("%w: unknown %v", ErrBadInput, c)
}

func nonce(seq uint64) [12]byte {
	var n [12]byte
	binary.BigEndian.PutUint64(n[4:], seq)
	return n
}

// Sealer encrypts outgoing packets with increasing sequence numbers.
// It is safe for concurrent use.
type Sealer struct {
	aead cipher.AEAD
	next atomic.Uint64
}

// NewSealer returns a Sealer whose first packet has sequence 0.
func NewSealer(aead cipher.AEAD) *Sealer { return &Sealer{aead: aead} }

// NextSeq reserves and returns the next sequence number.
func (s *Sealer) NextSeq() (uint64, error) {
	for {
		seq := s.next.Load()
		if seq == math.MaxUint64 {
			return 0, ErrSeqExhausted
		}
		if s.next.CompareAndSwap(seq, seq+1) {
			return seq, nil
		}
	}
}

// SealWithSeq appends the ciphertext of plaintext using sequence seq and ad to dst.
func (s *Sealer) SealWithSeq(dst, plaintext, ad []byte, seq uint64) []byte {
	n := nonce(seq)
	return s.aead.Seal(dst, n[:], plaintext, ad)
}

// Seal appends the ciphertext of plaintext to dst and returns it with the
// packet's sequence number, which the carrier must send alongside.
func (s *Sealer) Seal(dst, plaintext, ad []byte) (uint64, []byte, error) {
	seq, err := s.NextSeq()
	if err != nil {
		return 0, dst, err
	}
	return seq, s.SealWithSeq(dst, plaintext, ad, seq), nil
}

// Opener authenticates and decrypts incoming packets, rejecting replays.
// It is safe for concurrent use.
type Opener struct {
	aead   cipher.AEAD
	window ReplayWindow
}

// NewOpener returns an Opener with an empty replay window.
func NewOpener(aead cipher.AEAD) *Opener { return &Opener{aead: aead} }

// Open appends the plaintext of ciphertext (sent with sequence seq) to dst.
func (o *Opener) Open(dst []byte, seq uint64, ciphertext, ad []byte) ([]byte, error) {
	if err := o.window.Check(seq); err != nil {
		return dst, err
	}
	n := nonce(seq)
	out, err := o.aead.Open(dst, n[:], ciphertext, ad)
	if err != nil {
		return dst, ErrDecrypt
	}
	// Re-checked under the lock: a concurrent duplicate may have won the race.
	if err := o.window.Accept(seq); err != nil {
		return dst, err
	}
	return out, nil
}

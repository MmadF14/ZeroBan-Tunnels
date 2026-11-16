package crypto

import (
	"bytes"
	"errors"
	"math"
	"sync"
	"testing"
)

var testSecret = bytes.Repeat([]byte{0x5a}, SecretSize)

// pair returns a sealer for iran->kharej and the matching kharej-side opener.
func pair(t *testing.T, c Cipher, secret []byte) (*Sealer, *Opener) {
	t.Helper()
	session, err := NewSession()
	if err != nil {
		t.Fatal(err)
	}
	return newSealer(t, c, secret, session, IranToKharej), newOpener(t, c, secret, session, IranToKharej)
}

func newSealer(t *testing.T, c Cipher, secret, session []byte, d Direction) *Sealer {
	t.Helper()
	key, err := DeriveKey(secret, session, d)
	if err != nil {
		t.Fatal(err)
	}
	a, err := NewAEAD(c, key)
	if err != nil {
		t.Fatal(err)
	}
	return NewSealer(a)
}

func newOpener(t *testing.T, c Cipher, secret, session []byte, d Direction) *Opener {
	t.Helper()
	key, err := DeriveKey(secret, session, d)
	if err != nil {
		t.Fatal(err)
	}
	a, err := NewAEAD(c, key)
	if err != nil {
		t.Fatal(err)
	}
	return NewOpener(a)
}

type packet struct {
	seq uint64
	ct  []byte
}

func seal(t *testing.T, s *Sealer, msg string) packet {
	t.Helper()
	seq, ct, err := s.Seal(nil, []byte(msg), nil)
	if err != nil {
		t.Fatal(err)
	}
	return packet{seq, ct}
}

var ciphers = []Cipher{AES256GCM, ChaCha20Poly1305}

func TestSealOpen(t *testing.T) {
	for _, c := range ciphers {
		t.Run(c.String(), func(t *testing.T) {
			s, o := pair(t, c, testSecret)
			for i, msg := range []string{"", "a", string(bytes.Repeat([]byte("x"), 1500))} {
				p := seal(t, s, msg)
				if p.seq != uint64(i) {
					t.Errorf("seq = %d, want %d", p.seq, i)
				}
				if len(p.ct) != len(msg)+Overhead {
					t.Errorf("ciphertext len = %d, want %d", len(p.ct), len(msg)+Overhead)
				}
				got, err := o.Open(nil, p.seq, p.ct, nil)
				if err != nil || string(got) != msg {
					t.Fatalf("Open = %q, %v", got, err)
				}
			}
		})
	}
}

func TestOpenRejects(t *testing.T) {
	for _, c := range ciphers {
		t.Run(c.String(), func(t *testing.T) {
			tests := []struct {
				name string
				run  func(t *testing.T) error
				want error
			}{
				{"replay", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					p := seal(t, s, "hi")
					if _, err := o.Open(nil, p.seq, p.ct, nil); err != nil {
						t.Fatal(err)
					}
					_, err := o.Open(nil, p.seq, p.ct, nil)
					return err
				}, ErrReplay},
				{"reorder within window is accepted", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					var ps []packet
					for i := 0; i < 100; i++ {
						ps = append(ps, seal(t, s, "m"))
					}
					for _, i := range []int{99, 0, 50, 98, 1, 49} {
						if _, err := o.Open(nil, ps[i].seq, ps[i].ct, nil); err != nil {
							return err
						}
					}
					return nil
				}, nil},
				{"old packet outside window", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					old := seal(t, s, "old")
					var last packet
					for i := 0; i < WindowSize; i++ {
						last = seal(t, s, "new")
					}
					if _, err := o.Open(nil, last.seq, last.ct, nil); err != nil {
						t.Fatal(err)
					}
					_, err := o.Open(nil, old.seq, old.ct, nil)
					return err
				}, ErrTooOld},
				{"wrong secret", func(t *testing.T) error {
					session, _ := NewSession()
					s := newSealer(t, c, testSecret, session, IranToKharej)
					o := newOpener(t, c, bytes.Repeat([]byte{1}, SecretSize), session, IranToKharej)
					p := seal(t, s, "x")
					_, err := o.Open(nil, p.seq, p.ct, nil)
					return err
				}, ErrDecrypt},
				{"wrong session", func(t *testing.T) error {
					s1, _ := NewSession()
					s2, _ := NewSession()
					s := newSealer(t, c, testSecret, s1, IranToKharej)
					o := newOpener(t, c, testSecret, s2, IranToKharej)
					p := seal(t, s, "x")
					_, err := o.Open(nil, p.seq, p.ct, nil)
					return err
				}, ErrDecrypt},
				{"wrong direction", func(t *testing.T) error {
					session, _ := NewSession()
					s := newSealer(t, c, testSecret, session, IranToKharej)
					o := newOpener(t, c, testSecret, session, KharejToIran)
					p := seal(t, s, "x")
					_, err := o.Open(nil, p.seq, p.ct, nil)
					return err
				}, ErrDecrypt},
				{"wrong sequence", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					p := seal(t, s, "x")
					_, err := o.Open(nil, p.seq+1, p.ct, nil)
					return err
				}, ErrDecrypt},
				{"tampered ciphertext", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					p := seal(t, s, "hello")
					p.ct[0] ^= 1
					_, err := o.Open(nil, p.seq, p.ct, nil)
					return err
				}, ErrDecrypt},
				{"wrong additional data", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					seq, ct, err := s.Seal(nil, []byte("x"), []byte("hdr-a"))
					if err != nil {
						t.Fatal(err)
					}
					_, err = o.Open(nil, seq, ct, []byte("hdr-b"))
					return err
				}, ErrDecrypt},
				{"truncated", func(t *testing.T) error {
					s, o := pair(t, c, testSecret)
					p := seal(t, s, "hello")
					_, err := o.Open(nil, p.seq, p.ct[:Overhead-1], nil)
					return err
				}, ErrDecrypt},
			}
			for _, tt := range tests {
				t.Run(tt.name, func(t *testing.T) {
					if err := tt.run(t); !errors.Is(err, tt.want) {
						t.Fatalf("got %v, want %v", err, tt.want)
					}
				})
			}
		})
	}
}

// A forged packet must not mark its sequence as seen; the genuine packet
// with that sequence must still be accepted afterwards.
func TestForgeryDoesNotPoisonWindow(t *testing.T) {
	s, o := pair(t, ChaCha20Poly1305, testSecret)
	p := seal(t, s, "real")
	forged := append([]byte(nil), p.ct...)
	forged[len(forged)-1] ^= 0xff
	if _, err := o.Open(nil, p.seq, forged, nil); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("forged: %v", err)
	}
	if got, err := o.Open(nil, p.seq, p.ct, nil); err != nil || string(got) != "real" {
		t.Fatalf("genuine after forgery = %q, %v", got, err)
	}
}

func TestSealerConcurrentUniqueSeq(t *testing.T) {
	s, _ := pair(t, AES256GCM, testSecret)
	var mu sync.Mutex
	seen := map[uint64]bool{}
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 500; i++ {
				seq, _, err := s.Seal(nil, []byte("x"), nil)
				if err != nil {
					t.Error(err)
					return
				}
				mu.Lock()
				if seen[seq] {
					t.Errorf("sequence %d reused", seq)
				}
				seen[seq] = true
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(seen) != 4000 {
		t.Fatalf("got %d sequences, want 4000", len(seen))
	}
}

func TestSealerExhausted(t *testing.T) {
	s, _ := pair(t, AES256GCM, testSecret)
	s.next.Store(math.MaxUint64 - 1)
	if seq, _, err := s.Seal(nil, []byte("x"), nil); err != nil || seq != math.MaxUint64-1 {
		t.Fatalf("last seq = %d, %v", seq, err)
	}
	for i := 0; i < 2; i++ {
		if _, _, err := s.Seal(nil, []byte("x"), nil); !errors.Is(err, ErrSeqExhausted) {
			t.Fatalf("after last seq: %v, want ErrSeqExhausted", err)
		}
	}
}

func TestNewAEAD(t *testing.T) {
	tests := []struct {
		name string
		c    Cipher
		key  []byte
		ok   bool
	}{
		{"aes", AES256GCM, make([]byte, KeySize), true},
		{"chacha", ChaCha20Poly1305, make([]byte, KeySize), true},
		{"short key", AES256GCM, make([]byte, 16), false},
		{"unknown cipher", Cipher(9), make([]byte, KeySize), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a, err := NewAEAD(tt.c, tt.key)
			if tt.ok && (err != nil || a.Overhead() != Overhead || a.NonceSize() != 12) {
				t.Fatalf("NewAEAD = %v, %v", a, err)
			}
			if !tt.ok && !errors.Is(err, ErrBadInput) {
				t.Fatalf("got %v, want ErrBadInput", err)
			}
		})
	}
}

func TestPickCipher(t *testing.T) {
	tests := []struct {
		arch string
		want Cipher
	}{
		{"riscv64", ChaCha20Poly1305},
		{"mips", ChaCha20Poly1305},
	}
	for _, tt := range tests {
		t.Run(tt.arch, func(t *testing.T) {
			if got := pickCipher(tt.arch); got != tt.want {
				t.Fatalf("pickCipher(%s) = %v, want %v", tt.arch, got, tt.want)
			}
		})
	}
	if c := DefaultCipher(); c != AES256GCM && c != ChaCha20Poly1305 {
		t.Fatalf("DefaultCipher = %v", c)
	}
	t.Logf("default cipher on this machine: %v", DefaultCipher())
}

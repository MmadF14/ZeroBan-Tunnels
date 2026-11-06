// Package crypto implements per-direction key derivation, the AEAD wrapper and
// the anti-replay window used by every carrier.
//
// Keys: HKDF-SHA256 over the 32-byte tunnel secret, salted with a random
// 16-byte session ID that the sender picks each time it starts, and bound to
// one direction (iran->kharej or kharej->iran). A fresh session ID on every
// start means a restarted engine never reuses a (key, nonce) pair.
//
// Nonces: 4 zero bytes followed by the 64-bit big-endian packet sequence
// number. The sequence travels with the packet; a wrong sequence fails
// authentication.
//
// Replay: a sliding window of WindowSize sequence numbers per key. A sequence
// is marked seen only after the packet authenticates, so forged packets cannot
// poison the window.
package crypto

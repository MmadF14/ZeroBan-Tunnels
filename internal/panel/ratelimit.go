package panel

import (
	"sync"
	"time"
)

const (
	DefaultMaxLoginAttempts = 5
	DefaultLockoutDuration  = 1 * time.Minute
)

type ipRecord struct {
	failures    int
	lockedUntil time.Time
}

// LoginRateLimiter enforces rate limiting on login attempts per IP.
type LoginRateLimiter struct {
	mu          sync.Mutex
	records     map[string]*ipRecord
	maxAttempts int
	lockout     time.Duration
}

// NewLoginRateLimiter creates a new rate limiter.
func NewLoginRateLimiter(maxAttempts int, lockout time.Duration) *LoginRateLimiter {
	if maxAttempts <= 0 {
		maxAttempts = DefaultMaxLoginAttempts
	}
	if lockout <= 0 {
		lockout = DefaultLockoutDuration
	}
	return &LoginRateLimiter{
		records:     make(map[string]*ipRecord),
		maxAttempts: maxAttempts,
		lockout:     lockout,
	}
}

// Allow reports whether ip is permitted to attempt a login.
func (rl *LoginRateLimiter) Allow(ip string) (bool, time.Duration) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	rec, ok := rl.records[ip]
	if !ok {
		return true, 0
	}

	now := time.Now()
	if now.Before(rec.lockedUntil) {
		return false, rec.lockedUntil.Sub(now)
	}

	// Lockout expired, reset failures
	if rec.failures >= rl.maxAttempts {
		rec.failures = 0
	}

	return true, 0
}

// RecordFailure increments the failure count for ip, locking it out if max attempts is reached.
func (rl *LoginRateLimiter) RecordFailure(ip string) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	rec, ok := rl.records[ip]
	if !ok {
		rec = &ipRecord{}
		rl.records[ip] = rec
	}

	rec.failures++
	if rec.failures >= rl.maxAttempts {
		rec.lockedUntil = time.Now().Add(rl.lockout)
	}
}

// Reset clears failure tracking for ip upon successful authentication.
func (rl *LoginRateLimiter) Reset(ip string) {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	delete(rl.records, ip)
}

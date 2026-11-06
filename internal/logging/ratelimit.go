package logging

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

// RateLimited logs the first occurrence of an event key at once, counts
// further occurrences inside the window, and emits one summary record with
// the count when the window closes. Nothing is dropped silently.
type RateLimited struct {
	log    *slog.Logger
	window time.Duration
	now    func() time.Time

	mu      sync.Mutex
	entries map[string]*rlEntry
}

type rlEntry struct {
	start      time.Time
	level      slog.Level
	msg        string
	suppressed int
}

// NewRateLimited returns a limiter that allows one record per key per window.
func NewRateLimited(log *slog.Logger, window time.Duration) *RateLimited {
	return &RateLimited{log: log, window: window, now: time.Now, entries: map[string]*rlEntry{}}
}

// Log records an event under key. The first event of a window is logged with
// its attributes; the rest are counted and summarised later.
func (r *RateLimited) Log(level slog.Level, key, msg string, attrs ...any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := r.now()
	e, ok := r.entries[key]
	if ok && now.Sub(e.start) < r.window {
		e.suppressed++
		return
	}
	if ok {
		r.summary(key, e)
	}
	r.entries[key] = &rlEntry{start: now, level: level, msg: msg}
	r.log.Log(context.Background(), level, msg, append([]any{"event", key}, attrs...)...)
}

// Flush emits summaries for keys whose window has closed and forgets them.
// Call it periodically so a burst followed by silence is still reported.
func (r *RateLimited) Flush() {
	r.flush(false)
}

// FlushAll emits summaries for every key, window closed or not (use at shutdown).
func (r *RateLimited) FlushAll() {
	r.flush(true)
}

func (r *RateLimited) flush(all bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := r.now()
	for key, e := range r.entries {
		if !all && now.Sub(e.start) < r.window {
			continue
		}
		r.summary(key, e)
		delete(r.entries, key)
	}
}

// summary must be called with mu held.
func (r *RateLimited) summary(key string, e *rlEntry) {
	if e.suppressed == 0 {
		return
	}
	r.log.Log(context.Background(), e.level, e.msg+" (repeated)",
		"event", key, "suppressed", e.suppressed, "window", r.window.String())
}

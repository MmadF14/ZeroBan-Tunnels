package logging

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

// LogEntry represents a single structured log record formatted for real-time streaming.
type LogEntry struct {
	ID      int64          `json:"id"`
	Time    string         `json:"time"`
	Level   string         `json:"level"`
	Message string         `json:"message"`
	Attrs   map[string]any `json:"attrs,omitempty"`
}

// Broadcaster manages fan-out of log entries to active subscribers and maintains
// a bounded in-memory ring buffer of recent logs for newly connected clients.
type Broadcaster struct {
	mu          sync.RWMutex
	subscribers map[chan LogEntry]struct{}
	buffer      []LogEntry
	capacity    int
	nextID      int64
}

// NewBroadcaster creates a Broadcaster with the specified ring buffer capacity.
func NewBroadcaster(capacity int) *Broadcaster {
	if capacity <= 0 {
		capacity = 250
	}
	return &Broadcaster{
		subscribers: make(map[chan LogEntry]struct{}),
		buffer:      make([]LogEntry, 0, capacity),
		capacity:    capacity,
	}
}

// Broadcast sends a LogEntry to all active subscribers and appends it to the ring buffer.
func (b *Broadcaster) Broadcast(entry LogEntry) {
	b.mu.Lock()
	defer b.mu.Unlock()

	b.nextID++
	if entry.ID == 0 {
		entry.ID = b.nextID
	}
	if entry.Time == "" {
		entry.Time = time.Now().UTC().Format(time.RFC3339)
	}

	if len(b.buffer) >= b.capacity {
		b.buffer = b.buffer[1:]
	}
	b.buffer = append(b.buffer, entry)

	for ch := range b.subscribers {
		select {
		case ch <- entry:
		default:
			// Non-blocking drop for slow subscriber
		}
	}
}

// Subscribe registers a new subscriber and returns a channel of log entries,
// a slice of recent history entries, and an unsubscribe function.
func (b *Broadcaster) Subscribe(bufSize int) (<-chan LogEntry, []LogEntry, func()) {
	if bufSize <= 0 {
		bufSize = 100
	}
	b.mu.Lock()
	defer b.mu.Unlock()

	ch := make(chan LogEntry, bufSize)
	b.subscribers[ch] = struct{}{}

	history := make([]LogEntry, len(b.buffer))
	copy(history, b.buffer)

	var once sync.Once
	unsubscribe := func() {
		once.Do(func() {
			b.mu.Lock()
			delete(b.subscribers, ch)
			b.mu.Unlock()
			close(ch)
		})
	}

	return ch, history, unsubscribe
}

// Clear flushes all cached historical log entries from memory.
func (b *Broadcaster) Clear() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.buffer = b.buffer[:0]
}

// Wrap returns an slog.Handler that mirrors all handled records into this Broadcaster.
func (b *Broadcaster) Wrap(base slog.Handler) slog.Handler {
	return &broadcastHandler{
		base:        base,
		broadcaster: b,
		attrs:       nil,
		groups:      nil,
	}
}

type broadcastHandler struct {
	base        slog.Handler
	broadcaster *Broadcaster
	attrs       []slog.Attr
	groups      []string
}

func (h *broadcastHandler) Enabled(ctx context.Context, level slog.Level) bool {
	if h.base != nil {
		return h.base.Enabled(ctx, level)
	}
	return true
}

func (h *broadcastHandler) Handle(ctx context.Context, r slog.Record) error {
	attrsMap := make(map[string]any)
	for _, a := range h.attrs {
		attrsMap[a.Key] = a.Value.Any()
	}
	r.Attrs(func(a slog.Attr) bool {
		attrsMap[a.Key] = a.Value.Any()
		return true
	})

	tStr := r.Time.UTC().Format(time.RFC3339)
	if r.Time.IsZero() {
		tStr = time.Now().UTC().Format(time.RFC3339)
	}

	entry := LogEntry{
		Time:    tStr,
		Level:   r.Level.String(),
		Message: r.Message,
		Attrs:   attrsMap,
	}
	h.broadcaster.Broadcast(entry)

	if h.base != nil {
		return h.base.Handle(ctx, r)
	}
	return nil
}

func (h *broadcastHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	merged := make([]slog.Attr, 0, len(h.attrs)+len(attrs))
	merged = append(merged, h.attrs...)
	merged = append(merged, attrs...)
	return &broadcastHandler{
		base:        h.baseWithAttrs(attrs),
		broadcaster: h.broadcaster,
		attrs:       merged,
		groups:      h.groups,
	}
}

func (h *broadcastHandler) baseWithAttrs(attrs []slog.Attr) slog.Handler {
	if h.base != nil {
		return h.base.WithAttrs(attrs)
	}
	return nil
}

func (h *broadcastHandler) WithGroup(name string) slog.Handler {
	groups := make([]string, 0, len(h.groups)+1)
	groups = append(groups, h.groups...)
	groups = append(groups, name)
	var baseGroup slog.Handler
	if h.base != nil {
		baseGroup = h.base.WithGroup(name)
	}
	return &broadcastHandler{
		base:        baseGroup,
		broadcaster: h.broadcaster,
		attrs:       h.attrs,
		groups:      groups,
	}
}

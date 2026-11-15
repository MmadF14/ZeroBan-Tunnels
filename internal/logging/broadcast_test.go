package logging

import (
	"context"
	"log/slog"
	"testing"
	"time"
)

func TestBroadcaster_SubscribeAndHistory(t *testing.T) {
	b := NewBroadcaster(3)

	b.Broadcast(LogEntry{Message: "msg-1"})
	b.Broadcast(LogEntry{Message: "msg-2"})
	b.Broadcast(LogEntry{Message: "msg-3"})
	b.Broadcast(LogEntry{Message: "msg-4"}) // Should evict msg-1

	ch, history, unsubscribe := b.Subscribe(10)
	defer unsubscribe()

	if len(history) != 3 {
		t.Fatalf("expected 3 history items, got %d", len(history))
	}
	if history[0].Message != "msg-2" || history[1].Message != "msg-3" || history[2].Message != "msg-4" {
		t.Fatalf("unexpected history items: %+v", history)
	}

	b.Broadcast(LogEntry{Message: "live-1"})

	select {
	case item := <-ch:
		if item.Message != "live-1" {
			t.Fatalf("expected live-1, got %s", item.Message)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("timed out waiting for live broadcast")
	}

	b.Clear()
	_, afterClear, unsub2 := b.Subscribe(10)
	defer unsub2()
	if len(afterClear) != 0 {
		t.Fatalf("expected empty history after clear, got %d", len(afterClear))
	}
}

func TestBroadcaster_SlogWrapper(t *testing.T) {
	b := NewBroadcaster(10)
	handler := b.Wrap(nil)
	logger := slog.New(handler).With("tunnel", "iran-kharej")

	logger.InfoContext(context.Background(), "tunnel connected", "port", 55443)

	_, history, unsub := b.Subscribe(10)
	defer unsub()

	if len(history) != 1 {
		t.Fatalf("expected 1 log in history, got %d", len(history))
	}
	entry := history[0]
	if entry.Message != "tunnel connected" {
		t.Fatalf("unexpected message: %s", entry.Message)
	}
	if entry.Level != "INFO" {
		t.Fatalf("unexpected level: %s", entry.Level)
	}
	if entry.Attrs["tunnel"] != "iran-kharej" {
		t.Fatalf("expected tunnel=iran-kharej, got %v", entry.Attrs["tunnel"])
	}
	if entry.Attrs["port"] != int64(55443) && entry.Attrs["port"] != 55443 {
		t.Fatalf("expected port=55443, got %v", entry.Attrs["port"])
	}
}

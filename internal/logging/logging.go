// Package logging sets up structured JSON logging (log/slog) and provides a
// rate-limited logger for repeated events.
//
// Standard field names: "tunnel", "stream", "peer", "reason".
package logging

import (
	"fmt"
	"io"
	"log/slog"
	"strings"
)

// Standard attribute keys.
const (
	KeyTunnel = "tunnel"
	KeyStream = "stream"
	KeyPeer   = "peer"
	KeyReason = "reason"
)

// New returns a JSON logger writing to w (stdout under systemd goes to journald).
func New(w io.Writer, level slog.Level) *slog.Logger {
	return slog.New(slog.NewJSONHandler(w, &slog.HandlerOptions{Level: level}))
}

// ParseLevel parses "debug", "info", "warn" or "error" (case-insensitive).
func ParseLevel(s string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "debug":
		return slog.LevelDebug, nil
	case "", "info":
		return slog.LevelInfo, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	}
	return slog.LevelInfo, fmt.Errorf("unknown log level %q", s)
}

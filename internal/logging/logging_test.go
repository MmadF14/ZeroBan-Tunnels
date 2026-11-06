package logging

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestParseLevel(t *testing.T) {
	tests := []struct {
		in      string
		want    slog.Level
		wantErr bool
	}{
		{"debug", slog.LevelDebug, false},
		{"INFO", slog.LevelInfo, false},
		{"", slog.LevelInfo, false},
		{"warn", slog.LevelWarn, false},
		{"warning", slog.LevelWarn, false},
		{" error ", slog.LevelError, false},
		{"trace", slog.LevelInfo, true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got, err := ParseLevel(tt.in)
			if (err != nil) != tt.wantErr || got != tt.want {
				t.Fatalf("ParseLevel(%q) = %v, %v", tt.in, got, err)
			}
		})
	}
}

func TestNewJSON(t *testing.T) {
	var buf bytes.Buffer
	log := New(&buf, slog.LevelInfo)
	log.Debug("hidden")
	log.Warn("carrier down", KeyTunnel, "t1", KeyReason, "no packets")
	lines := records(t, &buf)
	if len(lines) != 1 {
		t.Fatalf("got %d records, want 1 (debug filtered): %v", len(lines), lines)
	}
	r := lines[0]
	if r["msg"] != "carrier down" || r["level"] != "WARN" || r[KeyTunnel] != "t1" || r[KeyReason] != "no packets" {
		t.Errorf("record = %v", r)
	}
}

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time          { return c.t }
func (c *fakeClock) advance(d time.Duration) { c.t = c.t.Add(d) }

func TestRateLimited(t *testing.T) {
	type step struct {
		advance time.Duration
		key     string // empty: call Flush; "*": call FlushAll
	}
	type want struct {
		msg        string
		event      string
		suppressed float64 // 0 = not a summary
	}
	tests := []struct {
		name  string
		steps []step
		want  []want
	}{
		{
			name:  "single event",
			steps: []step{{0, "a"}},
			want:  []want{{"dropped", "a", 0}},
		},
		{
			name:  "first event then summary on next window",
			steps: []step{{0, "a"}, {time.Second, "a"}, {time.Second, "a"}, {time.Minute, "a"}},
			want:  []want{{"dropped", "a", 0}, {"dropped (repeated)", "a", 2}, {"dropped", "a", 0}},
		},
		{
			name:  "burst then silence is summarised by Flush",
			steps: []step{{0, "a"}, {time.Second, "a"}, {time.Second, ""}, {time.Minute, ""}},
			want:  []want{{"dropped", "a", 0}, {"dropped (repeated)", "a", 1}},
		},
		{
			name:  "FlushAll reports open windows",
			steps: []step{{0, "a"}, {0, "a"}, {0, "a"}, {0, "*"}},
			want:  []want{{"dropped", "a", 0}, {"dropped (repeated)", "a", 2}},
		},
		{
			name:  "keys are independent",
			steps: []step{{0, "a"}, {0, "b"}, {0, "a"}},
			want:  []want{{"dropped", "a", 0}, {"dropped", "b", 0}},
		},
		{
			name:  "no summary when nothing suppressed",
			steps: []step{{0, "a"}, {time.Minute, ""}, {0, "a"}},
			want:  []want{{"dropped", "a", 0}, {"dropped", "a", 0}},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var buf bytes.Buffer
			clk := &fakeClock{t: time.Unix(1_700_000_000, 0)}
			rl := NewRateLimited(New(&buf, slog.LevelDebug), 30*time.Second)
			rl.now = clk.now
			for _, s := range tt.steps {
				clk.advance(s.advance)
				switch s.key {
				case "":
					rl.Flush()
				case "*":
					rl.FlushAll()
				default:
					rl.Log(slog.LevelWarn, s.key, "dropped", KeyReason, "replay")
				}
			}
			got := records(t, &buf)
			if len(got) != len(tt.want) {
				t.Fatalf("got %d records, want %d: %v", len(got), len(tt.want), got)
			}
			for i, w := range tt.want {
				r := got[i]
				if r["msg"] != w.msg || r["event"] != w.event {
					t.Errorf("record %d = %v, want %+v", i, r, w)
				}
				if s, _ := r["suppressed"].(float64); s != w.suppressed {
					t.Errorf("record %d suppressed = %v, want %v", i, r["suppressed"], w.suppressed)
				}
				if w.suppressed == 0 && r[KeyReason] != "replay" {
					t.Errorf("record %d lost its attrs: %v", i, r)
				}
			}
		})
	}
}

func records(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("bad JSON %q: %v", line, err)
		}
		out = append(out, m)
	}
	return out
}

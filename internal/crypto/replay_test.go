package crypto

import (
	"errors"
	"math/rand"
	"sync"
	"sync/atomic"
	"testing"
)

func TestReplayWindow(t *testing.T) {
	type op struct {
		seq  uint64
		want error
	}
	tests := []struct {
		name string
		ops  []op
	}{
		{"first packet any seq", []op{{1000, nil}}},
		{"in order", []op{{0, nil}, {1, nil}, {2, nil}}},
		{"exact replay", []op{{5, nil}, {5, ErrReplay}}},
		{"replay of older", []op{{1, nil}, {2, nil}, {1, ErrReplay}}},
		{"reorder within window", []op{{10, nil}, {7, nil}, {9, nil}, {8, nil}, {7, ErrReplay}}},
		{"oldest in window", []op{{WindowSize - 1, nil}, {0, nil}}},
		{"just outside window", []op{{WindowSize, nil}, {0, ErrTooOld}}},
		{"far behind", []op{{1 << 40, nil}, {5, ErrTooOld}}},
		{"jump clears bitmap", []op{{3, nil}, {3 + 10*WindowSize, nil}, {3 + 9*WindowSize + 1, nil}, {3, ErrTooOld}}},
		// Edge of the word ring: 63 (word 0) is still inside the window when
		// top is 4096 (word 64); a 64-slot ring would map both to slot 0.
		{"ring wrap keeps oldest word", []op{{63, nil}, {WindowSize, nil}, {63, ErrReplay}, {62, nil}}},
		{"ring wrap many steps", []op{{100, nil}, {200 + WindowSize, nil}, {201, nil}, {201, ErrReplay}, {200, ErrTooOld}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var w ReplayWindow
			for i, o := range tt.ops {
				if err := w.Accept(o.seq); !errors.Is(err, o.want) {
					t.Fatalf("op %d Accept(%d) = %v, want %v", i, o.seq, err, o.want)
				}
			}
		})
	}
}

func TestReplayWindowCheckDoesNotRecord(t *testing.T) {
	var w ReplayWindow
	for i := 0; i < 3; i++ {
		if err := w.Check(42); err != nil {
			t.Fatalf("Check #%d = %v", i, err)
		}
	}
	if err := w.Accept(42); err != nil {
		t.Fatal(err)
	}
	if err := w.Check(42); !errors.Is(err, ErrReplay) {
		t.Fatalf("Check after Accept = %v, want ErrReplay", err)
	}
}

// TestReplayWindowModel compares the window against a simple reference model
// on random traffic with reordering, duplicates and jumps.
func TestReplayWindowModel(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	var w ReplayWindow
	seen := map[uint64]bool{}
	var top uint64
	anyAccepted := false
	for i := 0; i < 200_000; i++ {
		var seq uint64
		switch r := rng.Intn(100); {
		case r < 70: // near the top, both sides
			seq = top + uint64(rng.Intn(64))
			if back := uint64(rng.Intn(WindowSize + 200)); back <= seq {
				seq -= back
			}
		case r < 95: // duplicate of a recent one
			seq = top - uint64(rng.Intn(70))
			if seq > top {
				seq = 0
			}
		default: // jump ahead
			seq = top + uint64(rng.Intn(3*WindowSize))
		}
		var want error
		switch {
		case !anyAccepted || seq > top:
		case top-seq >= WindowSize:
			want = ErrTooOld
		case seen[seq]:
			want = ErrReplay
		}
		if err := w.Accept(seq); !errors.Is(err, want) {
			t.Fatalf("step %d: Accept(%d) top=%d = %v, want %v", i, seq, top, err, want)
		}
		if want == nil {
			seen[seq] = true
			if !anyAccepted || seq > top {
				top, anyAccepted = seq, true
			}
		}
	}
}

func TestReplayWindowConcurrent(t *testing.T) {
	var w ReplayWindow
	var accepted atomic.Int64
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for seq := uint64(0); seq < 2000; seq++ {
				if w.Accept(seq) == nil {
					accepted.Add(1)
				}
			}
		}()
	}
	wg.Wait()
	if got := accepted.Load(); got != 2000 {
		t.Fatalf("accepted %d packets, want each of 2000 exactly once", got)
	}
}

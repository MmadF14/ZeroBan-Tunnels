package crypto

import "sync"

// WindowSize is how many sequence numbers behind the newest one are still
// accepted (once each). Must be a multiple of 64.
const WindowSize = 4096

// A window of WindowSize sequences can touch WindowSize/64+1 words, so the
// ring has one spare word; otherwise the newest word would overwrite the
// oldest still-valid one.
const windowWords = WindowSize/64 + 1

// ReplayWindow tracks which sequence numbers have been accepted. The zero
// value is an empty window, safe for concurrent use.
type ReplayWindow struct {
	mu     sync.Mutex
	any    bool   // at least one sequence accepted
	top    uint64 // highest accepted sequence
	bitmap [windowWords]uint64
}

// Check reports whether seq would be accepted, without recording it.
func (w *ReplayWindow) Check(seq uint64) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.check(seq)
}

// Accept records seq as seen. It fails like Check if seq is a replay or too old.
func (w *ReplayWindow) Accept(seq uint64) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.check(seq); err != nil {
		return err
	}
	if !w.any || seq > w.top {
		w.advance(seq)
	}
	w.bitmap[(seq/64)%windowWords] |= 1 << (seq % 64)
	return nil
}

func (w *ReplayWindow) check(seq uint64) error {
	switch {
	case !w.any || seq > w.top:
		return nil
	case w.top-seq >= WindowSize:
		return ErrTooOld
	case w.bitmap[(seq/64)%windowWords]&(1<<(seq%64)) != 0:
		return ErrReplay
	}
	return nil
}

// advance moves the window top to seq, clearing words that slide out.
func (w *ReplayWindow) advance(seq uint64) {
	if !w.any {
		w.any, w.top = true, seq
		return
	}
	oldWord, newWord := w.top/64, seq/64
	if newWord-oldWord >= windowWords {
		w.bitmap = [windowWords]uint64{}
	} else {
		for i := oldWord + 1; i <= newWord; i++ {
			w.bitmap[i%windowWords] = 0
		}
	}
	w.top = seq
}

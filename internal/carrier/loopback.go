package carrier

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
)

// Loopback is an in-memory Carrier for testing and benchmarking.
type Loopback struct {
	in       chan []byte
	out      chan []byte
	state    atomic.Pointer[State]
	counters AtomicCounters
	closed   atomic.Bool
	closeMu  sync.Mutex
	done     chan struct{}
}

// NewLoopback returns a single loopback carrier where sent packets are
// immediately available on receive (echo mode).
func NewLoopback(bufSize int) *Loopback {
	if bufSize <= 0 {
		bufSize = 64
	}
	ch := make(chan []byte, bufSize)
	lb := &Loopback{
		in:   ch,
		out:  ch,
		done: make(chan struct{}),
	}
	s := StateDown
	lb.state.Store(&s)
	return lb
}

// NewLoopbackPair returns two connected loopback carriers. Packets sent on a
// are received on b, and vice versa.
func NewLoopbackPair(bufSize int) (*Loopback, *Loopback) {
	if bufSize <= 0 {
		bufSize = 64
	}
	aToB := make(chan []byte, bufSize)
	bToA := make(chan []byte, bufSize)

	down := StateDown
	a := &Loopback{
		in:   bToA,
		out:  aToB,
		done: make(chan struct{}),
	}
	a.state.Store(&down)

	b := &Loopback{
		in:   aToB,
		out:  bToA,
		done: make(chan struct{}),
	}
	b.state.Store(&down)

	return a, b
}

// Start marks the loopback carrier as Up.
func (l *Loopback) Start(ctx context.Context) error {
	if l.closed.Load() {
		return ErrClosed
	}
	up := StateUp
	l.state.Store(&up)
	return nil
}

// Send transmits one packet into the output queue.
func (l *Loopback) Send(pkt []byte) error {
	if l.closed.Load() {
		return ErrClosed
	}

	cp := make([]byte, len(pkt))
	copy(cp, pkt)

	select {
	case l.out <- cp:
		l.counters.AddTx(1, uint64(len(pkt)))
		return nil
	default:
		l.counters.IncQueueDrop()
		return errors.New("carrier: send queue full")
	}
}

// Recv retrieves the next packet from the input queue.
func (l *Loopback) Recv(buf []byte) (int, error) {
	select {
	case <-l.done:
		// Drain any remaining packets before returning closed.
		select {
		case pkt := <-l.in:
			return l.copyTo(pkt, buf)
		default:
			return 0, ErrClosed
		}
	case pkt, ok := <-l.in:
		if !ok {
			return 0, ErrClosed
		}
		return l.copyTo(pkt, buf)
	}
}

func (l *Loopback) copyTo(pkt []byte, buf []byte) (int, error) {
	if len(buf) < len(pkt) {
		l.counters.IncShortPacket()
		return 0, ErrBufferTooSmall
	}
	n := copy(buf, pkt)
	l.counters.AddRx(1, uint64(n))
	return n, nil
}

// State returns the current state of the carrier.
func (l *Loopback) State() State {
	s := l.state.Load()
	if s == nil {
		return StateDown
	}
	return *s
}

// Counters returns the current snapshot of metrics.
func (l *Loopback) Counters() Counters {
	return l.counters.Snapshot()
}

// Close marks the carrier as closed and shuts down the channels.
func (l *Loopback) Close() error {
	l.closeMu.Lock()
	defer l.closeMu.Unlock()

	if l.closed.Swap(true) {
		return nil
	}
	down := StateDown
	l.state.Store(&down)
	close(l.done)
	return nil
}

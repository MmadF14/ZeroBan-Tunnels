package engine

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
)

// mockTUN implements the TUN interface for testing in-memory.
type mockTUN struct {
	name      string
	mtu       int
	in        chan []byte // packets read by Engine (egress)
	out       chan []byte // packets written by Engine (ingress)
	closed    bool
	mu        sync.Mutex
	closeChan chan struct{}
	readErr   error
	writeErr  error
}

func newMockTUN(name string, mtu int, bufSize int) *mockTUN {
	if mtu <= 0 {
		mtu = 1420
	}
	return &mockTUN{
		name:      name,
		mtu:       mtu,
		in:        make(chan []byte, bufSize),
		out:       make(chan []byte, bufSize),
		closeChan: make(chan struct{}),
	}
}

func (m *mockTUN) Name() string { return m.name }
func (m *mockTUN) MTU() int     { return m.mtu }

func (m *mockTUN) Read(p []byte) (int, error) {
	m.mu.Lock()
	if m.readErr != nil {
		err := m.readErr
		m.mu.Unlock()
		return 0, err
	}
	m.mu.Unlock()

	select {
	case <-m.closeChan:
		return 0, io.EOF
	case pkt, ok := <-m.in:
		if !ok {
			return 0, io.EOF
		}
		n := copy(p, pkt)
		return n, nil
	}
}

func (m *mockTUN) Write(p []byte) (int, error) {
	m.mu.Lock()
	if m.writeErr != nil {
		err := m.writeErr
		m.mu.Unlock()
		return 0, err
	}
	m.mu.Unlock()

	select {
	case <-m.closeChan:
		return 0, io.ErrClosedPipe
	default:
		cp := make([]byte, len(p))
		copy(cp, p)
		m.out <- cp
		return len(p), nil
	}
}

func (m *mockTUN) Close() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.closed {
		m.closed = true
		close(m.closeChan)
	}
	return nil
}

func TestEngineValidation(t *testing.T) {
	tun := newMockTUN("zb-test", 1420, 10)
	c := carrier.NewLoopback(10)

	if _, err := New(Config{}, tun, c, nil); err == nil {
		t.Error("expected error for empty tunnel name, got nil")
	}
	if _, err := New(Config{TunnelName: "zb-test"}, nil, c, nil); err == nil {
		t.Error("expected error for nil TUN, got nil")
	}
	if _, err := New(Config{TunnelName: "zb-test"}, tun, nil, nil); err == nil {
		t.Error("expected error for nil carrier, got nil")
	}
}

func TestEngineLoopbackPump(t *testing.T) {
	tun := newMockTUN("zb-test", 1420, 10)
	lb := carrier.NewLoopback(10)

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	eng, err := New(Config{
		TunnelName:     "zb-test",
		RateLimitWindow: 1 * time.Second,
	}, tun, lb, log)
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	errCh := make(chan error, 1)
	go func() {
		errCh <- eng.Run(ctx)
	}()

	// Wait briefly for engine to start
	time.Sleep(50 * time.Millisecond)
	if eng.State() != carrier.StateUp {
		t.Errorf("state = %v, want %v", eng.State(), carrier.StateUp)
	}

	// Send 3 packets from TUN into engine
	packets := [][]byte{
		[]byte("packet-alpha-1234"),
		[]byte("packet-beta-5678"),
		[]byte("packet-gamma-9012"),
	}

	for _, p := range packets {
		tun.in <- p
	}

	// Because carrier is Loopback, packets sent by engine to carrier are looped
	// back and received by engine from carrier, then written to tun.out!
	for i, expected := range packets {
		select {
		case got := <-tun.out:
			if !bytes.Equal(got, expected) {
				t.Errorf("packet %d mismatch: got %q, want %q", i, got, expected)
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("timeout waiting for packet %d", i)
		}
	}

	// Verify counters
	cnt := eng.Counters()
	if cnt.TxPackets != 3 || cnt.RxPackets != 3 {
		t.Errorf("expected 3 tx and 3 rx packets, got %+v", cnt)
	}
	expectedBytes := uint64(len(packets[0]) + len(packets[1]) + len(packets[2]))
	if cnt.TxBytes != expectedBytes || cnt.RxBytes != expectedBytes {
		t.Errorf("expected %d bytes, got tx=%d, rx=%d", expectedBytes, cnt.TxBytes, cnt.RxBytes)
	}

	// Cancel context to stop engine cleanly
	cancel()
	select {
	case err := <-errCh:
		if err != nil {
			t.Errorf("expected clean exit, got error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("engine did not stop in time after cancellation")
	}
}

func TestEngineFatalErrorExits(t *testing.T) {
	tun := newMockTUN("zb-test", 1420, 10)
	lb := carrier.NewLoopback(10)

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	eng, err := New(Config{TunnelName: "zb-test"}, tun, lb, log)
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	ctx := context.Background()
	errCh := make(chan error, 1)
	go func() {
		errCh <- eng.Run(ctx)
	}()

	time.Sleep(50 * time.Millisecond)

	// Inject a fatal TUN error
	tun.mu.Lock()
	tun.readErr = errors.New("simulated fatal hardware failure")
	tun.mu.Unlock()

	// Trigger read
	tun.in <- []byte("trigger")

	select {
	case runErr := <-errCh:
		if runErr == nil {
			t.Fatal("expected engine to exit with non-zero / error, got nil")
		}
		if !errors.Is(runErr, tun.readErr) && !bytes.Contains([]byte(runErr.Error()), []byte("hardware failure")) {
			t.Errorf("unexpected error message: %v", runErr)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("engine did not exit after fatal error")
	}
}

// faultyCarrier simulates transport-level errors and drops.
type faultyCarrier struct {
	carrier.Carrier
	sendErr error
	recvErr error
}

func (f *faultyCarrier) Send(pkt []byte) error {
	if f.sendErr != nil {
		return f.sendErr
	}
	return f.Carrier.Send(pkt)
}

func (f *faultyCarrier) Recv(buf []byte) (int, error) {
	if f.recvErr != nil {
		return 0, f.recvErr
	}
	return f.Carrier.Recv(buf)
}

func TestEngineDropCounters(t *testing.T) {
	tun := newMockTUN("zb-test", 1420, 10)
	lb := carrier.NewLoopback(10)
	fc := &faultyCarrier{
		Carrier: lb,
		sendErr: errors.New("temporary carrier send failure"),
	}

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	eng, err := New(Config{TunnelName: "zb-test"}, tun, fc, log)
	if err != nil {
		t.Fatalf("New failed: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go func() {
		_ = eng.Run(ctx)
	}()

	time.Sleep(50 * time.Millisecond)

	// Send packet into TUN -> carrier Send will fail with sendErr
	tun.in <- []byte("dropped-packet")

	// Allow loop to process
	time.Sleep(50 * time.Millisecond)

	cnt := eng.Counters()
	if cnt.QueueDrop != 1 {
		t.Errorf("expected QueueDrop=1, got %d", cnt.QueueDrop)
	}
	if cnt.TxPackets != 0 {
		t.Errorf("expected TxPackets=0, got %d", cnt.TxPackets)
	}

	cancel()
}


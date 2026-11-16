package engine

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"os"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
)

// Default buffer size when MTU is small or unknown.
const minBufferSize = 1500

// TUN abstracts an L3 network interface device for packet I/O.
// *tun.Device satisfies this interface.
type TUN interface {
	Name() string
	MTU() int
	Read(p []byte) (int, error)
	Write(p []byte) (int, error)
	Close() error
}

// Config holds settings for an Engine instance.
type Config struct {
	TunnelName     string
	RateLimitWindow time.Duration
}

// Engine pumps packets between a TUN device and a carrier for one tunnel.
type Engine struct {
	cfg      Config
	tun      TUN
	carrier  carrier.Carrier
	log      *slog.Logger
	rl       *logging.RateLimited
	counters carrier.AtomicCounters

	cancel context.CancelCauseFunc
	done   chan struct{}
}

// New creates an Engine for the given TUN and carrier.
func New(cfg Config, tun TUN, c carrier.Carrier, log *slog.Logger) (*Engine, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("engine: tunnel name cannot be empty")
	}
	if tun == nil {
		return nil, errors.New("engine: TUN device cannot be nil")
	}
	if c == nil {
		return nil, errors.New("engine: carrier cannot be nil")
	}
	if log == nil {
		log = slog.Default()
	}

	window := cfg.RateLimitWindow
	if window <= 0 {
		window = 5 * time.Second
	}

	tunnelLog := log.With(logging.KeyTunnel, cfg.TunnelName)
	return &Engine{
		cfg:      cfg,
		tun:      tun,
		carrier:  c,
		log:      tunnelLog,
		rl:       logging.NewRateLimited(tunnelLog, window),
		done:     make(chan struct{}),
	}, nil
}

// Run starts the carrier and pumps packets in both directions until ctx is
// canceled or an unrecoverable fatal error occurs.
func (e *Engine) Run(ctx context.Context) error {
	ctx, cancel := context.WithCancelCause(ctx)
	e.cancel = cancel
	defer cancel(nil)

	if err := e.carrier.Start(ctx); err != nil {
		return fmt.Errorf("engine %s: start carrier: %w", e.cfg.TunnelName, err)
	}

	bufSize := e.tun.MTU()
	if bufSize < minBufferSize {
		bufSize = minBufferSize
	}

	var wg sync.WaitGroup
	wg.Add(2)

	// Pump: TUN -> Carrier (TX)
	go func() {
		defer wg.Done()
		if err := e.pumpTunToCarrier(ctx, bufSize); err != nil && !errors.Is(err, context.Canceled) {
			e.cancel(fmt.Errorf("tx failure: %w", err))
		}
	}()

	// Pump: Carrier -> TUN (RX)
	go func() {
		defer wg.Done()
		if err := e.pumpCarrierToTun(ctx, bufSize); err != nil && !errors.Is(err, context.Canceled) {
			e.cancel(fmt.Errorf("rx failure: %w", err))
		}
	}()

	// Wait until context is cancelled (either from caller or because of a fatal pump error).
	<-ctx.Done()

	// Shut down both ends to unblock any pending I/O.
	_ = e.tun.Close()
	_ = e.carrier.Close()

	wg.Wait()
	e.rl.FlushAll()
	close(e.done)

	cause := context.Cause(ctx)
	if cause != nil && !errors.Is(cause, context.Canceled) {
		e.log.Error("engine stopped with error", logging.KeyReason, cause.Error())
		return cause
	}

	e.log.Info("engine stopped cleanly")
	return nil
}

// pumpTunToCarrier reads packets from TUN and transmits them through the carrier.
func (e *Engine) pumpTunToCarrier(ctx context.Context, bufSize int) error {
	buf := make([]byte, bufSize)
	for {
		n, err := e.tun.Read(buf)
		if err != nil {
			if isShutdown(ctx, err) {
				return nil
			}
			e.log.Error("tun read error", logging.KeyReason, err.Error())
			return fmt.Errorf("tun read: %w", err)
		}

		if n <= 0 {
			continue
		}

		pkt := make([]byte, n)
		copy(pkt, buf[:n])
		if sendErr := e.carrier.Send(pkt); sendErr != nil {
			e.counters.IncQueueDrop()
			e.rl.Log(slog.LevelWarn, "carrier_send_drop", "carrier send drop",
				logging.KeyReason, sendErr.Error())
			continue
		}

		e.counters.AddTx(1, uint64(n))
	}
}

// pumpCarrierToTun receives packets from the carrier and writes them to TUN.
func (e *Engine) pumpCarrierToTun(ctx context.Context, bufSize int) error {
	buf := make([]byte, bufSize)
	for {
		n, err := e.carrier.Recv(buf)
		if err != nil {
			if isShutdown(ctx, err) {
				return nil
			}
			if errors.Is(err, carrier.ErrBufferTooSmall) {
				e.counters.IncShortPacket()
				e.rl.Log(slog.LevelWarn, "carrier_short_packet", "carrier packet truncated",
					logging.KeyReason, err.Error())
				continue
			}

			// If carrier reports queue drop or non-fatal carrier error, log and continue.
			e.counters.IncQueueDrop()
			e.rl.Log(slog.LevelWarn, "carrier_recv_drop", "carrier recv error",
				logging.KeyReason, err.Error())
			continue
		}

		if n <= 0 {
			continue
		}

		pkt := buf[:n]
		if _, writeErr := e.tun.Write(pkt); writeErr != nil {
			if isShutdown(ctx, writeErr) {
				return nil
			}
			e.counters.IncQueueDrop()
			e.rl.Log(slog.LevelWarn, "tun_write_drop", "tun write error",
				logging.KeyReason, writeErr.Error())
			continue
		}

		e.counters.AddRx(1, uint64(n))
	}
}

// Counters returns the combined snapshot of Engine and Carrier metrics.
// The Engine owns the L3 data-plane packet and byte counters, while
// transport-specific failure/drop counters from the carrier are merged in.
func (e *Engine) Counters() carrier.Counters {
	snap := e.counters.Snapshot()
	cSnap := e.carrier.Counters()

	snap.QueueDrop += cSnap.QueueDrop
	snap.ShortPacket += cSnap.ShortPacket
	snap.AuthFail += cSnap.AuthFail
	snap.ReplayDrop += cSnap.ReplayDrop
	snap.DecryptFail += cSnap.DecryptFail
	snap.StreamDead += cSnap.StreamDead
	snap.StreamRotated += cSnap.StreamRotated
	snap.DialFail += cSnap.DialFail
	snap.HandshakeFail += cSnap.HandshakeFail
	snap.DecoyServed += cSnap.DecoyServed
	snap.PeerAddrChange += cSnap.PeerAddrChange
	snap.HopSwitch += cSnap.HopSwitch

	return snap
}

// State returns the operational state of the carrier.
func (e *Engine) State() carrier.State {
	return e.carrier.State()
}

func isShutdown(ctx context.Context, err error) bool {
	if ctx.Err() != nil {
		return true
	}
	if err == nil {
		return false
	}
	return errors.Is(err, context.Canceled) ||
		errors.Is(err, carrier.ErrClosed) ||
		errors.Is(err, net.ErrClosed) ||
		errors.Is(err, os.ErrClosed) ||
		errors.Is(err, io.EOF)
}

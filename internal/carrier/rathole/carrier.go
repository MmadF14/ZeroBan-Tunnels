package rathole

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/crypto"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
)

const (
	defaultPoolSize    = 4
	defaultPingInterval = 2 * time.Second
	defaultPongTimeout  = 6 * time.Second
	defaultAuthTimeout  = 5 * time.Second
	authFrameSize       = 44
	maxClockSkew        = 60 * time.Second
	recvQueueSize       = 512
	channelQueueSize    = 256

	frameData byte = 0x01
	framePing byte = 0x02
	framePong byte = 0x03
)

var (
	ratholeSessionID = []byte("zeroban-rathole1")
	ErrCarrierClosed = errors.New("rathole: carrier closed")
	ErrAuthFailed    = errors.New("rathole: authentication failed")
)

// Config holds settings for a rathole Carrier.
type Config struct {
	TunnelName        string
	Role              config.Role
	IranAddr          string
	Port              int
	Secret            []byte
	Profile           string // "forward" or empty (reverse)
	PoolSize          int
	HeartbeatInterval time.Duration
	HeartbeatTimeout  time.Duration
	ListenAddr        string
	RateLimitWindow   time.Duration
}

// Carrier implements a multiplexed pool carrier with sub-second heartbeats.
type Carrier struct {
	cfg Config
	log *slog.Logger
	rl  *logging.RateLimited

	counters  carrier.AtomicCounters
	state     atomic.Pointer[carrier.State]
	recvQueue chan []byte

	mu       sync.RWMutex
	channels []*channel
	rrIdx    atomic.Uint32
	isServer bool

	sealer *crypto.Sealer
	opener *crypto.Opener

	ctx       context.Context
	cancel    context.CancelFunc
	closeOnce sync.Once
}

type channel struct {
	id        uint32
	conn      net.Conn
	sendQueue chan []byte
	lastPong  atomic.Int64
	closed    atomic.Bool
	closeChan chan struct{}
}

// New creates a new rathole carrier instance.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("rathole: tunnel name is required")
	}
	if len(cfg.Secret) != config.SecretSize {
		return nil, fmt.Errorf("rathole: secret must be %d bytes, got %d", config.SecretSize, len(cfg.Secret))
	}
	if cfg.Port < 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("rathole: invalid port %d", cfg.Port)
	}
	if cfg.PoolSize <= 0 {
		cfg.PoolSize = defaultPoolSize
	}
	if cfg.HeartbeatInterval <= 0 {
		cfg.HeartbeatInterval = defaultPingInterval
	}
	if cfg.HeartbeatTimeout <= 0 {
		cfg.HeartbeatTimeout = defaultPongTimeout
	}
	if cfg.RateLimitWindow <= 0 {
		cfg.RateLimitWindow = 5 * time.Second
	}

	if log == nil {
		log = slog.Default()
	}
	tunnelLog := log.With(logging.KeyTunnel, cfg.TunnelName)

	p := strings.ToLower(cfg.Profile)
	isForward := strings.Contains(p, "forward") || strings.Contains(p, "direct")
	isServer := false
	if cfg.Role == config.RoleIran {
		isServer = !isForward // Default reverse: Iran is server.
	} else {
		isServer = isForward
	}

	// Derive directional AEAD keys
	cipherAlg := crypto.DefaultCipher()
	var encDir, decDir crypto.Direction
	if cfg.Role == config.RoleIran {
		encDir = crypto.IranToKharej
		decDir = crypto.KharejToIran
	} else {
		encDir = crypto.KharejToIran
		decDir = crypto.IranToKharej
	}

	encKey, err := crypto.DeriveKey(cfg.Secret, ratholeSessionID, encDir)
	if err != nil {
		return nil, fmt.Errorf("derive enc key: %w", err)
	}
	decKey, err := crypto.DeriveKey(cfg.Secret, ratholeSessionID, decDir)
	if err != nil {
		return nil, fmt.Errorf("derive dec key: %w", err)
	}

	sealerAEAD, err := crypto.NewAEAD(cipherAlg, encKey)
	if err != nil {
		return nil, err
	}
	openerAEAD, err := crypto.NewAEAD(cipherAlg, decKey)
	if err != nil {
		return nil, err
	}

	ctx, cancel := context.WithCancel(context.Background())
	c := &Carrier{
		cfg:       cfg,
		log:       tunnelLog,
		rl:        logging.NewRateLimited(tunnelLog, cfg.RateLimitWindow),
		recvQueue: make(chan []byte, recvQueueSize),
		isServer:  isServer,
		sealer:    crypto.NewSealer(sealerAEAD),
		opener:    crypto.NewOpener(openerAEAD),
		ctx:       ctx,
		cancel:    cancel,
	}

	initState := carrier.StateDown
	c.state.Store(&initState)

	return c, nil
}

// Start brings up the carrier.
func (c *Carrier) Start(ctx context.Context) error {
	c.mu.Lock()
	c.ctx, c.cancel = context.WithCancel(ctx)
	c.mu.Unlock()

	if c.isServer {
		go c.serverLoop()
	} else {
		go c.clientPoolLoop()
	}
	return nil
}

// State returns current operational status.
func (c *Carrier) State() carrier.State {
	if s := c.state.Load(); s != nil {
		return *s
	}
	return carrier.StateDown
}

func (c *Carrier) setState(s carrier.State) {
	c.state.Store(&s)
}

// Counters returns current metrics snapshot.
func (c *Carrier) Counters() carrier.Counters {
	return c.counters.Snapshot()
}

// Send transmits one IP packet across one of the active pooled channels.
func (c *Carrier) Send(pkt []byte) error {
	c.mu.RLock()
	activeCount := len(c.channels)
	if activeCount == 0 {
		c.mu.RUnlock()
		c.counters.IncQueueDrop()
		return errors.New("rathole: no active channels available")
	}

	idx := int(c.rrIdx.Add(1)) % activeCount
	ch := c.channels[idx]
	c.mu.RUnlock()

	if ch == nil || ch.closed.Load() {
		c.counters.IncQueueDrop()
		return errors.New("rathole: selected channel is closed")
	}

	select {
	case ch.sendQueue <- pkt:
		c.counters.AddTx(1, uint64(len(pkt)))
		return nil
	default:
		c.counters.IncQueueDrop()
		return errors.New("rathole: channel send queue full")
	}
}

// Recv reads one IP packet into buf.
func (c *Carrier) Recv(buf []byte) (int, error) {
	select {
	case <-c.ctx.Done():
		return 0, carrier.ErrClosed
	case pkt, ok := <-c.recvQueue:
		if !ok {
			return 0, carrier.ErrClosed
		}
		if len(buf) < len(pkt) {
			return 0, carrier.ErrBufferTooSmall
		}
		copy(buf, pkt)
		return len(pkt), nil
	}
}

// Close gracefully terminates the carrier and all channels.
func (c *Carrier) Close() error {
	c.closeOnce.Do(func() {
		c.cancel()
		c.mu.Lock()
		for _, ch := range c.channels {
			c.closeChannel(ch)
		}
		c.channels = nil
		c.mu.Unlock()
		c.setState(carrier.StateDown)
	})
	return nil
}

// --- Server Loop ---

func (c *Carrier) serverLoop() {
	bind := c.cfg.ListenAddr
	if bind == "" {
		bind = "0.0.0.0"
	}
	addr := net.JoinHostPort(bind, fmt.Sprintf("%d", c.cfg.Port))

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		c.log.Error("rathole server listen error", "addr", addr, "err", err)
		c.counters.IncDialFail()
		return
	}
	defer ln.Close()

	c.log.Info("rathole server listening", "addr", addr, "pool_size", c.cfg.PoolSize)

	var nextID atomic.Uint32

	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) || c.ctx.Err() != nil {
				return
			}
			continue
		}

		go func(rawConn net.Conn) {
			_ = rawConn.SetDeadline(time.Now().Add(defaultAuthTimeout))
			var authBuf [authFrameSize]byte
			if _, err := io.ReadFull(rawConn, authBuf[:]); err != nil {
				c.counters.IncAuthFail()
				_ = rawConn.Close()
				return
			}
			_ = rawConn.SetDeadline(time.Time{})

			if err := c.verifyAuth(authBuf[:]); err != nil {
				c.counters.IncAuthFail()
				c.log.Warn("rathole channel auth failed", "remote", rawConn.RemoteAddr().String(), "err", err)
				_ = rawConn.Close()
				return
			}

			chID := nextID.Add(1)
			ch := &channel{
				id:        chID,
				conn:      rawConn,
				sendQueue: make(chan []byte, channelQueueSize),
				closeChan: make(chan struct{}),
			}
			ch.lastPong.Store(time.Now().UnixNano())

			c.addChannel(ch)
			c.runChannel(ch)
		}(conn)
	}
}

// --- Client Loop ---

func (c *Carrier) clientPoolLoop() {
	c.setState(carrier.StateConnecting)

	for i := 0; i < c.cfg.PoolSize; i++ {
		go c.workerLoop(uint32(i + 1))
	}

	<-c.ctx.Done()
}

func (c *Carrier) workerLoop(workerID uint32) {
	backoff := 1 * time.Second

	for {
		select {
		case <-c.ctx.Done():
			return
		default:
		}

		conn, err := c.dial()
		if err != nil {
			c.counters.IncDialFail()
			time.Sleep(backoff)
			if backoff < 5*time.Second {
				backoff *= 2
			}
			continue
		}

		backoff = 1 * time.Second

		// Send Auth frame
		_ = conn.SetDeadline(time.Now().Add(defaultAuthTimeout))
		authBuf := c.createAuth(workerID)
		if _, err := conn.Write(authBuf); err != nil {
			_ = conn.Close()
			continue
		}
		_ = conn.SetDeadline(time.Time{})

		ch := &channel{
			id:        workerID,
			conn:      conn,
			sendQueue: make(chan []byte, channelQueueSize),
			closeChan: make(chan struct{}),
		}
		ch.lastPong.Store(time.Now().UnixNano())

		c.addChannel(ch)
		c.runChannel(ch)
	}
}

func (c *Carrier) dial() (net.Conn, error) {
	addr := net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", c.cfg.Port))
	dialer := &net.Dialer{Timeout: 5 * time.Second}
	return dialer.DialContext(c.ctx, "tcp", addr)
}

// --- Channel Lifecycle ---

func (c *Carrier) addChannel(ch *channel) {
	c.mu.Lock()
	c.channels = append(c.channels, ch)
	c.setState(carrier.StateUp)
	c.mu.Unlock()

	c.log.Info("rathole channel active", "id", ch.id, "remote", ch.conn.RemoteAddr().String())
}

func (c *Carrier) removeChannel(ch *channel) {
	c.mu.Lock()
	filtered := make([]*channel, 0, len(c.channels))
	for _, existing := range c.channels {
		if existing != ch {
			filtered = append(filtered, existing)
		}
	}
	c.channels = filtered
	if len(c.channels) == 0 {
		c.setState(carrier.StateConnecting)
	}
	c.mu.Unlock()

	c.log.Info("rathole channel retired", "id", ch.id)
}

func (c *Carrier) closeChannel(ch *channel) {
	if ch.closed.CompareAndSwap(false, true) {
		close(ch.closeChan)
		_ = ch.conn.Close()
	}
}

func (c *Carrier) runChannel(ch *channel) {
	defer func() {
		c.closeChannel(ch)
		c.removeChannel(ch)
	}()

	var wg sync.WaitGroup
	wg.Add(3)

	// 1. Heartbeat watchdog
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(c.cfg.HeartbeatInterval)
		defer ticker.Stop()

		for {
			select {
			case <-ch.closeChan:
				return
			case <-c.ctx.Done():
				return
			case <-ticker.C:
				last := ch.lastPong.Load()
				if time.Since(time.Unix(0, last)) > c.cfg.HeartbeatTimeout {
					c.log.Warn("rathole channel heartbeat timed out", "id", ch.id)
					c.counters.IncStreamDead()
					c.closeChannel(ch)
					return
				}

				var pingFrame [9]byte
				pingFrame[0] = framePing
				binary.BigEndian.PutUint64(pingFrame[1:9], uint64(time.Now().UnixNano()))

				_ = ch.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
				_, err := ch.conn.Write(pingFrame[:])
				_ = ch.conn.SetWriteDeadline(time.Time{})
				if err != nil {
					c.closeChannel(ch)
					return
				}
			}
		}
	}()

	// 2. Write pump
	go func() {
		defer wg.Done()
		for {
			select {
			case <-ch.closeChan:
				return
			case <-c.ctx.Done():
				return
			case pkt, ok := <-ch.sendQueue:
				if !ok {
					return
				}

				seq, sealed, err := c.sealer.Seal(nil, pkt, nil)
				if err != nil {
					continue
				}

				payloadLen := 8 + len(sealed)
				buf := make([]byte, 1+2+payloadLen)
				buf[0] = frameData
				binary.BigEndian.PutUint16(buf[1:3], uint16(payloadLen))
				binary.BigEndian.PutUint64(buf[3:11], seq)
				copy(buf[11:], sealed)

				_ = ch.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				_, err = ch.conn.Write(buf)
				_ = ch.conn.SetWriteDeadline(time.Time{})
				if err != nil {
					c.closeChannel(ch)
					return
				}
			}
		}
	}()

	// 3. Read pump
	go func() {
		defer wg.Done()
		for {
			if ch.closed.Load() || c.ctx.Err() != nil {
				return
			}

			var typeBuf [1]byte
			if _, err := io.ReadFull(ch.conn, typeBuf[:]); err != nil {
				c.closeChannel(ch)
				return
			}

			switch typeBuf[0] {
			case framePing:
				var tsBuf [8]byte
				if _, err := io.ReadFull(ch.conn, tsBuf[:]); err != nil {
					c.closeChannel(ch)
					return
				}
				var pongBuf [9]byte
				pongBuf[0] = framePong
				copy(pongBuf[1:9], tsBuf[:])
				_ = ch.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
				_, _ = ch.conn.Write(pongBuf[:])
				_ = ch.conn.SetWriteDeadline(time.Time{})

			case framePong:
				var tsBuf [8]byte
				if _, err := io.ReadFull(ch.conn, tsBuf[:]); err != nil {
					c.closeChannel(ch)
					return
				}
				ch.lastPong.Store(time.Now().UnixNano())

			case frameData:
				var lenBuf [2]byte
				if _, err := io.ReadFull(ch.conn, lenBuf[:]); err != nil {
					c.closeChannel(ch)
					return
				}
				pLen := int(binary.BigEndian.Uint16(lenBuf[:]))
				if pLen < 8+crypto.Overhead {
					c.counters.IncShortPacket()
					c.closeChannel(ch)
					return
				}

				payload := make([]byte, pLen)
				if _, err := io.ReadFull(ch.conn, payload); err != nil {
					c.closeChannel(ch)
					return
				}

				seq := binary.BigEndian.Uint64(payload[0:8])
				ciphertext := payload[8:]

				plain, err := c.opener.Open(nil, seq, ciphertext, nil)
				if err != nil {
					if errors.Is(err, crypto.ErrReplay) || errors.Is(err, crypto.ErrTooOld) {
						c.counters.IncReplayDrop()
					} else {
						c.counters.IncDecryptFail()
					}
					continue
				}

				c.counters.AddRx(1, uint64(len(plain)))
				select {
				case c.recvQueue <- plain:
				default:
					c.counters.IncQueueDrop()
				}
			}
		}
	}()

	wg.Wait()
}

// --- Auth Helpers ---

func (c *Carrier) createAuth(id uint32) []byte {
	buf := make([]byte, authFrameSize)
	binary.BigEndian.PutUint32(buf[0:4], id)
	ts := time.Now().Unix()
	binary.BigEndian.PutUint64(buf[4:12], uint64(ts))

	mac := hmac.New(sha256.New, c.cfg.Secret)
	mac.Write([]byte("zeroban rathole auth v1:"))
	mac.Write(buf[0:12])
	expected := mac.Sum(nil)
	copy(buf[12:44], expected)
	return buf
}

func (c *Carrier) verifyAuth(raw []byte) error {
	if len(raw) < authFrameSize {
		return errors.New("auth frame too short")
	}

	ts := int64(binary.BigEndian.Uint64(raw[4:12]))
	diff := time.Now().Unix() - ts
	if diff < 0 {
		diff = -diff
	}
	// Tolerate clock skew up to 7 days so unsynchronized server clocks never break authentication
	if diff > int64(7*24*3600) {
		return fmt.Errorf("auth timestamp skewed by %ds", diff)
	}

	mac := hmac.New(sha256.New, c.cfg.Secret)
	mac.Write([]byte("zeroban rathole auth v1:"))
	mac.Write(raw[0:12])
	expected := mac.Sum(nil)

	if !hmac.Equal(raw[12:44], expected) {
		return ErrAuthFailed
	}
	return nil
}

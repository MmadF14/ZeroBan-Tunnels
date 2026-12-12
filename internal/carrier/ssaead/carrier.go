package ssaead

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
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

	"golang.org/x/crypto/hkdf"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
)

const (
	saltSize        = 32
	tagSize         = 16
	maxChunkPayload = 65535
	recvQueueSize   = 512
	pingInterval    = 15 * time.Second
	pingTimeout     = 35 * time.Second
)

var (
	ErrClosed        = errors.New("ssaead: carrier closed")
	ErrChunkTooLarge = errors.New("ssaead: chunk payload exceeds maximum size")
	ErrBadChunk      = errors.New("ssaead: invalid chunk or authentication failed")
)

// Config holds configuration parameters for the Shadowsocks AEAD carrier.
type Config struct {
	TunnelName      string
	Role            config.Role
	IranAddr        string
	Port            int
	Secret          []byte
	Profile         string // "forward" or empty (reverse)
	ListenAddr      string
	RateLimitWindow time.Duration
}

// Carrier implements the obfuscated Shadowsocks AEAD transport over TCP.
type Carrier struct {
	cfg Config
	log *slog.Logger
	rl  *logging.RateLimited

	counters  carrier.AtomicCounters
	state     atomic.Pointer[carrier.State]
	recvQueue chan []byte

	mu         sync.Mutex
	activeConn net.Conn
	activeSend chan []byte
	isServer   bool

	ctx       context.Context
	cancel    context.CancelFunc
	closeOnce sync.Once
}

// New creates a new Shadowsocks AEAD carrier instance.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("ssaead: tunnel name is required")
	}
	if len(cfg.Secret) != config.SecretSize {
		return nil, fmt.Errorf("ssaead: secret must be %d bytes, got %d", config.SecretSize, len(cfg.Secret))
	}
	if cfg.Port < 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("ssaead: invalid port %d", cfg.Port)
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

	ctx, cancel := context.WithCancel(context.Background())
	c := &Carrier{
		cfg:       cfg,
		log:       tunnelLog,
		rl:        logging.NewRateLimited(tunnelLog, cfg.RateLimitWindow),
		recvQueue: make(chan []byte, recvQueueSize),
		isServer:  isServer,
		ctx:       ctx,
		cancel:    cancel,
	}

	initState := carrier.StateDown
	c.state.Store(&initState)

	return c, nil
}

// Start begins the carrier background network loop.
func (c *Carrier) Start(ctx context.Context) error {
	c.mu.Lock()
	c.ctx, c.cancel = context.WithCancel(ctx)
	c.mu.Unlock()

	if c.isServer {
		go c.serverLoop()
	} else {
		go c.clientLoop()
	}
	return nil
}

// State returns the operational status of the carrier.
func (c *Carrier) State() carrier.State {
	if s := c.state.Load(); s != nil {
		return *s
	}
	return carrier.StateDown
}

func (c *Carrier) setState(s carrier.State) {
	c.state.Store(&s)
}

// Counters returns a snapshot of carrier metrics.
func (c *Carrier) Counters() carrier.Counters {
	return c.counters.Snapshot()
}

// Send sends one packet through the carrier.
func (c *Carrier) Send(pkt []byte) error {
	c.mu.Lock()
	ch := c.activeSend
	c.mu.Unlock()

	if ch == nil || c.State() != carrier.StateUp {
		c.counters.IncQueueDrop()
		return errors.New("ssaead: carrier not connected")
	}

	select {
	case ch <- pkt:
		c.counters.AddTx(1, uint64(len(pkt)))
		return nil
	default:
		c.counters.IncQueueDrop()
		return errors.New("ssaead: send queue full")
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

// Close gracefully terminates the carrier.
func (c *Carrier) Close() error {
	c.closeOnce.Do(func() {
		c.cancel()
		c.mu.Lock()
		if c.activeConn != nil {
			_ = c.activeConn.Close()
		}
		c.mu.Unlock()
		c.setState(carrier.StateDown)
	})
	return nil
}

// --- Server Implementation ---

func (c *Carrier) serverLoop() {
	bind := c.cfg.ListenAddr
	if bind == "" {
		bind = "0.0.0.0"
	}
	addr := net.JoinHostPort(bind, fmt.Sprintf("%d", c.cfg.Port))

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		c.log.Error("ssaead server listen failed", "addr", addr, "err", err)
		c.counters.IncDialFail()
		return
	}
	defer ln.Close()

	c.log.Info("ssaead server listening", "addr", addr)

	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) || c.ctx.Err() != nil {
				return
			}
			continue
		}
		tuneSSTCPConn(conn)

		go c.handleServerConn(conn)
	}
}

func (c *Carrier) handleServerConn(conn net.Conn) {
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))

	// 1. Read Client Salt (32B)
	var clientSalt [saltSize]byte
	if _, err := io.ReadFull(conn, clientSalt[:]); err != nil {
		c.counters.IncAuthFail()
		_ = conn.Close()
		return
	}

	// 2. Generate and Send Server Salt (32B)
	var serverSalt [saltSize]byte
	if _, err := rand.Read(serverSalt[:]); err != nil {
		_ = conn.Close()
		return
	}
	if _, err := conn.Write(serverSalt[:]); err != nil {
		_ = conn.Close()
		return
	}

	_ = conn.SetDeadline(time.Time{})

	// 3. Derive Subkeys
	// Server reads what client writes -> uses clientSalt
	recvAEAD, err := deriveAEAD(c.cfg.Secret, clientSalt[:])
	if err != nil {
		_ = conn.Close()
		return
	}
	// Server writes to client -> uses serverSalt
	sendAEAD, err := deriveAEAD(c.cfg.Secret, serverSalt[:])
	if err != nil {
		_ = conn.Close()
		return
	}

	c.runSession(conn, sendAEAD, recvAEAD)
}

// --- Client Implementation ---

func (c *Carrier) clientLoop() {
	backoff := 1 * time.Second

	for {
		select {
		case <-c.ctx.Done():
			return
		default:
		}

		c.setState(carrier.StateConnecting)
		conn, err := c.dial()
		if err != nil {
			c.counters.IncDialFail()
			c.log.Debug("ssaead dial failed, retrying", "err", err, "backoff", backoff)
			time.Sleep(backoff)
			if backoff < 10*time.Second {
				backoff *= 2
			}
			continue
		}

		backoff = 1 * time.Second
		c.handleClientConn(conn)
	}
}

func tuneSSTCPConn(conn net.Conn) {
	if tcpConn, ok := conn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(20 * time.Second)
		_ = tcpConn.SetReadBuffer(4 * 1024 * 1024)
		_ = tcpConn.SetWriteBuffer(4 * 1024 * 1024)
	}
}

func (c *Carrier) dial() (net.Conn, error) {
	targetHost := c.cfg.IranAddr
	targetPort := c.cfg.Port
	addr := net.JoinHostPort(targetHost, fmt.Sprintf("%d", targetPort))

	dialer := &net.Dialer{Timeout: 5 * time.Second}
	conn, err := dialer.DialContext(c.ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	tuneSSTCPConn(conn)
	return conn, nil
}

func (c *Carrier) handleClientConn(conn net.Conn) {
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))

	// 1. Generate and Send Client Salt (32B)
	var clientSalt [saltSize]byte
	if _, err := rand.Read(clientSalt[:]); err != nil {
		_ = conn.Close()
		return
	}
	if _, err := conn.Write(clientSalt[:]); err != nil {
		_ = conn.Close()
		return
	}

	// 2. Read Server Salt (32B)
	var serverSalt [saltSize]byte
	if _, err := io.ReadFull(conn, serverSalt[:]); err != nil {
		c.counters.IncDialFail()
		_ = conn.Close()
		return
	}

	_ = conn.SetDeadline(time.Time{})

	// 3. Derive Subkeys
	// Client writes to server -> uses clientSalt
	sendAEAD, err := deriveAEAD(c.cfg.Secret, clientSalt[:])
	if err != nil {
		_ = conn.Close()
		return
	}
	// Client reads what server writes -> uses serverSalt
	recvAEAD, err := deriveAEAD(c.cfg.Secret, serverSalt[:])
	if err != nil {
		_ = conn.Close()
		return
	}

	c.runSession(conn, sendAEAD, recvAEAD)
}

// --- Session Pumping & Shadowsocks AEAD Framing ---

func (c *Carrier) runSession(conn net.Conn, sendAEAD, recvAEAD cipher.AEAD) {
	sendQueue := make(chan []byte, recvQueueSize)

	c.mu.Lock()
	if c.activeConn != nil {
		_ = c.activeConn.Close()
	}
	c.activeConn = conn
	c.activeSend = sendQueue
	c.mu.Unlock()

	c.setState(carrier.StateUp)
	c.log.Info("ssaead session established", "remote", conn.RemoteAddr().String())

	sessionCtx, sessionCancel := context.WithCancel(c.ctx)
	defer sessionCancel()

	var sendNonce atomic.Uint64
	var recvNonce atomic.Uint64

	var wg sync.WaitGroup
	wg.Add(3)

	// Keepalive ping loop
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(pingInterval)
		defer ticker.Stop()

		for {
			select {
			case <-sessionCtx.Done():
				return
			case <-ticker.C:
				_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				err := writeChunk(conn, sendAEAD, &sendNonce, []byte{0x00}) // 1-byte keepalive
				_ = conn.SetWriteDeadline(time.Time{})
				if err != nil {
					sessionCancel()
					return
				}
			}
		}
	}()

	// Write pump
	go func() {
		defer wg.Done()
		for {
			select {
			case <-sessionCtx.Done():
				return
			case pkt, ok := <-sendQueue:
				if !ok {
					return
				}
				// Write data frame: 0x01 prefix + IP packet
				frame := make([]byte, 1+len(pkt))
				frame[0] = 0x01
				copy(frame[1:], pkt)

				_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				err := writeChunk(conn, sendAEAD, &sendNonce, frame)
				_ = conn.SetWriteDeadline(time.Time{})
				if err != nil {
					sessionCancel()
					return
				}
			}
		}
	}()

	// Read pump
	go func() {
		defer wg.Done()
		defer sessionCancel()

		for {
			if sessionCtx.Err() != nil {
				return
			}

			_ = conn.SetReadDeadline(time.Now().Add(pingTimeout))
			payload, err := readChunk(conn, recvAEAD, &recvNonce)
			_ = conn.SetReadDeadline(time.Time{})
			if err != nil {
				if !errors.Is(err, io.EOF) && sessionCtx.Err() == nil {
					c.counters.IncDecryptFail()
				}
				return
			}

			if len(payload) == 0 {
				continue
			}

			msgType := payload[0]
			if msgType == 0x00 {
				// Keepalive ping
				continue
			}

			// Data packet
			pkt := payload[1:]
			c.counters.AddRx(1, uint64(len(pkt)))

			select {
			case c.recvQueue <- pkt:
			default:
				c.counters.IncQueueDrop()
			}
		}
	}()

	wg.Wait()
	_ = conn.Close()

	c.mu.Lock()
	if c.activeConn == conn {
		c.activeConn = nil
		c.activeSend = nil
	}
	c.mu.Unlock()

	c.setState(carrier.StateConnecting)
	c.log.Info("ssaead session ended", "remote", conn.RemoteAddr().String())
}

// --- Shadowsocks AEAD Chunk Protocol ---

func deriveAEAD(secret, salt []byte) (cipher.AEAD, error) {
	r := hkdf.New(sha256.New, secret, salt, []byte("ss-subkey"))
	subKey := make([]byte, 32)
	if _, err := io.ReadFull(r, subKey); err != nil {
		return nil, fmt.Errorf("hkdf subkey: %w", err)
	}

	block, err := aes.NewCipher(subKey)
	if err != nil {
		return nil, fmt.Errorf("aes cipher: %w", err)
	}
	return cipher.NewGCM(block)
}

func makeNonce(counter uint64) [12]byte {
	var n [12]byte
	binary.LittleEndian.PutUint64(n[0:8], counter)
	return n
}

func writeChunk(w io.Writer, aead cipher.AEAD, nonceCounter *atomic.Uint64, payload []byte) error {
	pLen := len(payload)
	if pLen > maxChunkPayload {
		return ErrChunkTooLarge
	}

	// 1. Length Chunk: [2B length][16B tag]
	var lenBuf [2]byte
	binary.BigEndian.PutUint16(lenBuf[:], uint16(pLen))

	n1 := makeNonce(nonceCounter.Add(1) - 1)
	sealedLen := aead.Seal(nil, n1[:], lenBuf[:], nil)

	// 2. Payload Chunk: [payload][16B tag]
	n2 := makeNonce(nonceCounter.Add(1) - 1)
	sealedPayload := aead.Seal(nil, n2[:], payload, nil)

	out := append(sealedLen, sealedPayload...)
	_, err := w.Write(out)
	return err
}

func readChunk(r io.Reader, aead cipher.AEAD, nonceCounter *atomic.Uint64) ([]byte, error) {
	// 1. Read sealed length: 2 + 16 = 18 bytes
	var sealedLen [2 + tagSize]byte
	if _, err := io.ReadFull(r, sealedLen[:]); err != nil {
		return nil, err
	}

	n1 := makeNonce(nonceCounter.Add(1) - 1)
	plainLen, err := aead.Open(nil, n1[:], sealedLen[:], nil)
	if err != nil {
		return nil, ErrBadChunk
	}

	pLen := int(binary.BigEndian.Uint16(plainLen))
	if pLen > maxChunkPayload {
		return nil, ErrChunkTooLarge
	}

	// 2. Read sealed payload: pLen + 16 bytes
	sealedPayload := make([]byte, pLen+tagSize)
	if _, err := io.ReadFull(r, sealedPayload); err != nil {
		return nil, err
	}

	n2 := makeNonce(nonceCounter.Add(1) - 1)
	plainPayload, err := aead.Open(nil, n2[:], sealedPayload, nil)
	if err != nil {
		return nil, ErrBadChunk
	}

	return plainPayload, nil
}

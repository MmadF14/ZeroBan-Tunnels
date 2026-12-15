package wscdn

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/carrier/decoy"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/crypto"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
)

const (
	authFrameSize   = 44 // 4B streamID + 8B timestamp + 32B HMAC = 44 bytes
	defaultAuthTime = 5 * time.Second
	maxClockSkew    = 60 * time.Second
	pingInterval    = 15 * time.Second
	pongTimeout     = 35 * time.Second
	recvQueueSize   = 4096
)

var (
	wscdnSessionID = []byte("zeroban-wscdn-16") // 16 bytes session ID for deterministic derivation

	ErrAuthFailed = errors.New("wscdn: authentication failed")
	ErrClosed     = errors.New("wscdn: carrier closed")
)

// Config holds settings for a wscdn Carrier.
type Config struct {
	TunnelName      string
	Role            config.Role
	IranAddr        string
	Port            int
	Secret          []byte
	SNI             string
	Profile         string // "cdn" / "forward" or empty (reverse)
	Path            string
	UseTLS          bool
	InsecureTLS     bool
	ListenAddr      string
	DecoyAddr       string
	RateLimitWindow time.Duration
}

// Carrier implements the WebSocket + CDN transport.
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

// New creates a new WebSocket + CDN carrier instance.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("wscdn: tunnel name is required")
	}
	if len(cfg.Secret) != config.SecretSize {
		return nil, fmt.Errorf("wscdn: secret must be %d bytes, got %d", config.SecretSize, len(cfg.Secret))
	}
	if cfg.Port < 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("wscdn: invalid port %d", cfg.Port)
	}

	if cfg.Path == "" {
		cfg.Path = "/zb-ws"
	}
	if cfg.RateLimitWindow <= 0 {
		cfg.RateLimitWindow = 5 * time.Second
	}

	if log == nil {
		log = slog.Default()
	}
	tunnelLog := log.With(logging.KeyTunnel, cfg.TunnelName)

	p := strings.ToLower(cfg.Profile)
	isForward := strings.Contains(p, "forward") || strings.Contains(p, "direct") || strings.Contains(p, "cdn")

	// Determine if this instance acts as Server or Client
	isServer := false
	if cfg.Role == config.RoleIran {
		isServer = !isForward // Default reverse: Iran is server. In forward mode: Iran is client.
	} else {
		isServer = isForward // Default reverse: Kharej is client. In forward mode: Kharej is server.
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

// Start initiates the carrier background loop.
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
		return errors.New("wscdn: carrier not connected")
	}

	// Copy packet so caller buffer reuse never corrupts queued frames.
	cp := make([]byte, len(pkt))
	copy(cp, pkt)

	select {
	case ch <- cp:
		c.counters.AddTx(1, uint64(len(pkt)))
		return nil
	default:
		c.counters.IncQueueDrop()
		return errors.New("wscdn: send queue full")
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

	var ln net.Listener
	var err error

	rawLn, err := net.Listen("tcp", addr)
	if err != nil {
		c.log.Error("wscdn server listen failed", "addr", addr, "err", err)
		c.counters.IncDialFail()
		return
	}
	ln = &wsNoDelayListener{Listener: rawLn}

	if c.cfg.UseTLS {
		cert, certErr := generateSelfSignedCert()
		if certErr != nil {
			_ = ln.Close()
			c.log.Error("failed to generate TLS certificate", "err", certErr)
			return
		}
		tlsCfg := &tls.Config{
			Certificates: []tls.Certificate{cert},
			MinVersion:   tls.VersionTLS13,
		}
		ln = tls.NewListener(ln, tlsCfg)
	}
	defer ln.Close()

	c.log.Info("wscdn server listening", "addr", addr, "tls", c.cfg.UseTLS, "path", c.cfg.Path)

	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) || c.ctx.Err() != nil {
				return
			}
			c.log.Warn("wscdn accept error", "err", err)
			continue
		}

		go c.handleServerConn(conn)
	}
}

func (c *Carrier) handleServerConn(conn net.Conn) {
	// 1. WebSocket Upgrade Handshake
	upgraded, req, err := ServerHandshakeReq(conn, c.cfg.Path, defaultAuthTime)
	if err != nil || !upgraded {
		c.counters.IncDecoyServed()
		c.serveDecoy(conn, req)
		return
	}

	// 2. Read Auth Frame from client
	_ = conn.SetDeadline(time.Now().Add(defaultAuthTime))
	opcode, payload, err := ReadFrame(conn)
	_ = conn.SetDeadline(time.Time{})
	if err != nil || opcode != OpcodeBinary {
		c.counters.IncAuthFail()
		_ = conn.Close()
		return
	}

	if err := c.verifyAuth(payload); err != nil {
		c.counters.IncAuthFail()
		c.log.Warn("wscdn server auth verification failed", "err", err)
		_ = conn.Close()
		return
	}

	// 3. Derive directional AEAD keys
	cipherAlg := crypto.DefaultCipher()
	var encDir, decDir crypto.Direction
	if c.cfg.Role == config.RoleIran {
		encDir = crypto.IranToKharej
		decDir = crypto.KharejToIran
	} else {
		encDir = crypto.KharejToIran
		decDir = crypto.IranToKharej
	}

	encKey, err := crypto.DeriveKey(c.cfg.Secret, wscdnSessionID, encDir)
	if err != nil {
		c.log.Error("wscdn derive enc key error", "err", err)
		_ = conn.Close()
		return
	}
	decKey, err := crypto.DeriveKey(c.cfg.Secret, wscdnSessionID, decDir)
	if err != nil {
		c.log.Error("wscdn derive dec key error", "err", err)
		_ = conn.Close()
		return
	}

	sealerAEAD, err := crypto.NewAEAD(cipherAlg, encKey)
	if err != nil {
		_ = conn.Close()
		return
	}
	openerAEAD, err := crypto.NewAEAD(cipherAlg, decKey)
	if err != nil {
		_ = conn.Close()
		return
	}

	c.runSession(conn, crypto.NewSealer(sealerAEAD), crypto.NewOpener(openerAEAD), false)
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
			c.log.Debug("wscdn dial failed, retrying", "err", err, "backoff", backoff)
			time.Sleep(backoff)
			if backoff < 10*time.Second {
				backoff *= 2
			}
			continue
		}

		backoff = 1 * time.Second

		// Derive directional AEAD keys
		cipherAlg := crypto.DefaultCipher()
		var encDir, decDir crypto.Direction
		if c.cfg.Role == config.RoleIran {
			encDir = crypto.IranToKharej
			decDir = crypto.KharejToIran
		} else {
			encDir = crypto.KharejToIran
			decDir = crypto.IranToKharej
		}

		encKey, err := crypto.DeriveKey(c.cfg.Secret, wscdnSessionID, encDir)
		if err != nil {
			_ = conn.Close()
			continue
		}
		decKey, err := crypto.DeriveKey(c.cfg.Secret, wscdnSessionID, decDir)
		if err != nil {
			_ = conn.Close()
			continue
		}

		sealerAEAD, err := crypto.NewAEAD(cipherAlg, encKey)
		if err != nil {
			_ = conn.Close()
			continue
		}
		openerAEAD, err := crypto.NewAEAD(cipherAlg, decKey)
		if err != nil {
			_ = conn.Close()
			continue
		}

		c.runSession(conn, crypto.NewSealer(sealerAEAD), crypto.NewOpener(openerAEAD), true)
	}
}

type wsNoDelayListener struct {
	net.Listener
}

func (l *wsNoDelayListener) Accept() (net.Conn, error) {
	conn, err := l.Listener.Accept()
	if err != nil {
		return nil, err
	}
	tuneWSTCPConn(conn)
	return conn, nil
}

func tuneWSTCPConn(conn net.Conn) {
	if tcpConn, ok := conn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(20 * time.Second)
		// Do NOT set fixed SO_RCVBUF/SO_SNDBUF on TCP sockets: doing so disables
		// Linux kernel TCP Dynamic Receive Window Auto-Tuning (DRS + BBR).
	}
}

func (c *Carrier) dial() (net.Conn, error) {
	targetHost := c.cfg.IranAddr
	targetPort := c.cfg.Port
	addr := net.JoinHostPort(targetHost, fmt.Sprintf("%d", targetPort))
	hostHeader := c.cfg.SNI
	if hostHeader == "" {
		hostHeader = targetHost
	}

	dialer := &net.Dialer{Timeout: 5 * time.Second}
	rawConn, err := dialer.DialContext(c.ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("tcp dial %s: %w", addr, err)
	}
	tuneWSTCPConn(rawConn)

	conn := rawConn
	if c.cfg.UseTLS {
		tlsCfg := &tls.Config{
			ServerName:         hostHeader,
			InsecureSkipVerify: true,
		}
		tlsConn := tls.Client(rawConn, tlsCfg)
		_ = tlsConn.SetDeadline(time.Now().Add(5 * time.Second))
		if err := tlsConn.HandshakeContext(c.ctx); err != nil {
			_ = rawConn.Close()
			return nil, fmt.Errorf("tls handshake %s: %w", addr, err)
		}
		_ = tlsConn.SetDeadline(time.Time{})
		conn = tlsConn
	}

	// Client WebSocket Handshake
	if err := ClientHandshake(conn, hostHeader, c.cfg.Path, defaultAuthTime); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("ws handshake: %w", err)
	}

	// Send Auth Frame
	authPayload := c.createAuth(1)
	if err := WriteFrame(conn, OpcodeBinary, authPayload, true); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("send auth frame: %w", err)
	}

	return conn, nil
}

// --- Session Pumping & Framing ---

func (c *Carrier) runSession(conn net.Conn, sealer *crypto.Sealer, opener *crypto.Opener, isClient bool) {
	sendQueue := make(chan []byte, recvQueueSize)

	c.mu.Lock()
	if c.activeConn != nil {
		_ = c.activeConn.Close()
	}
	c.activeConn = conn
	c.activeSend = sendQueue
	c.mu.Unlock()

	c.setState(carrier.StateUp)
	c.log.Info("wscdn carrier session established", "remote", conn.RemoteAddr().String(), "isClient", isClient)

	sessionCtx, sessionCancel := context.WithCancel(c.ctx)
	defer sessionCancel()

	var wg sync.WaitGroup
	var writeMu sync.Mutex
	bw := bufio.NewWriterSize(conn, 64*1024)
	br := bufio.NewReaderSize(conn, 64*1024)
	wg.Add(3)

	writeCtrlFrame := func(op byte, payload []byte) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
		err := WriteFrame(bw, op, payload, isClient)
		if err == nil {
			err = bw.Flush()
		}
		_ = conn.SetWriteDeadline(time.Time{})
		return err
	}

	// Ping keepalive loop
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(pingInterval)
		defer ticker.Stop()

		for {
			select {
			case <-sessionCtx.Done():
				return
			case <-ticker.C:
				if err := writeCtrlFrame(OpcodePing, []byte("zb-ping")); err != nil {
					sessionCancel()
					return
				}
			}
		}
	}()

	// Write pump (batched with bufio.Writer under writeMu for high TLS 1.3 throughput)
	go func() {
		defer wg.Done()
		var frameBuf []byte
		for {
			select {
			case <-sessionCtx.Done():
				return
			case pkt, ok := <-sendQueue:
				if !ok {
					return
				}
				writeMu.Lock()
				_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
				batchBytes := 0
				writeErr := error(nil)

				for {
					seq, sealed, err := sealer.Seal(nil, pkt, nil)
					if err != nil {
						c.log.Error("wscdn seal error", "err", err)
					} else {
						need := 8 + len(sealed)
						if cap(frameBuf) < need {
							frameBuf = make([]byte, need)
						}
						framePayload := frameBuf[:need]
						binary.BigEndian.PutUint64(framePayload[0:8], seq)
						copy(framePayload[8:], sealed)

						if err := WriteFrame(bw, OpcodeBinary, framePayload, isClient); err != nil {
							writeErr = err
							break
						}
						batchBytes += need
					}

					// Drain any immediately queued packets into the same TLS record flush (up to 32KB)
					if batchBytes >= 32*1024 {
						break
					}
					select {
					case nextPkt, more := <-sendQueue:
						if !more {
							writeErr = io.EOF
							break
						}
						pkt = nextPkt
						continue
					default:
					}
					break
				}

				if writeErr == nil {
					writeErr = bw.Flush()
				}
				_ = conn.SetWriteDeadline(time.Time{})
				writeMu.Unlock()

				if writeErr != nil {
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

			_ = conn.SetReadDeadline(time.Now().Add(pongTimeout))
			opcode, payload, err := ReadFrame(br)
			_ = conn.SetReadDeadline(time.Time{})
			if err != nil {
				if !errors.Is(err, io.EOF) && sessionCtx.Err() == nil {
					c.log.Debug("wscdn read frame error", "err", err)
				}
				return
			}

			switch opcode {
			case OpcodePing:
				_ = writeCtrlFrame(OpcodePong, payload)
			case OpcodePong:
				// Keepalive confirmed
			case OpcodeClose:
				return
			case OpcodeBinary:
				if len(payload) < 8+crypto.Overhead {
					c.counters.IncShortPacket()
					continue
				}

				seq := binary.BigEndian.Uint64(payload[0:8])
				ciphertext := payload[8:]

				plain, err := opener.Open(nil, seq, ciphertext, nil)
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
	_ = conn.Close()

	c.mu.Lock()
	if c.activeConn == conn {
		c.activeConn = nil
		c.activeSend = nil
	}
	c.mu.Unlock()

	c.setState(carrier.StateConnecting)
	c.log.Info("wscdn carrier session ended", "remote", conn.RemoteAddr().String())
}

// --- Auth Helpers ---

func (c *Carrier) createAuth(streamID uint32) []byte {
	buf := make([]byte, authFrameSize)
	binary.BigEndian.PutUint32(buf[0:4], streamID)
	ts := time.Now().Unix()
	binary.BigEndian.PutUint64(buf[4:12], uint64(ts))

	mac := hmac.New(sha256.New, c.cfg.Secret)
	mac.Write([]byte("zeroban ws-cdn auth v1:"))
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
	mac.Write([]byte("zeroban ws-cdn auth v1:"))
	mac.Write(raw[0:12])
	expected := mac.Sum(nil)

	if !hmac.Equal(raw[12:44], expected) {
		return ErrAuthFailed
	}
	return nil
}

func (c *Carrier) serveDecoy(conn net.Conn, req *http.Request) {
	decoy.ServeHTTP(conn, req, c.cfg.DecoyAddr)
}

func generateSelfSignedCert() (tls.Certificate, error) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return tls.Certificate{}, err
	}

	template := x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject: pkix.Name{
			Organization: []string{"Cloudflare Origin Certificate"},
			CommonName:   "cloudflare-origin",
		},
		NotBefore:             time.Now().Add(-1 * time.Hour),
		NotAfter:              time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:              x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
	}

	derBytes, err := x509.CreateCertificate(rand.Reader, &template, &template, &priv.PublicKey, priv)
	if err != nil {
		return tls.Certificate{}, err
	}

	return tls.Certificate{
		Certificate: [][]byte{derBytes},
		PrivateKey:  priv,
	}, nil
}

package tlsrev

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	utls "github.com/refraction-networking/utls"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
)

// Default configuration constants.
const (
	defaultStreamCount     = 6
	defaultDialTimeout     = 5 * time.Second
	defaultRateLimitWindow = 5 * time.Second
	defaultRecvQueueSize   = 512
	defaultMinRotate       = 8 * time.Minute
	defaultMaxRotate       = 25 * time.Minute
)

// Config holds settings for a tlsrev Carrier.
type Config struct {
	TunnelName      string
	Role            config.Role
	IranAddr        string
	Port            int
	Secret          []byte
	SNI             string
	StreamCount     int
	AuthTimeout     time.Duration
	RateLimitWindow time.Duration
	ListenAddr      string // Optional override: default "0.0.0.0"
	Profile         string // "direct"/"forward" (Kharej is server, Iran is client) or empty/"reverse" (Iran is server, Kharej is client)
	MinRotate       time.Duration
	MaxRotate       time.Duration
	DecoyAddr       string // Optional local HTTP/decoy target address to proxy failed auth, e.g. "127.0.0.1:80"
}

// Carrier implements the tls-rev transport: reverse TCP over TLS 1.3 with a stream pool.
type Carrier struct {
	cfg Config
	log *slog.Logger
	rl  *logging.RateLimited

	pool         *streamPool
	counters     carrier.AtomicCounters
	state        atomic.Pointer[carrier.State]
	recvQueue    chan []byte
	nextStreamID atomic.Uint32

	listener   net.Listener
	isServer   bool
	closeChan  chan struct{}
	closed     atomic.Bool
	wg         sync.WaitGroup
	ctx        context.Context
	cancelFunc context.CancelFunc
}

// New creates a new tlsrev carrier.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("tlsrev: tunnel name cannot be empty")
	}
	if cfg.Role != config.RoleIran && cfg.Role != config.RoleKharej {
		return nil, fmt.Errorf("tlsrev: invalid role %q", cfg.Role)
	}
	if len(cfg.Secret) != config.SecretSize {
		return nil, fmt.Errorf("tlsrev: secret must be %d bytes, got %d", config.SecretSize, len(cfg.Secret))
	}
	if cfg.Port < 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("tlsrev: invalid port %d", cfg.Port)
	}
	if cfg.StreamCount <= 0 {
		cfg.StreamCount = defaultStreamCount
	}
	if cfg.AuthTimeout <= 0 {
		cfg.AuthTimeout = authTimeout
	}
	if cfg.RateLimitWindow <= 0 {
		cfg.RateLimitWindow = defaultRateLimitWindow
	}
	if cfg.MinRotate <= 0 {
		cfg.MinRotate = defaultMinRotate
	}
	if cfg.MaxRotate <= 0 {
		cfg.MaxRotate = defaultMaxRotate
	}
	if cfg.MaxRotate < cfg.MinRotate {
		cfg.MaxRotate = cfg.MinRotate
	}
	if cfg.SNI == "" {
		cfg.SNI = "www.microsoft.com"
	}

	if log == nil {
		log = slog.Default()
	}
	tunnelLog := log.With(logging.KeyTunnel, cfg.TunnelName)

	p := strings.ToLower(cfg.Profile)
	isForward := strings.Contains(p, "forward") || strings.Contains(p, "direct")
	isServer := false
	if cfg.Role == config.RoleIran {
		isServer = !isForward // Default reverse: Iran is server. In direct mode: Iran is client.
	} else {
		isServer = isForward // Default reverse: Kharej is client. In direct mode: Kharej is server.
	}

	c := &Carrier{
		cfg:       cfg,
		log:       tunnelLog,
		rl:        logging.NewRateLimited(tunnelLog, cfg.RateLimitWindow),
		recvQueue: make(chan []byte, defaultRecvQueueSize),
		closeChan: make(chan struct{}),
		isServer:  isServer,
	}
	c.nextStreamID.Store(uint32(cfg.StreamCount))
	c.pool = newStreamPool(c.onStreamDead)

	initState := carrier.StateDown
	c.state.Store(&initState)

	return c, nil
}

func (c *Carrier) onStreamRotated(id uint32) {
	c.counters.IncStreamRotated()
	c.pool.remove(id)
	c.updateState()
	c.log.Info("peer rotated stream retired", "stream_id", id)
}

func (c *Carrier) onStreamDead(id uint32) {
	c.counters.IncStreamDead()
	c.pool.remove(id)
	c.updateState()

	// On client (dialing side), spawn worker to replace dead stream
	if !c.isServer && !c.closed.Load() {
		c.wg.Add(1)
		go func() {
			defer c.wg.Done()
			c.dialStreamWithBackoff(c.ctx, id)
		}()
	}
}

func (c *Carrier) updateState() {
	count := c.pool.healthyCount()
	if count > 0 {
		if c.State() != carrier.StateUp {
			c.setState(carrier.StateUp)
			c.log.Info("carrier state up", "healthy_streams", count)
		}
	} else {
		if c.State() == carrier.StateUp {
			c.setState(carrier.StateDown)
			c.log.Warn("carrier state down: no healthy streams")
		}
	}
}

func (c *Carrier) setState(s carrier.State) {
	c.state.Store(&s)
}

// Start brings up the carrier.
func (c *Carrier) Start(ctx context.Context) error {
	if c.closed.Load() {
		return carrier.ErrClosed
	}

	c.ctx, c.cancelFunc = context.WithCancel(ctx)
	connecting := carrier.StateConnecting
	c.state.Store(&connecting)

	if c.isServer {
		return c.startServer()
	}
	return c.startClient()
}

// startServer sets up the TLS 1.3 listener on Iran.
func (c *Carrier) startServer() error {
	cert, err := GenerateSelfSignedCert(c.cfg.SNI)
	if err != nil {
		return fmt.Errorf("generate cert: %w", err)
	}

	tlsConfig := &tls.Config{
		Certificates: []tls.Certificate{cert},
		MinVersion:   tls.VersionTLS13,
		MaxVersion:   tls.VersionTLS13,
	}

	listenHost := c.cfg.ListenAddr
	if listenHost == "" {
		listenHost = "0.0.0.0"
	}
	addr := net.JoinHostPort(listenHost, fmt.Sprintf("%d", c.cfg.Port))

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		c.setState(carrier.StateDown)
		return fmt.Errorf("listen tcp %s: %w", addr, err)
	}
	c.listener = tls.NewListener(&tcpNoDelayListener{Listener: ln}, tlsConfig)

	c.wg.Add(1)
	go c.acceptLoop()

	return nil
}

type tcpNoDelayListener struct {
	net.Listener
}

func (l *tcpNoDelayListener) Accept() (net.Conn, error) {
	conn, err := l.Listener.Accept()
	if err != nil {
		return nil, err
	}
	tuneTCPConn(conn)
	return conn, nil
}

func tuneTCPConn(conn net.Conn) {
	if tcpConn, ok := conn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(20 * time.Second)
		_ = tcpConn.SetReadBuffer(4 * 1024 * 1024)
		_ = tcpConn.SetWriteBuffer(4 * 1024 * 1024)
	}
}

func (c *Carrier) acceptLoop() {
	defer c.wg.Done()

	for {
		conn, err := c.listener.Accept()
		if err != nil {
			if c.closed.Load() {
				return
			}
			c.rl.Log(slog.LevelWarn, "accept_error", "tls accept error", logging.KeyReason, err.Error())
			continue
		}

		c.wg.Add(1)
		go func(rawConn net.Conn) {
			defer c.wg.Done()
			c.handleIncomingStream(rawConn)
		}(conn)
	}
}

func (c *Carrier) handleIncomingStream(conn net.Conn) {
	// Set deadline for receiving auth frame
	_ = conn.SetReadDeadline(time.Now().Add(c.cfg.AuthTimeout))

	authBuf := make([]byte, authFrameSize)
	nRead, _ := io.ReadFull(conn, authBuf)
	if nRead < authFrameSize {
		c.counters.IncAuthFail()
		c.counters.IncDecoyServed()
		c.rl.Log(slog.LevelWarn, "auth_timeout", "auth frame missing/timeout, serving decoy",
			logging.KeyPeer, conn.RemoteAddr().String())
		serveDecoy(conn, authBuf[:nRead], c.cfg.DecoyAddr)
		return
	}

	streamID, err := verifyAuthFrame(c.cfg.Secret, authBuf, time.Now())
	if err != nil {
		c.counters.IncAuthFail()
		c.counters.IncDecoyServed()
		c.rl.Log(slog.LevelWarn, "auth_invalid", "auth frame invalid, serving decoy",
			logging.KeyPeer, conn.RemoteAddr().String(), logging.KeyReason, err.Error())
		serveDecoy(conn, authBuf, c.cfg.DecoyAddr)
		return
	}

	// Reset deadline for normal operation
	_ = conn.SetReadDeadline(time.Time{})

	// Authentication succeeded! Register stream into pool.
	s := newStream(streamID, conn, c.recvQueue, c.onStreamDead, c.onStreamRotated)
	c.pool.add(s)
	s.Start()
	c.updateState()
	c.log.Info("accepted authenticated stream", "stream_id", streamID, logging.KeyPeer, conn.RemoteAddr().String())
}

// startClient connects N streams with uTLS Chrome fingerprint.
func (c *Carrier) startClient() error {
	for i := 0; i < c.cfg.StreamCount; i++ {
		streamID := uint32(i + 1)
		c.wg.Add(1)
		go func(id uint32) {
			defer c.wg.Done()
			c.dialStreamWithBackoff(c.ctx, id)
		}(streamID)
	}
	return nil
}

func (c *Carrier) dialStreamWithBackoff(ctx context.Context, streamID uint32) {
	backoff := 500 * time.Millisecond
	maxBackoff := 8 * time.Second

	targetAddr := net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", c.cfg.Port))

	for {
		if c.closed.Load() || ctx.Err() != nil {
			return
		}

		s, err := c.dialStream(ctx, targetAddr, streamID)
		if err == nil {
			c.pool.add(s)
			s.Start()
			c.updateState()
			c.scheduleStreamRotation(ctx, s)
			c.log.Info("established uTLS stream", "stream_id", streamID, "target", targetAddr)
			return
		}

		c.counters.IncDialFail()
		c.rl.Log(slog.LevelWarn, "dial_failed", "failed to dial tls stream",
			"stream_id", streamID, logging.KeyReason, err.Error())

		select {
		case <-c.closeChan:
			return
		case <-ctx.Done():
			return
		case <-time.After(backoff):
			backoff *= 2
			if backoff > maxBackoff {
				backoff = maxBackoff
			}
		}
	}
}

func (c *Carrier) dialStream(ctx context.Context, target string, streamID uint32) (*Stream, error) {
	dialer := &net.Dialer{Timeout: defaultDialTimeout}
	rawConn, err := dialer.DialContext(ctx, "tcp", target)
	if err != nil {
		return nil, fmt.Errorf("tcp dial: %w", err)
	}
	tuneTCPConn(rawConn)

	uconn := utls.UClient(rawConn, &utls.Config{
		ServerName:         c.cfg.SNI,
		InsecureSkipVerify: true,
		MinVersion:         utls.VersionTLS13,
		MaxVersion:         utls.VersionTLS13,
	}, utls.HelloChrome_Auto)

	if err := uconn.HandshakeContext(ctx); err != nil {
		_ = rawConn.Close()
		c.counters.IncHandshakeFail()
		return nil, fmt.Errorf("utls handshake: %w", err)
	}

	// Send auth frame immediately
	authFrame := createAuthFrame(c.cfg.Secret, streamID, time.Now())
	_ = uconn.SetWriteDeadline(time.Now().Add(authTimeout))
	if _, err := uconn.Write(authFrame); err != nil {
		_ = uconn.Close()
		return nil, fmt.Errorf("send auth frame: %w", err)
	}
	_ = uconn.SetWriteDeadline(time.Time{})

	return newStream(streamID, uconn, c.recvQueue, c.onStreamDead, c.onStreamRotated), nil
}

func (c *Carrier) randomRotateInterval() time.Duration {
	delta := c.cfg.MaxRotate - c.cfg.MinRotate
	if delta <= 0 {
		return c.cfg.MinRotate
	}
	n, err := rand.Int(rand.Reader, big.NewInt(int64(delta)))
	if err != nil {
		return c.cfg.MinRotate
	}
	return c.cfg.MinRotate + time.Duration(n.Int64())
}

func (c *Carrier) scheduleStreamRotation(ctx context.Context, s *Stream) {
	if c.isServer {
		return
	}
	interval := c.randomRotateInterval()
	c.wg.Add(1)
	go func() {
		defer c.wg.Done()
		timer := time.NewTimer(interval)
		defer timer.Stop()

		select {
		case <-c.closeChan:
			return
		case <-ctx.Done():
			return
		case <-s.closeChan:
			// Stream closed or died before rotation
			return
		case <-timer.C:
			if s.IsDead() || c.closed.Load() {
				return
			}
			c.rotateStream(ctx, s)
		}
	}()
}

func (c *Carrier) rotateStream(ctx context.Context, oldStream *Stream) {
	if c.closed.Load() || ctx.Err() != nil {
		return
	}

	targetAddr := net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", c.cfg.Port))
	newID := c.nextStreamID.Add(1)

	// Attempt to dial new stream (make-before-break)
	s, err := c.dialStream(ctx, targetAddr, newID)
	if err != nil {
		c.counters.IncDialFail()
		c.rl.Log(slog.LevelWarn, "rotate_dial_failed", "failed to dial replacement stream during rotation",
			"old_id", oldStream.ID(), "new_id", newID, logging.KeyReason, err.Error())
		// Retry rotation in a short backoff interval without killing old stream
		c.wg.Add(1)
		go func() {
			defer c.wg.Done()
			select {
			case <-c.closeChan:
				return
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
				if !oldStream.IsDead() && !c.closed.Load() {
					c.rotateStream(ctx, oldStream)
				}
			}
		}()
		return
	}

	// New stream is connected and authenticated!
	c.pool.add(s)
	s.Start()
	c.counters.IncStreamRotated()
	c.updateState()
	c.log.Info("rotated stream established (make-before-break)", "old_id", oldStream.ID(), "new_id", newID)

	// Schedule future rotation for new stream
	c.scheduleStreamRotation(ctx, s)

	// Remove old stream from selection pool so subsequent sends pick active streams
	c.pool.remove(oldStream.ID())

	// Allow brief drain grace period for old stream queues, then close
	drainGrace := 500 * time.Millisecond
	if c.cfg.MinRotate < drainGrace {
		drainGrace = c.cfg.MinRotate / 2
	}
	if drainGrace < 10*time.Millisecond {
		drainGrace = 10 * time.Millisecond
	}

	c.wg.Add(1)
	go func() {
		defer c.wg.Done()
		oldStream.sendRotateFrame()
		select {
		case <-c.closeChan:
		case <-time.After(drainGrace):
		}
		oldStream.CloseForRotation()
	}()
}

// Send transmits an L3 packet pinned to a stream based on 5-tuple hash.
func (c *Carrier) Send(pkt []byte) error {
	if c.closed.Load() {
		return carrier.ErrClosed
	}

	h := Hash5Tuple(pkt)
	s := c.pool.pick(h)
	if s == nil {
		c.counters.IncQueueDrop()
		return errors.New("tlsrev: no healthy streams available")
	}

	if err := s.Send(pkt); err != nil {
		c.counters.IncQueueDrop()
		return err
	}

	c.counters.AddTx(1, uint64(len(pkt)))
	return nil
}

// Recv retrieves the next L3 packet payload from the receive queue.
func (c *Carrier) Recv(buf []byte) (int, error) {
	select {
	case <-c.closeChan:
		return 0, carrier.ErrClosed
	case pkt, ok := <-c.recvQueue:
		if !ok {
			return 0, carrier.ErrClosed
		}
		if len(buf) < len(pkt) {
			c.counters.IncShortPacket()
			return 0, carrier.ErrBufferTooSmall
		}
		n := copy(buf, pkt)
		c.counters.AddRx(1, uint64(n))
		return n, nil
	}
}

// State returns current carrier operational state.
func (c *Carrier) State() carrier.State {
	s := c.state.Load()
	if s == nil {
		return carrier.StateDown
	}
	return *s
}

// Counters returns current snapshot of operational metrics.
func (c *Carrier) Counters() carrier.Counters {
	return c.counters.Snapshot()
}

// Close gracefully terminates all streams and listener.
func (c *Carrier) Close() error {
	if c.closed.Swap(true) {
		return nil
	}

	c.setState(carrier.StateDown)
	if c.cancelFunc != nil {
		c.cancelFunc()
	}
	close(c.closeChan)

	if c.listener != nil {
		_ = c.listener.Close()
	}

	c.pool.closeAll()
	c.wg.Wait()
	c.rl.FlushAll()
	return nil
}

// streamPool manages active streams and fast round-robin / hash picking.
type streamPool struct {
	mu      sync.RWMutex
	streams map[uint32]*Stream
	list    []*Stream
	onDead  func(id uint32)
}

func newStreamPool(onDead func(id uint32)) *streamPool {
	return &streamPool{
		streams: make(map[uint32]*Stream),
		onDead:  onDead,
	}
}

func (p *streamPool) add(s *Stream) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.streams[s.ID()] = s
	p.rebuildList()
}

func (p *streamPool) remove(id uint32) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.streams, id)
	p.rebuildList()
}

func (p *streamPool) rebuildList() {
	p.list = make([]*Stream, 0, len(p.streams))
	for _, s := range p.streams {
		if !s.IsDead() {
			p.list = append(p.list, s)
		}
	}
}

func (p *streamPool) pick(h uint32) *Stream {
	p.mu.RLock()
	defer p.mu.RUnlock()
	n := len(p.list)
	if n == 0 {
		return nil
	}
	return p.list[h%uint32(n)]
}

func (p *streamPool) healthyCount() int {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return len(p.list)
}

func (p *streamPool) closeAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, s := range p.streams {
		_ = s.Close()
	}
	p.streams = make(map[uint32]*Stream)
	p.list = nil
}

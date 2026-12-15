package udpaead

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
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

// Default timing constants.
const (
	defaultDeadAfter         = 20 * time.Second
	defaultKeepaliveInterval = 5 * time.Second
	defaultRateLimitWindow   = 5 * time.Second
	defaultRecvQueueSize     = 8192
)

// Config holds settings for a Carrier instance.
type Config struct {
	TunnelName        string
	Role              config.Role
	Profile           string
	IranAddr          string
	Port              int
	Secret            []byte
	MTU               int
	DeadAfter         time.Duration
	KeepaliveInterval time.Duration
	RateLimitWindow   time.Duration
	ListenAddr        string // Optional: bind IP override, default "0.0.0.0"
	HopInterval       time.Duration
	HopRange          int
	MaxClockSkew      time.Duration
	ClockSkewFn       func() (time.Duration, error)
	FECEnabled        bool
	FECData           int
	FECParity         int
	FECTimeoutMS      int
	FECAdaptive       bool
	EntropyMode       string
}

// Carrier implements the encrypted UDP carrier with framing profiles.
type Carrier struct {
	cfg Config
	log *slog.Logger
	rl  *logging.RateLimited

	profile Profile
	obfs    *seqObfuscator
	sealer  *crypto.Sealer
	opener  *crypto.Opener

	fecEncoder *FECEncoder
	fecDecoder *FECDecoder

	connMu      sync.RWMutex
	conn        *net.UDPConn
	prevConn    *net.UDPConn
	currentSlot atomic.Int64
	currentPort atomic.Int32

	remoteAddr   *net.UDPAddr
	remoteAddrMu sync.RWMutex
	isServer     bool

	state      atomic.Pointer[carrier.State]
	counters   carrier.AtomicCounters
	lastRxAuth atomic.Int64
	lastTxTime atomic.Int64

	recvQueue chan []byte
	closeChan chan struct{}
	closed    atomic.Bool
	wg        sync.WaitGroup
}

// New creates a new udpaead carrier.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, errors.New("udpaead: tunnel name cannot be empty")
	}
	if cfg.Role != config.RoleIran && cfg.Role != config.RoleKharej {
		return nil, fmt.Errorf("udpaead: invalid role %q", cfg.Role)
	}
	if len(cfg.Secret) != config.SecretSize {
		return nil, fmt.Errorf("udpaead: secret must be %d bytes, got %d", config.SecretSize, len(cfg.Secret))
	}
	if cfg.Port < 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("udpaead: invalid port %d", cfg.Port)
	}
	if cfg.MTU <= 0 {
		cfg.MTU = 1420
	}
	if cfg.DeadAfter <= 0 {
		cfg.DeadAfter = defaultDeadAfter
	}
	if cfg.KeepaliveInterval <= 0 {
		cfg.KeepaliveInterval = defaultKeepaliveInterval
	}
	if cfg.RateLimitWindow <= 0 {
		cfg.RateLimitWindow = defaultRateLimitWindow
	}
	if cfg.HopInterval > 0 {
		if cfg.HopRange <= 0 {
			cfg.HopRange = DefaultHopRange
		}
		if cfg.MaxClockSkew <= 0 {
			cfg.MaxClockSkew = DefaultMaxClockSkew
		}
	}

	if log == nil {
		log = slog.Default()
	}
	tunnelLog := log.With(logging.KeyTunnel, cfg.TunnelName)

	prof, err := NewProfile(cfg.Profile, cfg.Secret)
	if err != nil {
		return nil, err
	}

	// Derive session and direction-specific keys
	session := deriveUDPSession(cfg.Secret)
	var sendDir, recvDir crypto.Direction
	if cfg.Role == config.RoleIran {
		sendDir = crypto.IranToKharej
		recvDir = crypto.KharejToIran
	} else {
		sendDir = crypto.KharejToIran
		recvDir = crypto.IranToKharej
	}

	sendKey, err := crypto.DeriveKey(cfg.Secret, session, sendDir)
	if err != nil {
		return nil, fmt.Errorf("udpaead: derive send key: %w", err)
	}
	recvKey, err := crypto.DeriveKey(cfg.Secret, session, recvDir)
	if err != nil {
		return nil, fmt.Errorf("udpaead: derive recv key: %w", err)
	}

	cipherAlg := crypto.DefaultCipher()
	sendAEAD, err := crypto.NewAEAD(cipherAlg, sendKey)
	if err != nil {
		return nil, fmt.Errorf("udpaead: init send aead: %w", err)
	}
	recvAEAD, err := crypto.NewAEAD(cipherAlg, recvKey)
	if err != nil {
		return nil, fmt.Errorf("udpaead: init recv aead: %w", err)
	}

	var fecEnc *FECEncoder
	var fecDec *FECDecoder
	if cfg.FECEnabled {
		flushDur := time.Duration(cfg.FECTimeoutMS) * time.Millisecond
		if flushDur <= 0 {
			flushDur = 10 * time.Millisecond
		}
		dShards := cfg.FECData
		if dShards <= 0 {
			dShards = 10
		}
		pShards := cfg.FECParity
		if pShards <= 0 {
			pShards = 3
		}
		var err error
		fecEnc, err = NewFECEncoder(FECConfig{
			DataShards:    dShards,
			ParityShards:  pShards,
			FlushInterval: flushDur,
			Adaptive:      cfg.FECAdaptive,
		})
		if err != nil {
			return nil, fmt.Errorf("udpaead: init fec encoder: %w", err)
		}
		fecDec = NewFECDecoder()
	}

	c := &Carrier{
		cfg:        cfg,
		log:        tunnelLog,
		rl:         logging.NewRateLimited(tunnelLog, cfg.RateLimitWindow),
		profile:    prof,
		obfs:       newSeqObfuscator(cfg.Secret),
		sealer:     crypto.NewSealer(sendAEAD),
		opener:     crypto.NewOpener(recvAEAD),
		fecEncoder: fecEnc,
		fecDecoder: fecDec,
		recvQueue:  make(chan []byte, defaultRecvQueueSize),
		closeChan:  make(chan struct{}),
	}

	initState := carrier.StateDown
	c.state.Store(&initState)

	return c, nil
}

func deriveUDPSession(secret []byte) []byte {
	h := sha256.Sum256(append([]byte("zeroban udp-aead session v1:"), secret...))
	return h[:crypto.SessionSize]
}

// Start opens the UDP socket and starts background worker goroutines.
func (c *Carrier) Start(ctx context.Context) error {
	if c.closed.Load() {
		return carrier.ErrClosed
	}

	connecting := carrier.StateConnecting
	c.state.Store(&connecting)

	listenHost := c.cfg.ListenAddr
	if listenHost == "" {
		listenHost = "0.0.0.0"
	}

	targetPort := c.cfg.Port
	if c.cfg.HopInterval > 0 {
		slot := CurrentHopSlot(time.Now(), c.cfg.HopInterval)
		c.currentSlot.Store(slot)
		targetPort = DeriveHopPort(c.cfg.Secret, c.cfg.Port, c.cfg.HopRange, slot)
	}
	c.currentPort.Store(int32(targetPort))

	p := strings.ToLower(c.cfg.Profile)
	isForward := strings.Contains(p, "forward") || strings.Contains(p, "direct")
	isServer := false
	if c.cfg.Role == config.RoleIran {
		isServer = !isForward // Default reverse: Iran is server. In direct mode: Iran is client.
	} else {
		isServer = isForward // Default reverse: Kharej is client. In direct mode: Kharej is server.
	}
	c.isServer = isServer

	var laddr *net.UDPAddr
	if isServer {
		laddr = &net.UDPAddr{IP: net.ParseIP(listenHost), Port: targetPort}
	} else {
		// Client listens on an ephemeral port
		laddr = &net.UDPAddr{IP: net.ParseIP(listenHost), Port: 0}
	}

	conn, err := net.ListenUDP("udp", laddr)
	if err != nil {
		c.setState(carrier.StateDown)
		return fmt.Errorf("udpaead: listen udp %v: %w", laddr, err)
	}
	_ = conn.SetReadBuffer(4 * 1024 * 1024)
	_ = conn.SetWriteBuffer(4 * 1024 * 1024)
	c.conn = conn

	// If server with hopping, also open previous slot port for smooth transition
	if isServer && c.cfg.HopInterval > 0 {
		slot := c.currentSlot.Load()
		prevPort := DeriveHopPort(c.cfg.Secret, c.cfg.Port, c.cfg.HopRange, slot-1)
		if prevPort != targetPort {
			prevLaddr := &net.UDPAddr{IP: net.ParseIP(listenHost), Port: prevPort}
			if pConn, err := net.ListenUDP("udp", prevLaddr); err == nil {
				c.prevConn = pConn
				c.wg.Add(1)
				go c.recvLoop(pConn)
			}
		}
	}

	if !isServer {
		raddr, err := net.ResolveUDPAddr("udp", net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", targetPort)))
		if err != nil {
			_ = conn.Close()
			c.setState(carrier.StateDown)
			return fmt.Errorf("udpaead: resolve remote addr %s:%d: %w", c.cfg.IranAddr, targetPort, err)
		}
		c.remoteAddr = raddr
	}

	c.wg.Add(3)
	go c.recvLoop(c.conn)
	go c.keepaliveLoop()
	go c.deadPeerLoop()

	if c.cfg.HopInterval > 0 {
		c.wg.Add(1)
		go c.hopLoop(ctx)
	}

	if c.fecEncoder != nil {
		c.wg.Add(1)
		go c.fecFlushLoop()
	}

	// Client sends initial keepalive immediately to establish NAT pinhole
	// and allow Server to learn Client's address.
	if !isServer {
		_ = c.sendKeepalive()
	}

	return nil
}

// Send transmits an L3 packet over the UDP carrier.
func (c *Carrier) Send(pkt []byte) error {
	if c.closed.Load() {
		return carrier.ErrClosed
	}

	remote := c.getRemoteAddr()
	if remote == nil {
		c.counters.IncQueueDrop()
		return errors.New("udpaead: remote address unknown (waiting for reverse connection)")
	}

	padLen := c.calcDataPadding(len(pkt))

	if c.fecEncoder != nil {
		dataPkt, parityPkts, err := c.fecEncoder.Input(pkt)
		if err != nil {
			c.counters.IncQueueDrop()
			return fmt.Errorf("udpaead fec input: %w", err)
		}

		pt, err := PackFECFrame(dataPkt, padLen)
		if err != nil {
			c.counters.IncQueueDrop()
			return fmt.Errorf("udpaead pack fec data: %w", err)
		}
		if err := c.transmit(pt, remote); err != nil {
			c.counters.IncQueueDrop()
			return err
		}
		c.counters.AddTx(1, uint64(len(pkt)))

		// Transmit any parity packets immediately
		for _, pp := range parityPkts {
			pPad := c.calcDataPadding(len(pp.Payload))
			pPt, pErr := PackFECFrame(pp, pPad)
			if pErr == nil {
				_ = c.transmit(pPt, remote)
			}
		}
		return nil
	}

	pt, err := packPlaintext(msgData, pkt, padLen)
	if err != nil {
		c.counters.IncQueueDrop()
		return fmt.Errorf("udpaead: pack plaintext: %w", err)
	}

	if err := c.transmit(pt, remote); err != nil {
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
		return n, nil
	}
}

// State returns the current carrier operational state.
func (c *Carrier) State() carrier.State {
	s := c.state.Load()
	if s == nil {
		return carrier.StateDown
	}
	return *s
}

// Counters returns a snapshot of operational metrics.
func (c *Carrier) Counters() carrier.Counters {
	return c.counters.Snapshot()
}

// Close shuts down the carrier and its background workers.
func (c *Carrier) Close() error {
	if c.closed.Swap(true) {
		return nil
	}

	c.setState(carrier.StateDown)
	close(c.closeChan)

	c.connMu.Lock()
	if c.conn != nil {
		_ = c.conn.Close()
	}
	if c.prevConn != nil {
		_ = c.prevConn.Close()
	}
	c.connMu.Unlock()

	c.wg.Wait()
	c.rl.FlushAll()
	return nil
}

func (c *Carrier) getConn() *net.UDPConn {
	c.connMu.RLock()
	defer c.connMu.RUnlock()
	return c.conn
}

func (c *Carrier) setState(s carrier.State) {
	c.state.Store(&s)
}

func (c *Carrier) getRemoteAddr() *net.UDPAddr {
	c.remoteAddrMu.RLock()
	defer c.remoteAddrMu.RUnlock()
	return c.remoteAddr
}

func (c *Carrier) setRemoteAddr(addr *net.UDPAddr) bool {
	c.remoteAddrMu.Lock()
	defer c.remoteAddrMu.Unlock()

	if c.remoteAddr == nil {
		c.remoteAddr = addr
		c.log.Info("learned peer address", logging.KeyPeer, addr.String())
		return false
	}
	if !c.remoteAddr.IP.Equal(addr.IP) || c.remoteAddr.Port != addr.Port {
		old := c.remoteAddr.String()
		c.remoteAddr = addr
		c.log.Info("peer address changed", "old_peer", old, logging.KeyPeer, addr.String())
		return true
	}
	return false
}

func (c *Carrier) transmit(pt []byte, remote *net.UDPAddr) error {
	hdr, err := c.profile.BuildHeader(nil)
	if err != nil {
		return fmt.Errorf("build profile header: %w", err)
	}

	seq, err := c.sealer.NextSeq()
	if err != nil {
		return fmt.Errorf("next seq: %w", err)
	}

	obfsSeq := c.obfs.Obfuscate(seq)
	var obfsBytes [8]byte
	binary.BigEndian.PutUint64(obfsBytes[:], obfsSeq)

	// AD = profile header || obfuscated sequence number
	ad := append(hdr, obfsBytes[:]...)

	ct := c.sealer.SealWithSeq(nil, pt, ad, seq)
	datagram := append(ad, ct...)

	conn := c.getConn()
	if conn == nil {
		return carrier.ErrClosed
	}
	if _, err := conn.WriteToUDP(datagram, remote); err != nil {
		return fmt.Errorf("udp write: %w", err)
	}

	c.lastTxTime.Store(time.Now().UnixNano())
	return nil
}

func (c *Carrier) sendKeepalive() error {
	remote := c.getRemoteAddr()
	if remote == nil {
		return nil
	}

	padLen := randInt(16, 64)
	pt, err := packPlaintext(msgKeepalive, nil, padLen)
	if err != nil {
		return err
	}

	return c.transmit(pt, remote)
}

func (c *Carrier) recvLoop(conn *net.UDPConn) {
	defer c.wg.Done()

	buf := make([]byte, 65535)
	hdrSize := c.profile.HeaderSize()
	minLen := hdrSize + 8 + 3 + crypto.Overhead

	for {
		n, peer, err := conn.ReadFromUDP(buf)
		if err != nil {
			if c.closed.Load() {
				return
			}
			c.connMu.RLock()
			isActive := (conn == c.conn || conn == c.prevConn)
			c.connMu.RUnlock()
			if !isActive {
				return
			}
			c.rl.Log(slog.LevelWarn, "udp_read_error", "udp read error", logging.KeyReason, err.Error())
			continue
		}

		if n < minLen {
			c.counters.IncShortPacket()
			c.rl.Log(slog.LevelWarn, "short_packet", "packet shorter than header+overhead",
				"size", n, "min", minLen)
			continue
		}

		hdr := buf[:hdrSize]
		if err := c.profile.ValidateHeader(hdr); err != nil {
			c.counters.IncAuthFail()
			c.rl.Log(slog.LevelWarn, "invalid_header", "invalid profile header", logging.KeyReason, err.Error())
			continue
		}

		obfsSeq := binary.BigEndian.Uint64(buf[hdrSize : hdrSize+8])
		seq := c.obfs.Deobfuscate(obfsSeq)

		ad := buf[:hdrSize+8]
		ciphertext := buf[hdrSize+8 : n]

		plaintext, err := c.opener.Open(nil, seq, ciphertext, ad)
		if err != nil {
			if errors.Is(err, crypto.ErrReplay) || errors.Is(err, crypto.ErrTooOld) {
				c.counters.IncReplayDrop()
				c.rl.Log(slog.LevelWarn, "replay_drop", "replay or old packet dropped",
					logging.KeyReason, err.Error())
			} else {
				c.counters.IncAuthFail()
				c.counters.IncDecryptFail()
				c.rl.Log(slog.LevelWarn, "decrypt_fail", "decryption failed",
					logging.KeyReason, err.Error())
			}
			continue
		}

		// Authenticated packet received!
		c.lastRxAuth.Store(time.Now().UnixNano())
		if c.State() != carrier.StateUp {
			c.setState(carrier.StateUp)
			c.log.Info("carrier state up", logging.KeyPeer, peer.String())
		}

		// Server side (Iran in reverse mode, Kharej in direct mode) learns/updates peer UDP address
		if c.isServer {
			if changed := c.setRemoteAddr(peer); changed {
				c.counters.IncPeerAddrChange()
			}
		}

		// Check for FEC frame (msgFECData or msgFECParity)
		if len(plaintext) > 0 && (plaintext[0] == msgFECData || plaintext[0] == msgFECParity) {
			fecPkt, err := UnpackFECFrame(plaintext)
			if err != nil {
				c.counters.IncShortPacket()
				continue
			}

			if c.fecDecoder != nil {
				emitNow, recovered, err := c.fecDecoder.Input(fecPkt)
				if err != nil {
					c.rl.Log(slog.LevelWarn, "fec_decode_err", "fec decode error", "err", err.Error())
					continue
				}

				if emitNow != nil {
					cp := make([]byte, len(emitNow))
					copy(cp, emitNow)
					select {
					case c.recvQueue <- cp:
						c.counters.AddRx(1, uint64(len(cp)))
					default:
						c.counters.IncQueueDrop()
					}
				}

				for _, rec := range recovered {
					cp := make([]byte, len(rec))
					copy(cp, rec)
					select {
					case c.recvQueue <- cp:
						c.counters.AddRx(1, uint64(len(cp)))
						c.counters.IncFECRecovered()
					default:
						c.counters.IncQueueDrop()
					}
				}
			}
			continue
		}

		msgType, payload, err := unpackPlaintext(plaintext)
		if err != nil {
			c.counters.IncShortPacket()
			continue
		}

		if msgType == msgKeepalive {
			// Keepalive handled (lastRxAuth already updated above)
			continue
		}

		if msgType == msgData {
			cp := make([]byte, len(payload))
			copy(cp, payload)

			select {
			case c.recvQueue <- cp:
				c.counters.AddRx(1, uint64(len(cp)))
			default:
				c.counters.IncQueueDrop()
				c.rl.Log(slog.LevelWarn, "queue_drop", "recv queue full, dropped packet")
			}
		}
	}
}

func (c *Carrier) keepaliveLoop() {
	defer c.wg.Done()

	ticker := time.NewTicker(c.cfg.KeepaliveInterval)
	defer ticker.Stop()

	for {
		select {
		case <-c.closeChan:
			return
		case <-ticker.C:
			lastTx := time.Unix(0, c.lastTxTime.Load())
			if time.Since(lastTx) >= c.cfg.KeepaliveInterval {
				_ = c.sendKeepalive()
			}
		}
	}
}

func (c *Carrier) deadPeerLoop() {
	defer c.wg.Done()

	checkInterval := c.cfg.DeadAfter / 2
	if checkInterval > 1*time.Second {
		checkInterval = 1 * time.Second
	}
	if checkInterval < 50*time.Millisecond {
		checkInterval = 50 * time.Millisecond
	}

	ticker := time.NewTicker(checkInterval)
	defer ticker.Stop()

	for {
		select {
		case <-c.closeChan:
			return
		case <-ticker.C:
			lastRx := time.Unix(0, c.lastRxAuth.Load())
			if !lastRx.IsZero() && time.Since(lastRx) > c.cfg.DeadAfter {
				if c.State() == carrier.StateUp {
					c.setState(carrier.StateDown)
					c.log.Warn("dead peer detected: carrier state down", "dead_after", c.cfg.DeadAfter)
				}
			}
		}
	}
}

func (c *Carrier) fecFlushLoop() {
	defer c.wg.Done()
	flushDur := time.Duration(c.cfg.FECTimeoutMS) * time.Millisecond
	if flushDur <= 0 {
		flushDur = 10 * time.Millisecond
	}
	tickInterval := flushDur / 2
	if tickInterval < time.Millisecond {
		tickInterval = time.Millisecond
	}
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()
	lastAdapt := time.Now()

	for {
		select {
		case <-c.closeChan:
			return
		case <-ticker.C:
			if c.fecDecoder != nil && time.Since(lastAdapt) >= 2*time.Second {
				c.fecEncoder.SetObservedLoss(c.fecDecoder.LossRate())
				lastAdapt = time.Now()
			}
			remote := c.getRemoteAddr()
			if remote == nil {
				continue
			}
			parityPkts := c.fecEncoder.CheckFlush()
			for _, pp := range parityPkts {
				pPad := c.calcDataPadding(len(pp.Payload))
				pPt, pErr := PackFECFrame(pp, pPad)
				if pErr == nil {
					_ = c.transmit(pPt, remote)
				}
			}
		}
	}
}

func (c *Carrier) calcDataPadding(payLen int) int {
	overhead := c.profile.HeaderSize() + 8 + 3 + crypto.Overhead
	if c.fecEncoder != nil {
		overhead += 10 // Extra FEC frame fields + 2B length header
	}
	targetMTU := c.cfg.MTU
	if targetMTU <= 0 || targetMTU > 1400 {
		targetMTU = 1400
	}
	maxPad := targetMTU - (payLen + overhead)
	if maxPad <= 0 {
		return 0
	}
	pad := CalculateEntropyPadding(payLen+overhead, targetMTU, c.cfg.EntropyMode)
	if pad > maxPad {
		return maxPad
	}
	return pad
}

// FECRecovered returns total number of packets reconstructed from packet loss.
func (c *Carrier) FECRecovered() uint64 {
	if c.fecDecoder != nil {
		return c.fecDecoder.RecoveredCount()
	}
	return 0
}

func randInt(min, max int) int {
	if max <= min {
		return min
	}
	var b [2]byte
	_, _ = rand.Read(b[:])
	val := int(binary.BigEndian.Uint16(b[:]))
	return min + (val % (max - min + 1))
}

func (c *Carrier) hopLoop(ctx context.Context) {
	defer c.wg.Done()

	interval := c.cfg.HopInterval
	if interval <= 0 {
		return
	}

	for {
		now := time.Now()
		elapsed := now.Sub(time.Unix(0, 0)) % interval
		remaining := interval - elapsed
		if remaining <= 0 {
			remaining = interval
		}

		timer := time.NewTimer(remaining)
		select {
		case <-c.closeChan:
			timer.Stop()
			return
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
			c.doHop()
		}
	}
}

func (c *Carrier) doHop() {
	if c.closed.Load() {
		return
	}

	// 1. Clock skew guard
	if c.cfg.ClockSkewFn != nil {
		skew, err := c.cfg.ClockSkewFn()
		if err != nil {
			c.rl.Log(slog.LevelWarn, "hop_skew_err", "cannot determine clock skew, skipping hop",
				logging.KeyReason, err.Error())
			return
		}
		if skew < -c.cfg.MaxClockSkew || skew > c.cfg.MaxClockSkew {
			c.rl.Log(slog.LevelWarn, "hop_skew_excessive", "clock skew exceeds threshold, port hopping suspended",
				"skew", skew, "limit", c.cfg.MaxClockSkew)
			return
		}
	}

	newSlot := CurrentHopSlot(time.Now(), c.cfg.HopInterval)
	if newSlot == c.currentSlot.Load() {
		return
	}

	newPort := DeriveHopPort(c.cfg.Secret, c.cfg.Port, c.cfg.HopRange, newSlot)
	oldPort := int(c.currentPort.Load())

	c.currentSlot.Store(newSlot)
	if newPort == oldPort {
		// Port hash mapped to same port in this slot
		return
	}

	if !c.isServer {
		newRaddr, err := net.ResolveUDPAddr("udp", net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", newPort)))
		if err != nil {
			c.rl.Log(slog.LevelWarn, "hop_resolve_fail", "failed to resolve hop port",
				"port", newPort, logging.KeyReason, err.Error())
			return
		}

		c.remoteAddrMu.Lock()
		c.remoteAddr = newRaddr
		c.remoteAddrMu.Unlock()

		c.currentPort.Store(int32(newPort))
		c.counters.IncHopSwitch()
		c.log.Info("client hopped to new port", "slot", newSlot, "old_port", oldPort, "new_port", newPort)

		// Send keepalive to establish connection on new port
		_ = c.sendKeepalive()
		return
	}

	// On server side: listen on new port while retaining previous port for transition grace
	listenHost := c.cfg.ListenAddr
	if listenHost == "" {
		listenHost = "0.0.0.0"
	}

	newLaddr := &net.UDPAddr{IP: net.ParseIP(listenHost), Port: newPort}
	newConn, err := net.ListenUDP("udp", newLaddr)
	if err != nil {
		c.rl.Log(slog.LevelWarn, "hop_listen_fail", "failed to listen on new hop port",
			"port", newPort, logging.KeyReason, err.Error())
		return
	}
	_ = newConn.SetReadBuffer(4 * 1024 * 1024)
	_ = newConn.SetWriteBuffer(4 * 1024 * 1024)

	c.connMu.Lock()
	oldPrev := c.prevConn
	c.prevConn = c.conn
	c.conn = newConn
	c.connMu.Unlock()

	c.currentPort.Store(int32(newPort))
	c.counters.IncHopSwitch()
	c.log.Info("iran listening on new hop port", "slot", newSlot, "old_port", oldPort, "new_port", newPort)

	c.wg.Add(1)
	go c.recvLoop(newConn)

	// Close oldPrev after transition grace period
	if oldPrev != nil {
		grace := c.cfg.HopInterval / 2
		if grace > 15*time.Second {
			grace = 15 * time.Second
		}
		if grace < 25*time.Millisecond {
			grace = 25 * time.Millisecond
		}
		c.wg.Add(1)
		go func(toClose *net.UDPConn) {
			defer c.wg.Done()
			select {
			case <-c.closeChan:
			case <-time.After(grace):
			}
			_ = toClose.Close()
		}(oldPrev)
	}
}

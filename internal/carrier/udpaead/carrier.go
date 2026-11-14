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
	defaultRecvQueueSize     = 512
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

	conn         *net.UDPConn
	remoteAddr   *net.UDPAddr
	remoteAddrMu sync.RWMutex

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

	c := &Carrier{
		cfg:       cfg,
		log:       tunnelLog,
		rl:        logging.NewRateLimited(tunnelLog, cfg.RateLimitWindow),
		profile:   prof,
		obfs:      newSeqObfuscator(cfg.Secret),
		sealer:    crypto.NewSealer(sendAEAD),
		opener:    crypto.NewOpener(recvAEAD),
		recvQueue: make(chan []byte, defaultRecvQueueSize),
		closeChan: make(chan struct{}),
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

	var laddr *net.UDPAddr
	if c.cfg.Role == config.RoleIran {
		laddr = &net.UDPAddr{IP: net.ParseIP(listenHost), Port: c.cfg.Port}
	} else {
		// Kharej listens on an ephemeral or configured port
		laddr = &net.UDPAddr{IP: net.ParseIP(listenHost), Port: 0}
	}

	conn, err := net.ListenUDP("udp", laddr)
	if err != nil {
		c.setState(carrier.StateDown)
		return fmt.Errorf("udpaead: listen udp %v: %w", laddr, err)
	}
	c.conn = conn

	if c.cfg.Role == config.RoleKharej {
		raddr, err := net.ResolveUDPAddr("udp", net.JoinHostPort(c.cfg.IranAddr, fmt.Sprintf("%d", c.cfg.Port)))
		if err != nil {
			_ = conn.Close()
			c.setState(carrier.StateDown)
			return fmt.Errorf("udpaead: resolve iran addr %s:%d: %w", c.cfg.IranAddr, c.cfg.Port, err)
		}
		c.remoteAddr = raddr
	}

	c.wg.Add(3)
	go c.recvLoop()
	go c.keepaliveLoop()
	go c.deadPeerLoop()

	// Kharej sends initial keepalive immediately to establish NAT pinhole
	// and allow Iran to learn Kharej's address in reverse mode.
	if c.cfg.Role == config.RoleKharej {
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

	if c.conn != nil {
		_ = c.conn.Close()
	}

	c.wg.Wait()
	c.rl.FlushAll()
	return nil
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

	if _, err := c.conn.WriteToUDP(datagram, remote); err != nil {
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

func (c *Carrier) recvLoop() {
	defer c.wg.Done()

	buf := make([]byte, 65535)
	hdrSize := c.profile.HeaderSize()
	minLen := hdrSize + 8 + 3 + crypto.Overhead

	for {
		n, peer, err := c.conn.ReadFromUDP(buf)
		if err != nil {
			if c.closed.Load() {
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

		// Reverse mode: update peer address on Iran
		if c.cfg.Role == config.RoleIran {
			if changed := c.setRemoteAddr(peer); changed {
				c.counters.IncPeerAddrChange()
			}
		}

		msgType, payload, err := unpackPlaintext(plaintext)
		if err != nil {
			c.counters.IncShortPacket()
			continue
		}

		if msgType == msgKeepalive {
			// Keepalive handled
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

func (c *Carrier) calcDataPadding(payLen int) int {
	overhead := c.profile.HeaderSize() + 8 + 3 + crypto.Overhead
	maxPad := c.cfg.MTU - (payLen + overhead)
	if maxPad > 64 {
		maxPad = 64
	}
	if maxPad <= 0 {
		return 0
	}
	return randInt(0, maxPad)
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

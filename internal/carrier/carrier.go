package carrier

import (
	"context"
	"errors"
	"sync/atomic"
)

// Common carrier errors.
var (
	ErrClosed         = errors.New("carrier: closed")
	ErrBufferTooSmall = errors.New("carrier: receive buffer too small")
)

// State is the operational status of a carrier.
type State string

const (
	StateDown       State = "down"
	StateConnecting State = "connecting"
	StateUp         State = "up"
)

// Carrier moves IP packets between the two TUN devices over a transport.
// Implementations must be safe for concurrent calls to Send, Recv, State,
// and Counters.
type Carrier interface {
	// Start brings up the carrier and begins establishing the connection.
	Start(ctx context.Context) error

	// Send transmits one IP packet over the carrier.
	Send(pkt []byte) error

	// Recv reads one IP packet into buf and returns the number of bytes read.
	// If buf is smaller than the received packet, ErrBufferTooSmall is returned.
	Recv(buf []byte) (int, error)

	// State returns the current operational state of the carrier.
	State() State

	// Counters returns a snapshot of carrier-level metrics.
	Counters() Counters

	// Close terminates the carrier and releases its resources.
	Close() error
}

// Counters holds operational metrics and drop counters for a tunnel.
// Matches SPEC.md §6.
type Counters struct {
	RxPackets      uint64 `json:"rx_packets"`
	TxPackets      uint64 `json:"tx_packets"`
	RxBytes        uint64 `json:"rx_bytes"`
	TxBytes        uint64 `json:"tx_bytes"`
	AuthFail       uint64 `json:"auth_fail"`
	ReplayDrop     uint64 `json:"replay_drop"`
	DecryptFail    uint64 `json:"decrypt_fail"`
	ShortPacket    uint64 `json:"short_packet"`
	QueueDrop      uint64 `json:"queue_drop"`
	StreamDead     uint64 `json:"stream_dead"`
	StreamRotated  uint64 `json:"stream_rotated"`
	DialFail       uint64 `json:"dial_fail"`
	HandshakeFail  uint64 `json:"handshake_fail"`
	DecoyServed    uint64 `json:"decoy_served"`
	PeerAddrChange uint64 `json:"peer_addr_change"`
	HopSwitch      uint64 `json:"hop_switch"`
	FECRecovered   uint64 `json:"fec_recovered"`
}

// Add returns a new Counters struct with the sum of c and other.
func (c Counters) Add(other Counters) Counters {
	return Counters{
		RxPackets:      c.RxPackets + other.RxPackets,
		TxPackets:      c.TxPackets + other.TxPackets,
		RxBytes:        c.RxBytes + other.RxBytes,
		TxBytes:        c.TxBytes + other.TxBytes,
		AuthFail:       c.AuthFail + other.AuthFail,
		ReplayDrop:     c.ReplayDrop + other.ReplayDrop,
		DecryptFail:    c.DecryptFail + other.DecryptFail,
		ShortPacket:    c.ShortPacket + other.ShortPacket,
		QueueDrop:      c.QueueDrop + other.QueueDrop,
		StreamDead:     c.StreamDead + other.StreamDead,
		StreamRotated:  c.StreamRotated + other.StreamRotated,
		DialFail:       c.DialFail + other.DialFail,
		HandshakeFail:  c.HandshakeFail + other.HandshakeFail,
		DecoyServed:    c.DecoyServed + other.DecoyServed,
		PeerAddrChange: c.PeerAddrChange + other.PeerAddrChange,
		HopSwitch:      c.HopSwitch + other.HopSwitch,
		FECRecovered:   c.FECRecovered + other.FECRecovered,
	}
}

// AtomicCounters provides lock-free, atomic operations for updating Counters.
type AtomicCounters struct {
	rxPackets      atomic.Uint64
	txPackets      atomic.Uint64
	rxBytes        atomic.Uint64
	txBytes        atomic.Uint64
	authFail       atomic.Uint64
	replayDrop     atomic.Uint64
	decryptFail    atomic.Uint64
	shortPacket    atomic.Uint64
	queueDrop      atomic.Uint64
	streamDead     atomic.Uint64
	streamRotated  atomic.Uint64
	dialFail       atomic.Uint64
	handshakeFail  atomic.Uint64
	decoyServed    atomic.Uint64
	peerAddrChange atomic.Uint64
	hopSwitch      atomic.Uint64
	fecRecovered   atomic.Uint64
}

// AddRx increments received packet and byte counters.
func (a *AtomicCounters) AddRx(packets, bytes uint64) {
	a.rxPackets.Add(packets)
	a.rxBytes.Add(bytes)
}

// AddTx increments transmitted packet and byte counters.
func (a *AtomicCounters) AddTx(packets, bytes uint64) {
	a.txPackets.Add(packets)
	a.txBytes.Add(bytes)
}

// IncAuthFail increments the auth failure counter.
func (a *AtomicCounters) IncAuthFail() { a.authFail.Add(1) }

// IncReplayDrop increments the replay drop counter.
func (a *AtomicCounters) IncReplayDrop() { a.replayDrop.Add(1) }

// IncDecryptFail increments the decryption failure counter.
func (a *AtomicCounters) IncDecryptFail() { a.decryptFail.Add(1) }

// IncShortPacket increments the truncated/short packet counter.
func (a *AtomicCounters) IncShortPacket() { a.shortPacket.Add(1) }

// IncQueueDrop increments the buffer/queue drop counter.
func (a *AtomicCounters) IncQueueDrop() { a.queueDrop.Add(1) }

// IncStreamDead increments the dead stream counter.
func (a *AtomicCounters) IncStreamDead() { a.streamDead.Add(1) }

// IncStreamRotated increments the rotated stream counter.
func (a *AtomicCounters) IncStreamRotated() { a.streamRotated.Add(1) }

// IncDialFail increments the dial failure counter.
func (a *AtomicCounters) IncDialFail() { a.dialFail.Add(1) }

// IncHandshakeFail increments the handshake failure counter.
func (a *AtomicCounters) IncHandshakeFail() { a.handshakeFail.Add(1) }

// IncDecoyServed increments the decoy served counter.
func (a *AtomicCounters) IncDecoyServed() { a.decoyServed.Add(1) }

// IncPeerAddrChange increments the peer address change counter.
func (a *AtomicCounters) IncPeerAddrChange() { a.peerAddrChange.Add(1) }

// IncHopSwitch increments the port hop switch counter.
func (a *AtomicCounters) IncHopSwitch() { a.hopSwitch.Add(1) }

// IncFECRecovered increments the FEC recovered packets counter.
func (a *AtomicCounters) IncFECRecovered() { a.fecRecovered.Add(1) }

// AddFECRecovered adds n to the FEC recovered packets counter.
func (a *AtomicCounters) AddFECRecovered(n uint64) { a.fecRecovered.Add(n) }

// Snapshot returns a copy of the current counter values.
func (a *AtomicCounters) Snapshot() Counters {
	return Counters{
		RxPackets:      a.rxPackets.Load(),
		TxPackets:      a.txPackets.Load(),
		RxBytes:        a.rxBytes.Load(),
		TxBytes:        a.txBytes.Load(),
		AuthFail:       a.authFail.Load(),
		ReplayDrop:     a.replayDrop.Load(),
		DecryptFail:    a.decryptFail.Load(),
		ShortPacket:    a.shortPacket.Load(),
		QueueDrop:      a.queueDrop.Load(),
		StreamDead:     a.streamDead.Load(),
		StreamRotated:  a.streamRotated.Load(),
		DialFail:       a.dialFail.Load(),
		HandshakeFail:  a.handshakeFail.Load(),
		DecoyServed:    a.decoyServed.Load(),
		PeerAddrChange: a.peerAddrChange.Load(),
		HopSwitch:      a.hopSwitch.Load(),
		FECRecovered:   a.fecRecovered.Load(),
	}
}

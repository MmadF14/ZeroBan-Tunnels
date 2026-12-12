package udpaead

import (
	"encoding/binary"
	"errors"
	"sync"
	"time"
)

const (
	msgFECParity byte = 0x03
	msgFECData   byte = 0x04

	// Maximum groups kept in decoder memory before LRU purge
	maxDecoderGroups = 128
)

var (
	ErrFECFrameTooShort = errors.New("fec: frame too short")
)

// FECPacket carries encoded payload with metadata for transmission.
type FECPacket struct {
	GroupID     uint32
	ShardIdx    uint8
	TotalData   uint8
	TotalParity uint8
	IsParity    bool
	Payload     []byte
}

// FECConfig specifies operational parameters for FEC.
type FECConfig struct {
	DataShards    int           // e.g. 10
	ParityShards  int           // e.g. 3
	FlushInterval time.Duration // e.g. 10ms for gaming latency guarantee
	Adaptive      bool          // adapt parity ratio based on loss
}

// DefaultFECConfig returns optimized defaults for online gaming and VoIP under packet loss.
func DefaultFECConfig() FECConfig {
	return FECConfig{
		DataShards:    10,
		ParityShards:  3,
		FlushInterval: 10 * time.Millisecond,
		Adaptive:      true,
	}
}

// FECEncoder batches L3 packets into FEC groups and generates Reed-Solomon parity packets.
type FECEncoder struct {
	cfg   FECConfig
	codec *ReedSolomonCodec

	mu              sync.Mutex
	currentGroup    uint32
	pendingData     [][]byte // Raw packet payloads in current group
	maxLen          int      // Max packet length in current group
	lastFlush       time.Time
	observedLossEMA float64 // EMA of observed packet loss (0.0 .. 1.0)
	lossObserved    bool    // false until SetObservedLoss has been called at least once
}

// NewFECEncoder creates a new encoder.
func NewFECEncoder(cfg FECConfig) (*FECEncoder, error) {
	if cfg.DataShards <= 0 {
		cfg.DataShards = 10
	}
	if cfg.ParityShards <= 0 {
		cfg.ParityShards = 3
	}
	if cfg.FlushInterval <= 0 {
		cfg.FlushInterval = 10 * time.Millisecond
	}

	codec, err := NewReedSolomonCodec(cfg.DataShards, cfg.ParityShards)
	if err != nil {
		return nil, err
	}

	return &FECEncoder{
		cfg:          cfg,
		codec:        codec,
		currentGroup: 1,
		lastFlush:    time.Now(),
	}, nil
}

// SetObservedLoss updates the encoder's exponentially weighted packet-loss estimate
// (0.0 to 1.0) used when Adaptive mode is enabled.
func (e *FECEncoder) SetObservedLoss(lossRatio float64) {
	if lossRatio < 0 {
		lossRatio = 0
	}
	if lossRatio > 1 {
		lossRatio = 1
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.lossObserved {
		e.observedLossEMA = lossRatio
		e.lossObserved = true
	} else {
		e.observedLossEMA = 0.7*e.observedLossEMA + 0.3*lossRatio
	}
}

// EffectiveParity returns the current parity shard count for a full DataShards group.
// In Adaptive mode, clean links (<0.5% loss) drop to 0 parity (zero overhead), while
// high-loss links automatically scale up to 2x base parity (capped at DataShards).
func (e *FECEncoder) EffectiveParity() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.effectiveParityLocked()
}

func (e *FECEncoder) effectiveParityLocked() int {
	base := e.cfg.ParityShards
	if !e.cfg.Adaptive || !e.lossObserved {
		return base
	}
	loss := e.observedLossEMA
	switch {
	case loss < 0.005:
		return 0
	case loss < 0.03:
		p := base / 2
		if p < 1 {
			p = 1
		}
		return p
	case loss < 0.10:
		return base
	default:
		p := base * 2
		if p > e.cfg.DataShards {
			p = e.cfg.DataShards
		}
		return p
	}
}

// Input adds an L3 packet to the encoder.
// It returns:
// 1. dataPkt: The framed data packet to be transmitted immediately (zero latency).
// 2. parityPkts: Any parity packets generated if the group is completed.
func (e *FECEncoder) Input(payload []byte) (FECPacket, []FECPacket, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if len(e.pendingData) == 0 {
		e.lastFlush = time.Now()
	}

	effParity := e.effectiveParityLocked()
	grp := e.currentGroup
	idx := uint8(len(e.pendingData))
	totData := uint8(e.cfg.DataShards)
	totParity := uint8(effParity)

	dataPkt := FECPacket{
		GroupID:     grp,
		ShardIdx:    idx,
		TotalData:   totData,
		TotalParity: totParity,
		IsParity:    false,
		Payload:     payload,
	}

	// Clean-link adaptive bypass: no parity needed when effective parity is 0.
	if effParity == 0 {
		e.pendingData = nil
		e.maxLen = 0
		e.currentGroup++
		e.lastFlush = time.Now()
		return dataPkt, nil, nil
	}

	cpy := make([]byte, len(payload))
	copy(cpy, payload)
	e.pendingData = append(e.pendingData, cpy)
	if len(payload) > e.maxLen {
		e.maxLen = len(payload)
	}

	var parityPkts []FECPacket
	if len(e.pendingData) >= e.cfg.DataShards {
		parityPkts = e.flushLocked()
	}

	return dataPkt, parityPkts, nil
}

// CheckFlush checks if the flush timer has expired and flushes parity packets if pending data exists.
func (e *FECEncoder) CheckFlush() []FECPacket {
	e.mu.Lock()
	defer e.mu.Unlock()

	if len(e.pendingData) == 0 {
		return nil
	}

	if time.Since(e.lastFlush) >= e.cfg.FlushInterval {
		return e.flushLocked()
	}
	return nil
}

func (e *FECEncoder) flushLocked() []FECPacket {
	n := len(e.pendingData)
	if n == 0 {
		return nil
	}

	effParity := e.effectiveParityLocked()
	if effParity == 0 {
		e.pendingData = nil
		e.maxLen = 0
		e.currentGroup++
		e.lastFlush = time.Now()
		return nil
	}

	grp := e.currentGroup
	totData := uint8(n)
	// Scale parity proportional to data shards present
	k := n
	m := (k*effParity + e.cfg.DataShards - 1) / e.cfg.DataShards
	if m < 1 {
		m = 1
	}
	totParity := uint8(m)

	codec := e.codec
	if k != e.cfg.DataShards || m != e.cfg.ParityShards {
		var err error
		codec, err = NewReedSolomonCodec(k, m)
		if err != nil {
			// Fallback: reset and return
			e.pendingData = nil
			e.maxLen = 0
			e.currentGroup++
			e.lastFlush = time.Now()
			return nil
		}
	}

	// Prepend 2-byte exact payload length inside each Reed-Solomon shard (2 + maxLen)
	// so reconstructed variable-size IP packets retain their exact original byte length.
	shardWidth := 2 + e.maxLen
	aligned := make([][]byte, k)
	for i := 0; i < k; i++ {
		aligned[i] = make([]byte, shardWidth)
		binary.BigEndian.PutUint16(aligned[i][0:2], uint16(len(e.pendingData[i])))
		copy(aligned[i][2:], e.pendingData[i])
	}

	parityData, err := codec.Encode(aligned)
	if err != nil {
		e.pendingData = nil
		e.maxLen = 0
		e.currentGroup++
		e.lastFlush = time.Now()
		return nil
	}

	parityPkts := make([]FECPacket, m)
	for i := 0; i < m; i++ {
		parityPkts[i] = FECPacket{
			GroupID:     grp,
			ShardIdx:    uint8(k + i),
			TotalData:   totData,
			TotalParity: totParity,
			IsParity:    true,
			Payload:     parityData[i],
		}
	}

	e.pendingData = nil
	e.maxLen = 0
	e.currentGroup++
	e.lastFlush = time.Now()
	return parityPkts
}

// fecRxGroup holds received data and parity shards for one FEC group,
// supporting both full groups and partial timer-flushed gaming groups.
type fecRxGroup struct {
	groupID          uint32
	provisionalK     int
	provisionalM     int
	realK            int // 0 until locked by parity arrival or full group completion
	realM            int
	maxDataLen       int
	parityShardWidth int
	dataShards       map[int][]byte
	parityShards     map[int][]byte
	recovered        bool
	createdAt        time.Time
}

// FECDecoder receives data and parity packets, delivering immediate data and reconstructing missing packets.
type FECDecoder struct {
	mu           sync.Mutex
	groups       map[uint32]*fecRxGroup
	order        []uint32
	recovered    uint64
	receivedData uint64
}

// NewFECDecoder creates a new decoder.
func NewFECDecoder() *FECDecoder {
	return &FECDecoder{
		groups: make(map[uint32]*fecRxGroup),
		order:  make([]uint32, 0, maxDecoderGroups),
	}
}

// Input processes an incoming packet.
// Returns:
// 1. emitPayload: The payload of this packet if it's new data (to emit immediately).
// 2. recoveredPayloads: Any missing data packets recovered by Reed-Solomon.
func (d *FECDecoder) Input(pkt FECPacket) ([]byte, [][]byte, error) {
	d.mu.Lock()
	defer d.mu.Unlock()

	k := int(pkt.TotalData)
	m := int(pkt.TotalParity)
	if k <= 0 {
		return nil, nil, errors.New("fec: invalid shard counts")
	}
	// Adaptive clean-link bypass: TotalParity == 0 means no parity will follow; emit data directly.
	if m == 0 && !pkt.IsParity {
		d.receivedData++
		return pkt.Payload, nil, nil
	}
	if m <= 0 {
		return nil, nil, errors.New("fec: invalid shard counts")
	}
	shardIdx := int(pkt.ShardIdx)
	if shardIdx >= k+m {
		return nil, nil, errors.New("fec: shard index out of bounds")
	}

	grp, exists := d.groups[pkt.GroupID]
	if !exists {
		if len(d.order) >= maxDecoderGroups {
			oldest := d.order[0]
			d.order = d.order[1:]
			delete(d.groups, oldest)
		}

		grp = &fecRxGroup{
			groupID:      pkt.GroupID,
			provisionalK: k,
			provisionalM: m,
			dataShards:   make(map[int][]byte, k),
			parityShards: make(map[int][]byte, m),
			createdAt:    time.Now(),
		}
		d.groups[pkt.GroupID] = grp
		d.order = append(d.order, pkt.GroupID)
	}

	var emitNow []byte
	if pkt.IsParity {
		if shardIdx < k {
			return nil, nil, errors.New("fec: parity shard index below total data")
		}
		parityIdx := shardIdx - k
		if _, dup := grp.parityShards[parityIdx]; dup {
			return nil, nil, nil
		}
		// Parity packets always carry the authoritative (possibly partial-flushed) group dimensions.
		grp.realK = k
		grp.realM = m
		if len(pkt.Payload) > grp.parityShardWidth {
			grp.parityShardWidth = len(pkt.Payload)
		}
		cp := make([]byte, len(pkt.Payload))
		copy(cp, pkt.Payload)
		grp.parityShards[parityIdx] = cp
	} else {
		if shardIdx >= k || (grp.realK > 0 && shardIdx >= grp.realK) {
			return nil, nil, errors.New("fec: data shard index out of bounds")
		}
		if _, dup := grp.dataShards[shardIdx]; dup {
			return nil, nil, nil
		}
		if k > grp.provisionalK {
			grp.provisionalK = k
			grp.provisionalM = m
		}
		if len(pkt.Payload) > grp.maxDataLen {
			grp.maxDataLen = len(pkt.Payload)
		}
		cp := make([]byte, len(pkt.Payload))
		copy(cp, pkt.Payload)
		grp.dataShards[shardIdx] = cp
		d.receivedData++
		emitNow = pkt.Payload

		// If all provisional data shards arrived without loss, lock in full group dimensions.
		if grp.realK == 0 && len(grp.dataShards) == grp.provisionalK {
			grp.realK = grp.provisionalK
			grp.realM = grp.provisionalM
		}
	}

	if grp.recovered || grp.realK == 0 {
		return emitNow, nil, nil
	}

	realK := grp.realK
	realM := grp.realM
	total := realK + realM

	missingData := 0
	presentData := 0
	for i := 0; i < realK; i++ {
		if _, ok := grp.dataShards[i]; ok {
			presentData++
		} else {
			missingData++
		}
	}

	if missingData == 0 {
		grp.recovered = true
		return emitNow, nil, nil
	}

	presentParity := 0
	for p := 0; p < realM; p++ {
		if _, ok := grp.parityShards[p]; ok {
			presentParity++
		}
	}

	if presentData+presentParity < realK {
		return emitNow, nil, nil
	}

	codec, err := NewReedSolomonCodec(realK, realM)
	if err != nil {
		return emitNow, nil, err
	}

	shardWidth := grp.parityShardWidth
	if 2+grp.maxDataLen > shardWidth {
		shardWidth = 2 + grp.maxDataLen
	}
	if shardWidth < 2 {
		return emitNow, nil, errors.New("fec: invalid shard width")
	}

	workShards := make([][]byte, total)
	for i := 0; i < realK; i++ {
		if data, ok := grp.dataShards[i]; ok {
			s := make([]byte, shardWidth)
			binary.BigEndian.PutUint16(s[0:2], uint16(len(data)))
			copy(s[2:], data)
			workShards[i] = s
		}
	}
	for p := 0; p < realM; p++ {
		if parity, ok := grp.parityShards[p]; ok {
			s := make([]byte, shardWidth)
			copy(s, parity)
			workShards[realK+p] = s
		}
	}

	if err := codec.Reconstruct(workShards); err != nil {
		return emitNow, nil, err
	}

	grp.recovered = true
	var recoveredPayloads [][]byte

	for i := 0; i < realK; i++ {
		if _, ok := grp.dataShards[i]; !ok {
			reconstructed := workShards[i]
			if len(reconstructed) < 2 {
				continue
			}
			origLen := int(binary.BigEndian.Uint16(reconstructed[0:2]))
			if origLen < 0 || 2+origLen > len(reconstructed) {
				origLen = len(reconstructed) - 2
			}
			finalPayload := make([]byte, origLen)
			copy(finalPayload, reconstructed[2:2+origLen])

			grp.dataShards[i] = finalPayload
			recoveredPayloads = append(recoveredPayloads, finalPayload)
			d.recovered++
		}
	}

	return emitNow, recoveredPayloads, nil
}

// RecoveredCount returns total packets successfully recovered from packet loss.
func (d *FECDecoder) RecoveredCount() uint64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.recovered
}

// LossRate returns the observed packet loss ratio (recovered / (received + recovered)).
func (d *FECDecoder) LossRate() float64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	total := d.receivedData + d.recovered
	if total == 0 {
		return 0
	}
	return float64(d.recovered) / float64(total)
}

// PackFECFrame serializes a FEC packet into plaintext format with padding.
func PackFECFrame(pkt FECPacket, padLen int) ([]byte, error) {
	payLen := len(pkt.Payload)
	msgType := msgFECData
	if pkt.IsParity {
		msgType = msgFECParity
	}

	// Frame structure:
	// Byte 0: MsgType (0x03 or 0x04)
	// Bytes 1..2: Payload length (uint16)
	// Bytes 3..6: GroupID (uint32)
	// Byte 7: ShardIdx (uint8)
	// Byte 8: TotalData (uint8)
	// Byte 9: TotalParity (uint8)
	// Bytes 10..10+payLen: Payload
	// Bytes 10+payLen..: Padding
	totalLen := 1 + 2 + 4 + 1 + 1 + 1 + payLen + padLen
	buf := make([]byte, totalLen)

	buf[0] = msgType
	binary.BigEndian.PutUint16(buf[1:3], uint16(payLen))
	binary.BigEndian.PutUint32(buf[3:7], pkt.GroupID)
	buf[7] = pkt.ShardIdx
	buf[8] = pkt.TotalData
	buf[9] = pkt.TotalParity
	copy(buf[10:10+payLen], pkt.Payload)

	if padLen > 0 {
		fillEntropyPadding(buf[10+payLen:])
	}
	return buf, nil
}

// UnpackFECFrame extracts FEC packet from plaintext buffer.
func UnpackFECFrame(pt []byte) (FECPacket, error) {
	if len(pt) < 10 {
		return FECPacket{}, ErrFECFrameTooShort
	}

	msgType := pt[0]
	isParity := msgType == msgFECParity

	payLen := int(binary.BigEndian.Uint16(pt[1:3]))
	if len(pt) < 10+payLen {
		return FECPacket{}, ErrPayloadTooLong
	}

	return FECPacket{
		GroupID:     binary.BigEndian.Uint32(pt[3:7]),
		ShardIdx:    pt[7],
		TotalData:   pt[8],
		TotalParity: pt[9],
		IsParity:    isParity,
		Payload:     pt[10 : 10+payLen],
	}, nil
}

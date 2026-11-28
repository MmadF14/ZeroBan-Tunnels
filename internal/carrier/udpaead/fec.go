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

	mu           sync.Mutex
	currentGroup uint32
	pendingData  [][]byte // Raw packet payloads in current group
	maxLen       int      // Max packet length in current group
	lastFlush    time.Time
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

// Input adds an L3 packet to the encoder.
// It returns:
// 1. dataPkt: The framed data packet to be transmitted immediately (zero latency).
// 2. parityPkts: Any parity packets generated if the group is completed.
func (e *FECEncoder) Input(payload []byte) (FECPacket, []FECPacket, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	grp := e.currentGroup
	idx := uint8(len(e.pendingData))
	totData := uint8(e.cfg.DataShards)
	totParity := uint8(e.cfg.ParityShards)

	dataPkt := FECPacket{
		GroupID:     grp,
		ShardIdx:    idx,
		TotalData:   totData,
		TotalParity: totParity,
		IsParity:    false,
		Payload:     payload,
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

	grp := e.currentGroup
	totData := uint8(n)
	// Scale parity proportional to data shards present
	k := n
	m := (k*e.cfg.ParityShards + e.cfg.DataShards - 1) / e.cfg.DataShards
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

	// Pad all shards to maxLen
	aligned := make([][]byte, k)
	for i := 0; i < k; i++ {
		aligned[i] = make([]byte, e.maxLen)
		copy(aligned[i], e.pendingData[i])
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

// fecRxGroup holds received shards for one FEC group.
type fecRxGroup struct {
	groupID     uint32
	totalData   int
	totalParity int
	maxLen      int
	shards      [][]byte // Length totalData + totalParity; nil for missing
	lengths     []int    // Original payload lengths for data shards
	recovered   bool
	createdAt   time.Time
}

// FECDecoder receives data and parity packets, delivering immediate data and reconstructing missing packets.
type FECDecoder struct {
	mu        sync.Mutex
	groups    map[uint32]*fecRxGroup
	order     []uint32
	recovered uint64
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
	total := k + m

	grp, exists := d.groups[pkt.GroupID]
	if !exists {
		// Prune oldest groups if over capacity
		if len(d.order) >= maxDecoderGroups {
			oldest := d.order[0]
			d.order = d.order[1:]
			delete(d.groups, oldest)
		}

		grp = &fecRxGroup{
			groupID:     pkt.GroupID,
			totalData:   k,
			totalParity: m,
			shards:      make([][]byte, total),
			lengths:     make([]int, k),
			createdAt:   time.Now(),
		}
		d.groups[pkt.GroupID] = grp
		d.order = append(d.order, pkt.GroupID)
	}

	shardIdx := int(pkt.ShardIdx)
	if shardIdx >= total {
		return nil, nil, errors.New("fec: shard index out of bounds")
	}

	// If shard already received, ignore duplicate
	if grp.shards[shardIdx] != nil {
		return nil, nil, nil
	}

	if len(pkt.Payload) > grp.maxLen {
		grp.maxLen = len(pkt.Payload)
	}

	grp.shards[shardIdx] = pkt.Payload
	if !pkt.IsParity && shardIdx < k {
		grp.lengths[shardIdx] = len(pkt.Payload)
	}

	var emitNow []byte
	if !pkt.IsParity {
		emitNow = pkt.Payload
	}

	// Check if reconstruction is needed and possible
	if grp.recovered {
		return emitNow, nil, nil
	}

	// Count missing data shards
	missingData := 0
	for i := 0; i < k; i++ {
		if grp.shards[i] == nil {
			missingData++
		}
	}

	if missingData == 0 {
		grp.recovered = true
		return emitNow, nil, nil
	}

	// Count total shards present
	presentCount := 0
	for i := 0; i < total; i++ {
		if grp.shards[i] != nil {
			presentCount++
		}
	}

	// If we have at least k shards, we can reconstruct the missing data!
	if presentCount >= k {
		codec, err := NewReedSolomonCodec(k, m)
		if err != nil {
			return emitNow, nil, err
		}

		// Ensure all shards in reconstruction matrix have uniform length (grp.maxLen)
		workShards := make([][]byte, total)
		for i := 0; i < total; i++ {
			if grp.shards[i] != nil {
				s := make([]byte, grp.maxLen)
				copy(s, grp.shards[i])
				workShards[i] = s
			}
		}

		if err := codec.Reconstruct(workShards); err != nil {
			return emitNow, nil, err
		}

		grp.recovered = true
		var recoveredPayloads [][]byte

		for i := 0; i < k; i++ {
			if grp.shards[i] == nil {
				// Shard was missing, now reconstructed!
				reconstructed := workShards[i]
				// Trim to reasonable length if padded
				origLen := grp.lengths[i]
				if origLen <= 0 || origLen > len(reconstructed) {
					origLen = len(reconstructed)
				}
				finalPayload := make([]byte, origLen)
				copy(finalPayload, reconstructed[:origLen])

				grp.shards[i] = finalPayload
				recoveredPayloads = append(recoveredPayloads, finalPayload)
				d.recovered++
			}
		}

		return emitNow, recoveredPayloads, nil
	}

	return emitNow, nil, nil
}

// RecoveredCount returns total packets successfully recovered from packet loss.
func (d *FECDecoder) RecoveredCount() uint64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.recovered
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

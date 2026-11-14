package tlsrev

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"
)

const (
	frameData     byte = 0x01
	frameEchoReq  byte = 0x02
	frameEchoResp byte = 0x03
	frameRotate   byte = 0x04

	echoInterval = 5 * time.Second
	echoTimeout  = 15 * time.Second
	stuckTimeout = 15 * time.Second

	defaultStreamQueueSize = 256
)

var (
	ErrStreamClosed = errors.New("tlsrev: stream closed")
	ErrStreamDead   = errors.New("tlsrev: stream is dead")
	ErrQueueFull    = errors.New("tlsrev: stream send queue full")
)

// Stream is a single multiplexed TCP connection within the stream pool.
type Stream struct {
	id         uint32
	conn       net.Conn
	sendQueue  chan []byte
	recvQueue  chan<- []byte
	lastEchoRx atomic.Int64
	stuckSince atomic.Int64
	dead       atomic.Bool
	closed     atomic.Bool
	rotated    atomic.Bool
	closeChan  chan struct{}
	closeOnce  sync.Once
	onDead     func(id uint32)
	onRotated  func(id uint32)
}

func newStream(id uint32, conn net.Conn, recvQueue chan<- []byte, onDead func(id uint32), onRotated func(id uint32)) *Stream {
	s := &Stream{
		id:        id,
		conn:      conn,
		sendQueue: make(chan []byte, defaultStreamQueueSize),
		recvQueue: recvQueue,
		closeChan: make(chan struct{}),
		onDead:    onDead,
		onRotated: onRotated,
	}
	s.lastEchoRx.Store(time.Now().UnixNano())
	return s
}

func (s *Stream) ID() uint32    { return s.id }
func (s *Stream) IsDead() bool { return s.dead.Load() || s.closed.Load() }

func (s *Stream) Start() {
	go s.readLoop()
	go s.writeLoop()
}

func (s *Stream) Send(pkt []byte) error {
	if s.IsDead() {
		return ErrStreamDead
	}

	frameLen := 1 + len(pkt)
	if frameLen > 65535 {
		return errors.New("tlsrev: packet exceeds maximum frame size")
	}

	buf := make([]byte, 2+frameLen)
	binary.BigEndian.PutUint16(buf[0:2], uint16(frameLen))
	buf[2] = frameData
	copy(buf[3:], pkt)

	select {
	case <-s.closeChan:
		return ErrStreamClosed
	case s.sendQueue <- buf:
		s.checkStuckQueue(false)
		return nil
	default:
		s.checkStuckQueue(true)
		return ErrQueueFull
	}
}

func (s *Stream) checkStuckQueue(isFull bool) {
	now := time.Now().UnixNano()
	if isFull {
		stuck := s.stuckSince.Load()
		if stuck == 0 {
			s.stuckSince.Store(now)
		} else if time.Duration(now-stuck) > stuckTimeout {
			s.markDead("send queue stuck > 15s")
		}
	} else {
		s.stuckSince.Store(0)
	}
}

func (s *Stream) readLoop() {
	hdr := make([]byte, 3) // 2B length + 1B type

	for {
		if _, err := io.ReadFull(s.conn, hdr); err != nil {
			s.markDead(fmt.Sprintf("read header: %v", err))
			return
		}

		totalLen := binary.BigEndian.Uint16(hdr[0:2])
		if totalLen < 1 {
			s.markDead("invalid frame length < 1")
			return
		}

		frameType := hdr[2]
		payLen := int(totalLen - 1)

		var payload []byte
		if payLen > 0 {
			payload = make([]byte, payLen)
			if _, err := io.ReadFull(s.conn, payload); err != nil {
				s.markDead(fmt.Sprintf("read payload: %v", err))
				return
			}
		}

		s.lastEchoRx.Store(time.Now().UnixNano())

		switch frameType {
		case frameData:
			select {
			case <-s.closeChan:
				return
			case s.recvQueue <- payload:
			}
		case frameEchoReq:
			s.sendEchoResp()
		case frameEchoResp:
			// Handled by updating lastEchoRx above
		case frameRotate:
			s.rotated.Store(true)
			if s.onRotated != nil {
				s.onRotated(s.id)
			}
			_ = s.Close()
			return
		}
	}
}

func (s *Stream) writeLoop() {
	ticker := time.NewTicker(echoInterval)
	defer ticker.Stop()

	for {
		select {
		case <-s.closeChan:
			return
		case <-ticker.C:
			// Send echo probe
			s.sendEchoReq()
			// Check echo liveness
			lastRx := time.Unix(0, s.lastEchoRx.Load())
			if time.Since(lastRx) > echoTimeout {
				s.markDead(fmt.Sprintf("echo timeout > %v", echoTimeout))
				return
			}
		case buf := <-s.sendQueue:
			if err := s.writeFrame(buf); err != nil {
				s.markDead(fmt.Sprintf("write frame: %v", err))
				return
			}
		}
	}
}

func (s *Stream) writeFrame(buf []byte) error {
	_ = s.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := s.conn.Write(buf)
	return err
}

func (s *Stream) sendEchoReq() {
	buf := []byte{0x00, 0x01, frameEchoReq}
	select {
	case s.sendQueue <- buf:
	default:
	}
}

func (s *Stream) sendEchoResp() {
	buf := []byte{0x00, 0x01, frameEchoResp}
	select {
	case s.sendQueue <- buf:
	default:
	}
}

func (s *Stream) sendRotateFrame() {
	buf := []byte{0x00, 0x01, frameRotate}
	select {
	case s.sendQueue <- buf:
	default:
	}
}

func (s *Stream) markDead(reason string) {
	if s.rotated.Load() || s.dead.Swap(true) {
		return
	}
	s.Close()
	if s.onDead != nil {
		s.onDead(s.id)
	}
}

// CloseForRotation marks the stream as rotated before closing so it doesn't trigger stream_dead.
func (s *Stream) CloseForRotation() {
	s.rotated.Store(true)
	s.Close()
}

func (s *Stream) Close() error {
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		s.dead.Store(true)
		close(s.closeChan)
		if s.conn != nil {
			_ = s.conn.Close()
		}
	})
	return nil
}

package udpaead

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
)

const (
	msgData      byte = 0x01
	msgKeepalive byte = 0x02
)

var (
	ErrShortPlaintext = errors.New("udpaead: plaintext too short")
	ErrInvalidMsgType = errors.New("udpaead: invalid message type")
	ErrPayloadTooLong = errors.New("udpaead: payload length exceeds plaintext")
)

// packPlaintext encodes msgType, payload, and random padding into a single byte slice.
func packPlaintext(msgType byte, payload []byte, padLen int) ([]byte, error) {
	if padLen < 0 {
		padLen = 0
	}
	payLen := len(payload)
	totalLen := 1 + 2 + payLen + padLen
	buf := make([]byte, totalLen)

	buf[0] = msgType
	binary.BigEndian.PutUint16(buf[1:3], uint16(payLen))
	copy(buf[3:3+payLen], payload)

	if padLen > 0 {
		if _, err := rand.Read(buf[3+payLen:]); err != nil {
			return nil, fmt.Errorf("udpaead: generate padding: %w", err)
		}
	}
	return buf, nil
}

// unpackPlaintext extracts msgType, the actual payload, and verifies frame bounds.
func unpackPlaintext(pt []byte) (byte, []byte, error) {
	if len(pt) < 3 {
		return 0, nil, ErrShortPlaintext
	}
	msgType := pt[0]
	if msgType != msgData && msgType != msgKeepalive {
		return 0, nil, ErrInvalidMsgType
	}

	payLen := int(binary.BigEndian.Uint16(pt[1:3]))
	if len(pt) < 3+payLen {
		return 0, nil, ErrPayloadTooLong
	}

	payload := pt[3 : 3+payLen]
	return msgType, payload, nil
}

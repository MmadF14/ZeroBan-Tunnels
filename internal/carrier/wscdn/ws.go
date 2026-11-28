package wscdn

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

// RFC 6455 Opcodes
const (
	OpcodeContinuation = 0x0
	OpcodeText         = 0x1
	OpcodeBinary       = 0x2
	OpcodeClose        = 0x8
	OpcodePing         = 0x9
	OpcodePong         = 0xA

	wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

	maxFramePayload = 65536 // 64 KB, plenty for standard MTUs up to 9000
)

var (
	ErrFrameTooLarge    = errors.New("wscdn: websocket frame exceeds maximum supported size")
	ErrInvalidHandshake = errors.New("wscdn: invalid websocket handshake response")
)

// ReadFrame reads a single RFC 6455 WebSocket frame from r.
func ReadFrame(r io.Reader) (byte, []byte, error) {
	var header [2]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return 0, nil, err
	}

	opcode := header[0] & 0x0F
	isMasked := (header[1] & 0x80) != 0
	payloadLen := uint64(header[1] & 0x7F)

	if payloadLen == 126 {
		var extended [2]byte
		if _, err := io.ReadFull(r, extended[:]); err != nil {
			return 0, nil, err
		}
		payloadLen = uint64(binary.BigEndian.Uint16(extended[:]))
	} else if payloadLen == 127 {
		var extended [8]byte
		if _, err := io.ReadFull(r, extended[:]); err != nil {
			return 0, nil, err
		}
		payloadLen = binary.BigEndian.Uint64(extended[:])
	}

	if payloadLen > maxFramePayload {
		return 0, nil, ErrFrameTooLarge
	}

	var mask [4]byte
	if isMasked {
		if _, err := io.ReadFull(r, mask[:]); err != nil {
			return 0, nil, err
		}
	}

	payload := make([]byte, payloadLen)
	if payloadLen > 0 {
		if _, err := io.ReadFull(r, payload); err != nil {
			return 0, nil, err
		}
		if isMasked {
			for i := 0; i < len(payload); i++ {
				payload[i] ^= mask[i%4]
			}
		}
	}

	return opcode, payload, nil
}

// WriteFrame serializes and writes an RFC 6455 WebSocket frame to w.
func WriteFrame(w io.Writer, opcode byte, payload []byte, mask bool) error {
	payloadLen := len(payload)
	if payloadLen > maxFramePayload {
		return ErrFrameTooLarge
	}

	var buf bytes.Buffer
	buf.Grow(14 + payloadLen)

	// Byte 0: FIN (0x80) + opcode
	buf.WriteByte(0x80 | (opcode & 0x0F))

	// Byte 1 + extended length
	maskBit := byte(0x00)
	if mask {
		maskBit = 0x80
	}

	if payloadLen <= 125 {
		buf.WriteByte(maskBit | byte(payloadLen))
	} else if payloadLen <= 65535 {
		buf.WriteByte(maskBit | 126)
		var lenBytes [2]byte
		binary.BigEndian.PutUint16(lenBytes[:], uint16(payloadLen))
		buf.Write(lenBytes[:])
	} else {
		buf.WriteByte(maskBit | 127)
		var lenBytes [8]byte
		binary.BigEndian.PutUint64(lenBytes[:], uint64(payloadLen))
		buf.Write(lenBytes[:])
	}

	if mask {
		var maskKey [4]byte
		if _, err := rand.Read(maskKey[:]); err != nil {
			return fmt.Errorf("generate mask key: %w", err)
		}
		buf.Write(maskKey[:])

		masked := make([]byte, payloadLen)
		for i := 0; i < payloadLen; i++ {
			masked[i] = payload[i] ^ maskKey[i%4]
		}
		buf.Write(masked)
	} else {
		buf.Write(payload)
	}

	_, err := w.Write(buf.Bytes())
	return err
}

// ComputeAcceptKey computes the Sec-WebSocket-Accept response header.
func ComputeAcceptKey(challengeKey string) string {
	h := sha1.New()
	h.Write([]byte(challengeKey + wsGUID))
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

// ClientHandshake performs the HTTP client upgrade to WebSocket.
func ClientHandshake(conn net.Conn, host, path string, timeout time.Duration) error {
	if path == "" {
		path = "/zb-ws"
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}

	rawKey := make([]byte, 16)
	if _, err := rand.Read(rawKey); err != nil {
		return fmt.Errorf("generate ws key: %w", err)
	}
	wsKey := base64.StdEncoding.EncodeToString(rawKey)
	expectedAccept := ComputeAcceptKey(wsKey)

	req := fmt.Sprintf("GET %s HTTP/1.1\r\n"+
		"Host: %s\r\n"+
		"Upgrade: websocket\r\n"+
		"Connection: Upgrade\r\n"+
		"Sec-WebSocket-Key: %s\r\n"+
		"Sec-WebSocket-Version: 13\r\n"+
		"User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0\r\n"+
		"\r\n", path, host, wsKey)

	if timeout > 0 {
		_ = conn.SetDeadline(time.Now().Add(timeout))
		defer func() { _ = conn.SetDeadline(time.Time{}) }()
	}

	if _, err := conn.Write([]byte(req)); err != nil {
		return fmt.Errorf("send ws handshake: %w", err)
	}

	reader := bufio.NewReader(conn)
	resp, err := http.ReadResponse(reader, &http.Request{Method: "GET"})
	if err != nil {
		return fmt.Errorf("read ws handshake response: %w", err)
	}

	if resp.StatusCode != http.StatusSwitchingProtocols {
		return fmt.Errorf("%w: expected HTTP 101, got %d", ErrInvalidHandshake, resp.StatusCode)
	}

	if !strings.EqualFold(resp.Header.Get("Upgrade"), "websocket") {
		return fmt.Errorf("%w: missing or invalid Upgrade header", ErrInvalidHandshake)
	}

	accept := resp.Header.Get("Sec-WebSocket-Accept")
	if accept != expectedAccept {
		return fmt.Errorf("%w: accept key mismatch", ErrInvalidHandshake)
	}

	return nil
}

// ServerHandshake handles incoming HTTP request and upgrades to WebSocket.
// Returns (true, nil) if successfully upgraded. If the request is not a valid
// WebSocket upgrade or path doesn't match, returns (false, nil) so caller can serve decoy.
func ServerHandshake(conn net.Conn, expectedPath string, timeout time.Duration) (bool, error) {
	ok, _, err := ServerHandshakeReq(conn, expectedPath, timeout)
	return ok, err
}

// ServerHandshakeReq is like ServerHandshake but also returns the parsed HTTP request
// so unupgraded probe requests can be forwarded or handled with realistic decoy responses.
func ServerHandshakeReq(conn net.Conn, expectedPath string, timeout time.Duration) (bool, *http.Request, error) {
	if expectedPath == "" {
		expectedPath = "/zb-ws"
	}
	if !strings.HasPrefix(expectedPath, "/") {
		expectedPath = "/" + expectedPath
	}

	if timeout > 0 {
		_ = conn.SetDeadline(time.Now().Add(timeout))
		defer func() { _ = conn.SetDeadline(time.Time{}) }()
	}

	reader := bufio.NewReader(conn)
	req, err := http.ReadRequest(reader)
	if err != nil {
		return false, nil, err
	}

	// Validate path and upgrade headers
	reqPath := req.URL.Path
	if reqPath == "" {
		reqPath = "/"
	}

	if reqPath != expectedPath || !strings.EqualFold(req.Header.Get("Upgrade"), "websocket") {
		return false, req, nil
	}

	wsKey := req.Header.Get("Sec-WebSocket-Key")
	if wsKey == "" {
		return false, req, nil
	}

	accept := ComputeAcceptKey(wsKey)
	resp := fmt.Sprintf("HTTP/1.1 101 Switching Protocols\r\n"+
		"Upgrade: websocket\r\n"+
		"Connection: Upgrade\r\n"+
		"Sec-WebSocket-Accept: %s\r\n"+
		"\r\n", accept)

	if _, err := conn.Write([]byte(resp)); err != nil {
		return false, req, fmt.Errorf("write handshake response: %w", err)
	}

	return true, req, nil
}

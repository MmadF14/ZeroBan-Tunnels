package decoy

import (
	"bytes"
	"io"
	"net"
	"strings"
	"testing"
)

func TestDecoy_ServeEmbedded_Root(t *testing.T) {
	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	go func() {
		ServeRaw(srvConn, nil, "")
	}()

	// Send HTTP GET /
	req := "GET / HTTP/1.1\r\nHost: example.com\r\n\r\n"
	go func() {
		_, _ = clientConn.Write([]byte(req))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	if !strings.Contains(respStr, "200 OK") {
		t.Errorf("expected 200 OK, got: %s", respStr)
	}
	if !strings.Contains(respStr, "Server: nginx/1.24.0 (Ubuntu)") {
		t.Errorf("expected nginx server header, got: %s", respStr)
	}
	if !strings.Contains(respStr, "NovaEdge Cloud") {
		t.Errorf("expected NovaEdge Cloud portal HTML, got: %s", respStr)
	}
}

func TestDecoy_ServeEmbedded_NotFound(t *testing.T) {
	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	go func() {
		ServeRaw(srvConn, nil, "")
	}()

	// Send HTTP GET /random-probe
	req := "GET /random-probe HTTP/1.1\r\nHost: example.com\r\n\r\n"
	go func() {
		_, _ = clientConn.Write([]byte(req))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	if !strings.Contains(respStr, "404 Not Found") {
		t.Errorf("expected 404 Not Found, got: %s", respStr)
	}
	if !strings.Contains(respStr, "nginx/1.24.0 (Ubuntu)") {
		t.Errorf("expected nginx in 404 response, got: %s", respStr)
	}
}

func TestDecoy_ServeEmbedded_Health(t *testing.T) {
	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	go func() {
		ServeRaw(srvConn, nil, "")
	}()

	req := "GET /health HTTP/1.1\r\nHost: example.com\r\n\r\n"
	go func() {
		_, _ = clientConn.Write([]byte(req))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	if !strings.Contains(respStr, "200 OK") || !strings.Contains(respStr, "operational") {
		t.Errorf("expected 200 OK with operational status, got: %s", respStr)
	}
}

func TestDecoy_ServeEmbedded_InitialBytes(t *testing.T) {
	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	// Simulate initial 10 bytes already read into buffer by an auth validator
	initial := []byte("GET / HTTP")
	rest := "/1.1\r\nHost: test.org\r\n\r\n"

	go func() {
		ServeRaw(srvConn, initial, "")
	}()

	go func() {
		_, _ = clientConn.Write([]byte(rest))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	if !strings.Contains(respStr, "200 OK") || !strings.Contains(respStr, "NovaEdge Cloud") {
		t.Errorf("expected full HTTP request reconstructed from initial bytes, got: %s", respStr)
	}
}

func TestDecoy_ProxyToBackend(t *testing.T) {
	// 1. Create a dummy backend web server
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				buf := make([]byte, 1024)
				n, _ := c.Read(buf)
				if bytes.Contains(buf[:n], []byte("GET /custom")) {
					_, _ = c.Write([]byte("HTTP/1.1 200 OK\r\nServer: CustomBackend\r\nContent-Length: 12\r\n\r\nCustom Site!"))
				}
			}(conn)
		}
	}()

	// 2. Connect client to decoy
	backendAddr := ln.Addr().String()

	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	go func() {
		ServeRaw(srvConn, nil, backendAddr)
	}()

	go func() {
		_, _ = clientConn.Write([]byte("GET /custom HTTP/1.1\r\nHost: backend\r\n\r\n"))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	if !strings.Contains(respStr, "CustomBackend") || !strings.Contains(respStr, "Custom Site!") {
		t.Errorf("expected response from custom backend, got: %s", respStr)
	}
}

func TestDecoy_ProxyFallbackWhenBackendDown(t *testing.T) {
	// Non-existent backend port
	clientConn, srvConn := net.Pipe()
	defer clientConn.Close()

	go func() {
		ServeRaw(srvConn, nil, "127.0.0.1:59999")
	}()

	go func() {
		_, _ = clientConn.Write([]byte("GET / HTTP/1.1\r\nHost: backend\r\n\r\n"))
	}()

	resp, err := io.ReadAll(clientConn)
	if err != nil {
		t.Fatalf("read response failed: %v", err)
	}

	respStr := string(resp)
	// Must fall back to embedded portal
	if !strings.Contains(respStr, "200 OK") || !strings.Contains(respStr, "NovaEdge Cloud") {
		t.Errorf("expected fallback to embedded portal when backend down, got: %s", respStr)
	}
}

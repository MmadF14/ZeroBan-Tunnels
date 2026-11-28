package decoy

import (
	"bufio"
	"bytes"
	_ "embed"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

//go:embed portal.html
var portalHTML []byte

//go:embed not_found.html
var notFoundHTML []byte

const (
	serverHeader = "nginx/1.24.0 (Ubuntu)"
	dialTimeout  = 3 * time.Second
	ioTimeout    = 15 * time.Second
)

// Serve handles an unauthenticated or active probing connection.
// If decoyAddr is non-empty, it transparently proxies traffic to that target (e.g. local Nginx).
// If decoyAddr is empty or dialing fails, it serves the embedded high-fidelity camouflage web portal.
func Serve(conn net.Conn, initialBytes []byte, req *http.Request, decoyAddr string) {
	defer conn.Close()

	// 1. Transparent Reverse Proxy Fallback
	if decoyAddr != "" {
		if proxyToBackend(conn, initialBytes, req, decoyAddr) {
			return
		}
	}

	// 2. Embedded Camouflage Web Portal
	serveEmbedded(conn, initialBytes, req)
}

// ServeRaw is a convenience helper for raw TCP/TLS connections where initialBytes were consumed.
func ServeRaw(conn net.Conn, initialBytes []byte, decoyAddr string) {
	Serve(conn, initialBytes, nil, decoyAddr)
}

// ServeHTTP is a convenience helper when an HTTP request has already been parsed.
func ServeHTTP(conn net.Conn, req *http.Request, decoyAddr string) {
	Serve(conn, nil, req, decoyAddr)
}

func proxyToBackend(conn net.Conn, initialBytes []byte, req *http.Request, decoyAddr string) bool {
	decoyConn, err := net.DialTimeout("tcp", decoyAddr, dialTimeout)
	if err != nil {
		return false
	}
	defer decoyConn.Close()

	_ = conn.SetDeadline(time.Time{})
	_ = decoyConn.SetDeadline(time.Time{})

	// Write buffered request or initial bytes to backend
	if req != nil {
		if err := req.Write(decoyConn); err != nil {
			return false
		}
	} else if len(initialBytes) > 0 {
		if _, err := decoyConn.Write(initialBytes); err != nil {
			return false
		}
	}

	done := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(decoyConn, conn)
		done <- struct{}{}
	}()
	go func() {
		_, _ = io.Copy(conn, decoyConn)
		done <- struct{}{}
	}()

	select {
	case <-done:
	case <-time.After(ioTimeout):
	}
	return true
}

func serveEmbedded(conn net.Conn, initialBytes []byte, req *http.Request) {
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))

	// If no parsed request is given, attempt to parse one from initialBytes + conn
	if req == nil {
		var r io.Reader = conn
		if len(initialBytes) > 0 {
			r = io.MultiReader(bytes.NewReader(initialBytes), conn)
		}
		bufr := bufio.NewReader(r)
		parsed, err := http.ReadRequest(bufr)
		if err == nil {
			req = parsed
		}
	}

	nowStr := time.Now().UTC().Format(http.TimeFormat)

	if req == nil {
		// Non-HTTP raw probe: respond with standard Nginx 400 Bad Request
		const badReqBody = "<!DOCTYPE html>\n<html><head><title>400 Bad Request</title></head><body><center><h1>400 Bad Request</h1></center><hr><center>nginx/1.24.0 (Ubuntu)</center></body></html>\n"
		resp := fmt.Sprintf("HTTP/1.1 400 Bad Request\r\n"+
			"Server: %s\r\n"+
			"Date: %s\r\n"+
			"Content-Type: text/html\r\n"+
			"Content-Length: %d\r\n"+
			"Connection: close\r\n\r\n%s",
			serverHeader, nowStr, len(badReqBody), badReqBody)
		_, _ = conn.Write([]byte(resp))
		return
	}

	path := req.URL.Path
	if path == "" {
		path = "/"
	}

	switch {
	case path == "/" || path == "/index.html" || path == "/index.htm":
		// Serve embedded modern cloud portal
		writeHTTPResponse(conn, req.Method, 200, "OK", "text/html; charset=UTF-8", portalHTML, nowStr)

	case path == "/health" || path == "/status" || path == "/api/ping":
		// Realistic edge telemetry JSON endpoint
		jsonBody := []byte(`{"status":"operational","service":"edge-routing","region":"eu-central-04","uptime":"99.999%"}` + "\n")
		writeHTTPResponse(conn, req.Method, 200, "OK", "application/json", jsonBody, nowStr)

	case path == "/robots.txt":
		robots := []byte("User-agent: *\nDisallow: /private/\nDisallow: /admin/\n")
		writeHTTPResponse(conn, req.Method, 200, "OK", "text/plain", robots, nowStr)

	default:
		// Not found: serve realistic styled 404
		writeHTTPResponse(conn, req.Method, 404, "Not Found", "text/html; charset=UTF-8", notFoundHTML, nowStr)
	}
}

func writeHTTPResponse(conn net.Conn, method string, code int, status string, contentType string, body []byte, dateStr string) {
	head := fmt.Sprintf("HTTP/1.1 %d %s\r\n"+
		"Server: %s\r\n"+
		"Date: %s\r\n"+
		"Content-Type: %s\r\n"+
		"Content-Length: %d\r\n"+
		"ETag: \"65e23f9a-1c8a\"\r\n"+
		"Cache-Control: public, max-age=3600\r\n"+
		"Connection: close\r\n\r\n",
		code, status, serverHeader, dateStr, contentType, len(body))

	_ = conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	if _, err := conn.Write([]byte(head)); err != nil {
		return
	}

	if method != http.MethodHead && len(body) > 0 {
		_, _ = conn.Write(body)
	}
}

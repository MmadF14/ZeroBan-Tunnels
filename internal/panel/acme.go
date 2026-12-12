package panel

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"golang.org/x/crypto/acme/autocert"
)

// newACMEManager constructs an autocert.Manager for the given domain, email, and cache directory.
func newACMEManager(domain, email, cacheDir string) (*autocert.Manager, error) {
	domain = strings.TrimSpace(domain)
	if domain == "" {
		return nil, errors.New("acme: domain is required")
	}
	if cacheDir == "" {
		cacheDir = "/var/lib/zeroban/acme"
	}
	if err := os.MkdirAll(cacheDir, 0700); err != nil {
		return nil, err
	}
	return &autocert.Manager{
		Prompt:     autocert.AcceptTOS,
		HostPolicy: autocert.HostWhitelist(domain),
		Cache:      autocert.DirCache(cacheDir),
		Email:      strings.TrimSpace(email),
	}, nil
}

// buildACMETLSConfig returns a hardened TLS configuration backed by autocert.
func buildACMETLSConfig(mgr *autocert.Manager) *tls.Config {
	tc := mgr.TLSConfig()
	tc.MinVersion = tls.VersionTLS12
	return tc
}

// startACMEHTTPChallenge optionally binds :80 to answer Let's Encrypt HTTP-01 challenges.
// If port 80 is unavailable, it logs a warning and returns nil (TLS-ALPN-01 can still succeed on :443).
func startACMEHTTPChallenge(mgr *autocert.Manager, logger *slog.Logger) *http.Server {
	ln, err := net.Listen("tcp", ":80")
	if err != nil {
		logger.Warn("acme http-01 listener on :80 unavailable (will rely on tls-alpn-01 if on :443)",
			slog.String("err", err.Error()))
		return nil
	}
	srv := &http.Server{
		Handler:           mgr.HTTPHandler(nil),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Warn("acme http-01 server stopped", slog.String("err", err.Error()))
		}
	}()
	logger.Info("acme http-01 challenge listener active on :80")
	return srv
}

func stopACMEHTTPChallenge(ctx context.Context, srv *http.Server) {
	if srv != nil {
		_ = srv.Shutdown(ctx)
	}
}

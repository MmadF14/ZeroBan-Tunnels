package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"sync"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// CountersProvider returns data-plane statistics.
type CountersProvider interface {
	GetCounters(ctx context.Context, tunnelName string) (map[string]uint64, error)
}

// BanChecker verifies whether an IP is blocked in host firewall rules.
type BanChecker interface {
	CheckBan(ctx context.Context, peerIP netip.Addr) (BanReport, error)
}

// BanReport details ban-check results.
type BanReport struct {
	Banned       bool     `json:"banned"`
	MatchedRules []string `json:"matched_rules,omitempty"`
}

// ControlServerConfig configures the control API server.
type ControlServerConfig struct {
	TunnelName string
	Role       config.Role
	Secret     []byte
	ListenAddr string
}

// ControlServer hosts the authenticated mutual agent API.
type ControlServer struct {
	cfg      ControlServerConfig
	listener net.Listener
	server   *http.Server
	counters CountersProvider
	banCheck BanChecker
	logger   *slog.Logger
	mu       sync.Mutex
	running  bool
}

// NewControlServer creates a new ControlServer.
func NewControlServer(cfg ControlServerConfig, counters CountersProvider, banCheck BanChecker, logger *slog.Logger) *ControlServer {
	if logger == nil {
		logger = slog.Default()
	}
	s := &ControlServer{
		cfg:      cfg,
		counters: counters,
		banCheck: banCheck,
		logger:   logger.With(slog.String("subsystem", "control_server"), slog.String("tunnel", cfg.TunnelName)),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/v1/ping", s.authMiddleware(s.handlePing))
	mux.HandleFunc("/v1/clock", s.authMiddleware(s.handleClock))
	mux.HandleFunc("/v1/counters", s.authMiddleware(s.handleCounters))
	mux.HandleFunc("/v1/ban-check", s.authMiddleware(s.handleBanCheck))

	s.server = &http.Server{
		Handler:      mux,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
	}

	return s
}

// Start begins listening on the configured address.
func (s *ControlServer) Start() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.running {
		return errors.New("control server already running")
	}

	ln, err := net.Listen("tcp", s.cfg.ListenAddr)
	if err != nil {
		return fmt.Errorf("control server listen on %s: %w", s.cfg.ListenAddr, err)
	}
	s.listener = ln
	s.running = true

	go func() {
		if err := s.server.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.logger.Error("control server error", slog.String("err", err.Error()))
		}
	}()

	s.logger.Info("control server listening", slog.String("addr", ln.Addr().String()))
	return nil
}

// Addr returns the bound address of the server.
func (s *ControlServer) Addr() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.listener == nil {
		return s.cfg.ListenAddr
	}
	return s.listener.Addr().String()
}

// Stop gracefully shuts down the server.
func (s *ControlServer) Stop(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if !s.running {
		return nil
	}
	s.running = false
	return s.server.Shutdown(ctx)
}

func (s *ControlServer) authMiddleware(next func(http.ResponseWriter, *http.Request, []byte)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, `{"error":"failed to read body"}`, http.StatusBadRequest)
			return
		}
		// Reset body for potential reading downstream
		r.Body = io.NopCloser(bytes.NewBuffer(body))

		if err := VerifyRequest(r, s.cfg.Secret, body, time.Now()); err != nil {
			s.logger.Warn("control request auth failed",
				slog.String("path", r.URL.Path),
				slog.String("remote", r.RemoteAddr),
				slog.String("err", err.Error()),
			)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		next(w, r, body)
	}
}

// PingResponse is returned by /v1/ping.
type PingResponse struct {
	Pong         bool        `json:"pong"`
	Tunnel       string      `json:"tunnel"`
	Role         config.Role `json:"role"`
	ServerTimeMs int64       `json:"server_time_ms"`
}

func (s *ControlServer) handlePing(w http.ResponseWriter, r *http.Request, _ []byte) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	resp := PingResponse{
		Pong:         true,
		Tunnel:       s.cfg.TunnelName,
		Role:         s.cfg.Role,
		ServerTimeMs: time.Now().UnixMilli(),
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

// ClockResponse is returned by /v1/clock.
type ClockResponse struct {
	ServerTimeNs int64 `json:"server_time_ns"`
}

func (s *ControlServer) handleClock(w http.ResponseWriter, r *http.Request, _ []byte) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	resp := ClockResponse{
		ServerTimeNs: time.Now().UnixNano(),
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

// CountersResponse is returned by /v1/counters.
type CountersResponse struct {
	Counters map[string]uint64 `json:"counters"`
}

func (s *ControlServer) handleCounters(w http.ResponseWriter, r *http.Request, _ []byte) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	var cnts map[string]uint64
	if s.counters != nil {
		var err error
		cnts, err = s.counters.GetCounters(r.Context(), s.cfg.TunnelName)
		if err != nil {
			s.logger.Error("failed to get counters", slog.String("err", err.Error()))
			http.Error(w, `{"error":"failed to get counters"}`, http.StatusInternalServerError)
			return
		}
	}
	if cnts == nil {
		cnts = make(map[string]uint64)
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(CountersResponse{Counters: cnts})
}

// BanCheckRequest is the body of POST /v1/ban-check.
type BanCheckRequest struct {
	PeerIP string `json:"peer_ip"`
}

func (s *ControlServer) handleBanCheck(w http.ResponseWriter, r *http.Request, body []byte) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	var req BanCheckRequest
	if len(body) > 0 {
		_ = json.Unmarshal(body, &req)
	}

	var ip netip.Addr
	if req.PeerIP != "" {
		parsed, err := netip.ParseAddr(req.PeerIP)
		if err != nil {
			http.Error(w, `{"error":"invalid peer_ip"}`, http.StatusBadRequest)
			return
		}
		ip = parsed
	} else {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err == nil {
			ip, _ = netip.ParseAddr(host)
		}
	}

	var rep BanReport
	if s.banCheck != nil && ip.IsValid() {
		var err error
		rep, err = s.banCheck.CheckBan(r.Context(), ip)
		if err != nil {
			s.logger.Error("failed to check ban", slog.String("err", err.Error()))
			http.Error(w, `{"error":"failed to check ban"}`, http.StatusInternalServerError)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(rep)
}

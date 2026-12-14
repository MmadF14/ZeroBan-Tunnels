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
	"strings"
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
	TunnelName  string
	Role        config.Role
	Secret      []byte
	ListenAddr  string
	TelegramURL string // optional override for tests; defaults to "https://api.telegram.org"
}

// ControlServer hosts the authenticated mutual agent API.
type ControlServer struct {
	cfg        ControlServerConfig
	listener   net.Listener
	server     *http.Server
	counters   CountersProvider
	banCheck   BanChecker
	configSync ConfigSyncer
	logger     *slog.Logger
	mu         sync.Mutex
	running    bool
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
	mux.HandleFunc("/v1/alert-relay", s.authMiddleware(s.handleAlertRelay))
	mux.HandleFunc("/v1/config-sync", s.authMiddleware(s.handleConfigSync))
	mux.HandleFunc("/v1/config-sync/commit", s.authMiddleware(s.handleConfigSyncCommit))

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

// AlertRelayRequest contains parameters for relaying a Telegram alert.
type AlertRelayRequest struct {
	BotToken  string `json:"bot_token"`
	ChatID    string `json:"chat_id"`
	Text      string `json:"text"`
	ParseMode string `json:"parse_mode,omitempty"`
}

// AlertRelayResponse is returned by /v1/alert-relay.
type AlertRelayResponse struct {
	Success bool   `json:"success"`
	Error   string `json:"error,omitempty"`
}

func (s *ControlServer) handleAlertRelay(w http.ResponseWriter, r *http.Request, body []byte) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	var req AlertRelayRequest
	if err := json.Unmarshal(body, &req); err != nil {
		http.Error(w, `{"error":"invalid json body"}`, http.StatusBadRequest)
		return
	}
	if req.BotToken == "" || req.ChatID == "" || req.Text == "" {
		http.Error(w, `{"error":"bot_token, chat_id, and text are required"}`, http.StatusBadRequest)
		return
	}

	tgBase := s.cfg.TelegramURL
	if tgBase == "" {
		tgBase = "https://api.telegram.org"
	}
	tgURL := fmt.Sprintf("%s/bot%s/sendMessage", strings.TrimRight(tgBase, "/"), req.BotToken)

	payload := map[string]string{
		"chat_id": req.ChatID,
		"text":    req.Text,
	}
	if req.ParseMode != "" {
		payload["parse_mode"] = req.ParseMode
	}
	payloadBytes, _ := json.Marshal(payload)

	httpReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, tgURL, bytes.NewReader(payloadBytes))
	if err != nil {
		s.logger.Error("failed to create telegram request", slog.String("err", err.Error()))
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(AlertRelayResponse{Success: false, Error: err.Error()})
		return
	}
	httpReq.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(httpReq)
	if err != nil {
		s.logger.Warn("telegram relay request failed", slog.String("err", err.Error()))
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(AlertRelayResponse{Success: false, Error: err.Error()})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(resp.Body)
		errStr := fmt.Sprintf("telegram api returned HTTP %d: %s", resp.StatusCode, string(respBody))
		s.logger.Warn("telegram relay api error", slog.String("err", errStr))
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(AlertRelayResponse{Success: false, Error: errStr})
		return
	}

	s.logger.Info("relayed telegram alert successfully", slog.String("chat_id", req.ChatID))
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(AlertRelayResponse{Success: true})
}

// SetConfigSyncer attaches a ConfigSyncer to handle safe remote config sync requests.
func (s *ControlServer) SetConfigSyncer(cs ConfigSyncer) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.configSync = cs
}

func (s *ControlServer) handleConfigSync(w http.ResponseWriter, r *http.Request, body []byte) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	s.mu.Lock()
	syncer := s.configSync
	s.mu.Unlock()
	if syncer == nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotImplemented)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "config sync not enabled on peer"})
		return
	}
	var req ConfigSyncRequest
	if err := json.Unmarshal(body, &req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid json"})
		return
	}
	resp, err := syncer.StageSync(r.Context(), s.cfg.TunnelName, req)
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(ConfigSyncResponse{Accepted: false, TxID: req.TxID, Error: err.Error()})
		return
	}
	_ = json.NewEncoder(w).Encode(resp)
}

func (s *ControlServer) handleConfigSyncCommit(w http.ResponseWriter, r *http.Request, body []byte) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
		return
	}
	s.mu.Lock()
	syncer := s.configSync
	s.mu.Unlock()
	if syncer == nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotImplemented)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "config sync not enabled on peer"})
		return
	}
	var req ConfigCommitRequest
	if err := json.Unmarshal(body, &req); err != nil || req.TxID == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "valid tx_id required"})
		return
	}
	if err := syncer.CommitSync(r.Context(), s.cfg.TunnelName, req.TxID); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"committed": true, "tx_id": req.TxID})
}

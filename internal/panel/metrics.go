package panel

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/diag"
)

var panelStartTime = time.Now()

// handleMetrics exposes Prometheus-compatible metrics in text exposition format.
// Access is granted either via a valid panel session cookie or via an optional
// Bearer token stored in the "metrics_token" setting.
func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMetrics(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	ctx := r.Context()
	tunnels, err := s.store.ListTunnels(ctx)
	if err != nil {
		http.Error(w, "failed to load tunnels", http.StatusInternalServerError)
		return
	}
	forwards, _ := s.store.ListForwards(ctx)

	var b strings.Builder
	b.WriteString("# HELP zeroban_process_uptime_seconds Seconds since panel process started.\n")
	b.WriteString("# TYPE zeroban_process_uptime_seconds gauge\n")
	fmt.Fprintf(&b, "zeroban_process_uptime_seconds %.2f\n", time.Since(panelStartTime).Seconds())

	b.WriteString("# HELP zeroban_go_goroutines Number of active goroutines.\n")
	b.WriteString("# TYPE zeroban_go_goroutines gauge\n")
	fmt.Fprintf(&b, "zeroban_go_goroutines %d\n", runtime.NumGoroutine())

	b.WriteString("# HELP zeroban_tunnels_total Total number of configured tunnels.\n")
	b.WriteString("# TYPE zeroban_tunnels_total gauge\n")
	fmt.Fprintf(&b, "zeroban_tunnels_total %d\n", len(tunnels))

	b.WriteString("# HELP zeroban_forwards_total Total number of configured port forwards.\n")
	b.WriteString("# TYPE zeroban_forwards_total gauge\n")
	fmt.Fprintf(&b, "zeroban_forwards_total %d\n", len(forwards))

	if ct, err := diag.NewConntrackCollector().Collect(ctx, nil); err == nil {
		b.WriteString("# HELP zeroban_conntrack_count Active netfilter conntrack entries.\n")
		b.WriteString("# TYPE zeroban_conntrack_count gauge\n")
		fmt.Fprintf(&b, "zeroban_conntrack_count %d\n", ct.Count)
		b.WriteString("# HELP zeroban_conntrack_max Maximum netfilter conntrack table size.\n")
		b.WriteString("# TYPE zeroban_conntrack_max gauge\n")
		fmt.Fprintf(&b, "zeroban_conntrack_max %d\n", ct.Max)
	}

	b.WriteString("# HELP zeroban_tunnel_enabled Whether a tunnel is enabled (1) or disabled (0).\n")
	b.WriteString("# TYPE zeroban_tunnel_enabled gauge\n")
	b.WriteString("# HELP zeroban_tunnel_rx_bytes_total Cumulative received bytes on the tunnel.\n")
	b.WriteString("# TYPE zeroban_tunnel_rx_bytes_total counter\n")
	b.WriteString("# HELP zeroban_tunnel_tx_bytes_total Cumulative transmitted bytes on the tunnel.\n")
	b.WriteString("# TYPE zeroban_tunnel_tx_bytes_total counter\n")
	b.WriteString("# HELP zeroban_tunnel_backup_active Whether the tunnel is currently running on its backup method (1) or primary (0).\n")
	b.WriteString("# TYPE zeroban_tunnel_backup_active gauge\n")

	for _, t := range tunnels {
		labels := fmt.Sprintf(`tunnel=%q,role=%q,method=%q`, t.Name, string(t.Role), string(t.EffectiveMethod()))
		en := 0
		if t.Enabled {
			en = 1
		}
		bak := 0
		if t.ActiveMode == "backup" {
			bak = 1
		}
		fmt.Fprintf(&b, "zeroban_tunnel_enabled{%s} %d\n", labels, en)
		fmt.Fprintf(&b, "zeroban_tunnel_rx_bytes_total{%s} %d\n", labels, t.RxBytes)
		fmt.Fprintf(&b, "zeroban_tunnel_tx_bytes_total{%s} %d\n", labels, t.TxBytes)
		fmt.Fprintf(&b, "zeroban_tunnel_backup_active{%s} %d\n", labels, bak)
	}

	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(b.String()))
}

func (s *Server) authorizeMetrics(r *http.Request) bool {
	// 1. Valid panel session cookie
	if c, err := r.Cookie(SessionCookieName); err == nil && c.Value != "" {
		if _, ok := s.sessionMgr.ValidateSession(c.Value); ok {
			return true
		}
	}
	// 2. Optional Bearer token from settings ("metrics_token")
	authz := r.Header.Get("Authorization")
	if strings.HasPrefix(authz, "Bearer ") {
		got := strings.TrimSpace(strings.TrimPrefix(authz, "Bearer "))
		if got != "" {
			if want, err := s.store.GetSetting(r.Context(), "metrics_token"); err == nil && want != "" {
				if subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1 {
					return true
				}
			}
		}
	}
	return false
}

// handleGetTunnelMetrics returns historical metric samples for a tunnel over the requested window.
func (s *Server) handleGetTunnelMetrics(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		s.writeError(w, http.StatusBadRequest, "invalid tunnel id")
		return
	}
	hours := 24
	if hStr := r.URL.Query().Get("hours"); hStr != "" {
		if h, pErr := strconv.Atoi(hStr); pErr == nil && h >= 1 && h <= 168 {
			hours = h
		}
	}
	since := time.Now().Add(-time.Duration(hours) * time.Hour)
	pts, err := s.store.ListMetrics(r.Context(), id, since, 1000)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load metrics")
		return
	}
	if pts == nil {
		pts = []config.MetricPoint{}
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(pts)
}

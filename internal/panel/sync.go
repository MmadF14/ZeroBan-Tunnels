package panel

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// handleSyncTunnelConfig pushes a config update to the paired peer over the authenticated
// control channel with an automatic rollback timer, then applies it locally.
func (s *Server) handleSyncTunnelConfig(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		s.writeError(w, http.StatusBadRequest, "invalid tunnel id")
		return
	}

	t, err := s.store.GetTunnel(r.Context(), id)
	if err != nil {
		s.writeError(w, http.StatusNotFound, "tunnel not found")
		return
	}

	var req agent.ConfigSyncRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		s.writeError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	if req.RollbackSec <= 0 {
		req.RollbackSec = 25
	}
	if req.TxID == "" {
		b := make([]byte, 8)
		_, _ = rand.Read(b)
		req.TxID = hex.EncodeToString(b)
	}

	peerIP, err := peerTunnelIP(t.Subnet, t.Role)
	if err != nil {
		s.writeError(w, http.StatusBadRequest, fmt.Sprintf("invalid tunnel subnet: %v", err))
		return
	}

	peerAddr := net.JoinHostPort(peerIP.String(), strconv.Itoa(config.DefaultAgentPort))
	client := agent.NewControlClient(peerAddr, t.Secret, 8*time.Second)

	resp, err := client.PushConfigSync(r.Context(), req)
	if err != nil || !resp.Accepted {
		errMsg := "peer rejected sync"
		if err != nil {
			errMsg = err.Error()
		} else if resp.Error != "" {
			errMsg = resp.Error
		}
		s.writeError(w, http.StatusBadGateway, "peer config sync failed: "+errMsg)
		return
	}

	// Stage locally using the same SafeConfigSyncer pattern
	localSyncer := agent.NewSafeConfigSyncer(s.store, nil, s.logger)
	if _, err := localSyncer.StageSync(r.Context(), t.Name, req); err != nil {
		s.writeError(w, http.StatusInternalServerError, "local config sync stage failed: "+err.Error())
		return
	}

	// Verify peer comes back over the tunnel before committing
	verified := false
	for i := 0; i < 6; i++ {
		time.Sleep(1500 * time.Millisecond)
		if _, pingErr := client.Ping(r.Context()); pingErr == nil {
			verified = true
			break
		}
	}

	if verified {
		_ = client.CommitConfigSync(r.Context(), req.TxID)
		_ = localSyncer.CommitSync(r.Context(), t.Name, req.TxID)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"synced":       true,
			"committed":    true,
			"tx_id":        req.TxID,
			"rollback_sec": resp.RollbackSec,
			"message":      "Config synced and verified on both peers",
		})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusAccepted)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"synced":       false,
		"committed":    false,
		"tx_id":        req.TxID,
		"rollback_sec": resp.RollbackSec,
		"message":      "Peer did not respond after change; both sides will auto-rollback",
	})
}

func peerTunnelIP(subnet string, role config.Role) (netip.Addr, error) {
	pfx, err := netip.ParsePrefix(subnet)
	if err != nil {
		return netip.Addr{}, err
	}
	base := pfx.Masked().Addr()
	if role == config.RoleIran {
		return base.Next().Next(), nil // .2 = kharej
	}
	return base.Next(), nil // .1 = iran
}

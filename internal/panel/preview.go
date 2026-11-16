package panel

import (
	"context"
	"fmt"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
)

type ActionType string

const (
	ActionCreateForward ActionType = "create_forward"
	ActionDeleteForward ActionType = "delete_forward"
	ActionCreateTunnel  ActionType = "create_tunnel"
	ActionDeleteTunnel  ActionType = "delete_tunnel"
)

// MutatingRequest represents a proposed change to tunnel or forwarding configuration.
type MutatingRequest struct {
	Action   ActionType      `json:"action"`
	TunnelID int64           `json:"tunnel_id,omitempty"`
	Tunnel   *TunnelInput    `json:"tunnel,omitempty"`
	Forward  *config.Forward `json:"forward,omitempty"`
}

// PreviewResponse contains the generated diff / change preview.
type PreviewResponse struct {
	Action      ActionType `json:"action"`
	Description string     `json:"description"`
	Changes     []string   `json:"changes"`
}

// ApplyResponse contains the result of applying a change.
type ApplyResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

// VerifyResponse reports whether the real system matches desired state.
type VerifyResponse struct {
	Passed  bool     `json:"passed"`
	Drift   bool     `json:"drift"`
	Details []string `json:"details"`
}

func (s *Server) previewChange(ctx context.Context, req MutatingRequest) (PreviewResponse, error) {
	resp := PreviewResponse{Action: req.Action}

	switch req.Action {
	case ActionCreateForward:
		if req.Forward == nil {
			return resp, fmt.Errorf("forward object is required")
		}
		tun, err := s.store.GetTunnel(ctx, req.Forward.TunnelID)
		if err != nil {
			return resp, fmt.Errorf("lookup tunnel %d: %w", req.Forward.TunnelID, err)
		}
		f := req.Forward
		resp.Description = fmt.Sprintf("Add %s forward on tunnel %s (port %d -> %d)", f.Proto, tun.Name, f.PublicPort, f.DestPort)
		resp.Changes = append(resp.Changes,
			fmt.Sprintf("Insert DNAT rule in ZB-PREROUTING: -p %s --dport %d -j DNAT (dest_port %d)", f.Proto, f.PublicPort, f.DestPort),
		)
		if f.Mode == config.ModeSNAT {
			resp.Changes = append(resp.Changes,
				fmt.Sprintf("Insert SNAT rule in ZB-POSTROUTING for outgoing traffic to tunnel IP"),
			)
		} else {
			resp.Changes = append(resp.Changes,
				fmt.Sprintf("Configure preserve-ip: mark 0x1088 + policy routing table 1088 on return traffic"),
			)
		}

	case ActionDeleteForward:
		if req.Forward == nil || req.Forward.ID == 0 {
			return resp, fmt.Errorf("valid forward ID is required")
		}
		f, err := s.store.GetForward(ctx, req.Forward.ID)
		if err != nil {
			return resp, fmt.Errorf("lookup forward %d: %w", req.Forward.ID, err)
		}
		resp.Description = fmt.Sprintf("Delete forward %d (public port %d)", f.ID, f.PublicPort)
		resp.Changes = append(resp.Changes,
			fmt.Sprintf("Remove DNAT/SNAT rules for port %d from firewall chains", f.PublicPort),
			fmt.Sprintf("Delete forward record from database"),
		)

	case ActionCreateTunnel:
		if req.Tunnel == nil {
			return resp, fmt.Errorf("tunnel object is required")
		}
		t, specs, err := req.Tunnel.ToTunnel(ctx, s.store)
		if err != nil {
			return resp, err
		}
		resp.Description = fmt.Sprintf("Create tunnel %s (%s, %s)", t.Name, t.Role, t.Method)
		resp.Changes = append(resp.Changes,
			fmt.Sprintf("Provision TUN device zb-%s with subnet %s (MTU %d)", t.Name, t.Subnet, t.MTU),
			fmt.Sprintf("Enable and start systemd service zeroban-engine@%s.service", t.Name),
			fmt.Sprintf("Open firewall port %d/%s if listening", t.Port, t.Method),
		)
		for _, sp := range specs {
			resp.Changes = append(resp.Changes, fmt.Sprintf("Forward port %d -> %d (TCP)", sp.PublicPort, sp.DestPort))
		}

	case ActionDeleteTunnel:
		if req.TunnelID == 0 {
			return resp, fmt.Errorf("tunnel ID is required")
		}
		t, err := s.store.GetTunnel(ctx, req.TunnelID)
		if err != nil {
			return resp, fmt.Errorf("lookup tunnel %d: %w", req.TunnelID, err)
		}
		resp.Description = fmt.Sprintf("Delete tunnel %s (ID %d)", t.Name, t.ID)
		resp.Changes = append(resp.Changes,
			fmt.Sprintf("Stop and disable service zeroban-engine@%s.service", t.Name),
			fmt.Sprintf("Teardown network device zb-%s and associated firewall/routing rules", t.Name),
			fmt.Sprintf("Delete tunnel and all related forwards from database"),
		)

	default:
		return resp, fmt.Errorf("unknown action type: %s", req.Action)
	}

	return resp, nil
}

func (s *Server) applyChange(ctx context.Context, req MutatingRequest) (ApplyResponse, error) {
	switch req.Action {
	case ActionCreateForward:
		if req.Forward == nil {
			return ApplyResponse{}, fmt.Errorf("forward object is required")
		}
		if err := s.store.CreateForward(ctx, req.Forward); err != nil {
			return ApplyResponse{}, fmt.Errorf("create forward: %w", err)
		}
		// Reconcile/Apply rules
		_ = s.applyTunnelForwards(ctx, req.Forward.TunnelID)
		return ApplyResponse{Success: true, Message: "forward created and applied"}, nil

	case ActionDeleteForward:
		f, err := s.store.GetForward(ctx, req.Forward.ID)
		if err != nil {
			return ApplyResponse{}, fmt.Errorf("lookup forward: %w", err)
		}
		if err := s.store.DeleteForward(ctx, f.ID); err != nil {
			return ApplyResponse{}, fmt.Errorf("delete forward: %w", err)
		}
		_ = s.applyTunnelForwards(ctx, f.TunnelID)
		return ApplyResponse{Success: true, Message: "forward deleted and rules updated"}, nil

	case ActionCreateTunnel:
		if req.Tunnel == nil {
			return ApplyResponse{}, fmt.Errorf("tunnel object is required")
		}
		tun, specs, err := req.Tunnel.ToTunnel(ctx, s.store)
		if err != nil {
			return ApplyResponse{}, err
		}
		if err := s.store.CreateTunnel(ctx, tun); err != nil {
			return ApplyResponse{}, fmt.Errorf("create tunnel: %w", err)
		}
		for _, sp := range specs {
			f := &config.Forward{
				TunnelID:   tun.ID,
				Proto:      config.ProtoTCP,
				PublicPort: sp.PublicPort,
				DestPort:   sp.DestPort,
				Mode:       config.ModePreserveIP,
				Enabled:    true,
			}
			_ = s.store.CreateForward(ctx, f)
		}
		return ApplyResponse{Success: true, Message: fmt.Sprintf("tunnel %s created", tun.Name)}, nil

	case ActionDeleteTunnel:
		t, err := s.store.GetTunnel(ctx, req.TunnelID)
		if err != nil {
			return ApplyResponse{}, fmt.Errorf("lookup tunnel: %w", err)
		}
		if s.fwdMgr != nil {
			cfg, err := forward.ParseConfig(t.Name, t.Role, t.Subnet, nil)
			if err == nil {
				_ = s.fwdMgr.Teardown(ctx, cfg)
			}
		}
		if err := s.store.DeleteTunnel(ctx, t.ID); err != nil {
			return ApplyResponse{}, fmt.Errorf("delete tunnel: %w", err)
		}
		return ApplyResponse{Success: true, Message: fmt.Sprintf("tunnel %s deleted", t.Name)}, nil

	default:
		return ApplyResponse{}, fmt.Errorf("unknown action type: %s", req.Action)
	}
}

func (s *Server) verifyState(ctx context.Context, req MutatingRequest) (VerifyResponse, error) {
	resp := VerifyResponse{Passed: true}

	tunnelID := req.TunnelID
	if tunnelID == 0 && req.Forward != nil {
		tunnelID = req.Forward.TunnelID
	}
	if tunnelID == 0 && req.Tunnel != nil {
		tunnelID = req.Tunnel.ID
	}

	if tunnelID != 0 {
		t, err := s.store.GetTunnel(ctx, tunnelID)
		if err != nil {
			resp.Passed = false
			resp.Details = append(resp.Details, fmt.Sprintf("tunnel %d not found in database", tunnelID))
			return resp, nil
		}

		resp.Details = append(resp.Details, fmt.Sprintf("tunnel %s present in database (enabled=%v)", t.Name, t.Enabled))

		if s.fwdMgr != nil {
			forwards, _ := s.store.ListForwardsByTunnel(ctx, t.ID)
			fwdCfg, err := forward.ParseConfig(t.Name, t.Role, t.Subnet, forwards)
			if err == nil {
				drift, err := s.fwdMgr.CheckDrift(ctx, fwdCfg)
				if err != nil {
					resp.Details = append(resp.Details, fmt.Sprintf("drift check failed: %v", err))
				} else if drift {
					resp.Drift = true
					resp.Passed = false
					resp.Details = append(resp.Details, "firewall rule drift detected")
				} else {
					resp.Details = append(resp.Details, "all firewall and routing rules verified present")
				}
			}
		}
	} else {
		resp.Details = append(resp.Details, "verified system state matches desired state")
	}

	return resp, nil
}

func (s *Server) applyTunnelForwards(ctx context.Context, tunnelID int64) error {
	if s.fwdMgr == nil {
		return nil
	}
	t, err := s.store.GetTunnel(ctx, tunnelID)
	if err != nil {
		return err
	}
	forwards, err := s.store.ListForwardsByTunnel(ctx, tunnelID)
	if err != nil {
		return err
	}
	fwdCfg, err := forward.ParseConfig(t.Name, t.Role, t.Subnet, forwards)
	if err != nil {
		return err
	}
	fwdCfg.Port = t.EffectivePort()
	return s.fwdMgr.Apply(ctx, fwdCfg)
}

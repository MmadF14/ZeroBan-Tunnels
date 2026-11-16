package diag

import (
	"context"

	"github.com/MmadF14/zeroban-tunnels/internal/forward"
)

type RuleCheckResult struct {
	Present bool   `json:"present"`
	Drift   bool   `json:"drift"`
	Message string `json:"message,omitempty"`
}

// CheckTunnelRules checks if firewall rules and policy routes match desired state.
func CheckTunnelRules(ctx context.Context, mgr *forward.Manager, cfg forward.Config) (RuleCheckResult, error) {
	drift, err := mgr.CheckDrift(ctx, cfg)
	if err != nil {
		return RuleCheckResult{Present: false, Drift: true, Message: err.Error()}, err
	}
	if drift {
		return RuleCheckResult{
			Present: false,
			Drift:   true,
			Message: "firewall rules or policy routing drift detected",
		}, nil
	}
	return RuleCheckResult{
		Present: true,
		Drift:   false,
		Message: "all forwarding and routing rules are present",
	}, nil
}

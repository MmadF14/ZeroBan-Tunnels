package diag

import (
	"context"
	"net/netip"
)

// BanDetectorResult details firewall rule analysis for blocked peer IPs.
type BanDetectorResult struct {
	Banned       bool     `json:"banned"`
	Reason       string   `json:"reason,omitempty"`
	MatchedRules []string `json:"matched_rules,omitempty"`
}

// BanDetector scans firewall rules on the host to check if a tunnel IP is blocked.
type BanDetector interface {
	DetectBan(ctx context.Context, peerIP netip.Addr) (BanDetectorResult, error)
}

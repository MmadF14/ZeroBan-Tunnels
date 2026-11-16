//go:build linux

package diag

import (
	"context"
	"fmt"
	"net/netip"
	"strings"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

// SystemBanDetector scans Linux iptables and nftables for rules blocking peer IP.
type SystemBanDetector struct{}

// NewBanDetector creates a new BanDetector for Linux.
func NewBanDetector() BanDetector {
	return &SystemBanDetector{}
}

func (d *SystemBanDetector) DetectBan(ctx context.Context, peerIP netip.Addr) (BanDetectorResult, error) {
	ipStr := peerIP.String()
	var matched []string

	// 1. Scan iptables INPUT chain
	out, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-S", "INPUT")
	if err == nil {
		lines := strings.Split(string(out), "\n")
		for _, line := range lines {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			if (strings.Contains(trimmed, "-j DROP") || strings.Contains(trimmed, "-j REJECT")) &&
				(strings.Contains(trimmed, ipStr+"/32") || strings.Contains(trimmed, "-s "+ipStr+" ") || strings.HasSuffix(trimmed, "-s "+ipStr)) {
				matched = append(matched, trimmed)
			}
		}
	}

	// 2. Scan nftables if present
	nftOut, err := sysutil.Run(ctx, 5*time.Second, "nft", "list", "ruleset")
	if err == nil {
		lines := strings.Split(string(nftOut), "\n")
		for _, line := range lines {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			if (strings.Contains(trimmed, "drop") || strings.Contains(trimmed, "reject")) &&
				strings.Contains(trimmed, ipStr) {
				matched = append(matched, "nft: "+trimmed)
			}
		}
	}

	if len(matched) > 0 {
		return BanDetectorResult{
			Banned:       true,
			Reason:       fmt.Sprintf("found %d blocking firewall rule(s) matching peer IP %s", len(matched), ipStr),
			MatchedRules: matched,
		}, nil
	}

	return BanDetectorResult{Banned: false}, nil
}

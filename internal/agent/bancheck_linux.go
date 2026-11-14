//go:build linux

package agent

import (
	"context"
	"net/netip"
	"strings"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

// IPTablesBanChecker inspects the host iptables INPUT chain for rules blocking a given IP.
type IPTablesBanChecker struct{}

func (b *IPTablesBanChecker) CheckBan(ctx context.Context, peerIP netip.Addr) (BanReport, error) {
	out, err := sysutil.Run(ctx, 5*time.Second, "iptables", "-S", "INPUT")
	if err != nil {
		return BanReport{}, err
	}

	ipStr := peerIP.String()
	lines := strings.Split(string(out), "\n")
	var matched []string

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

	return BanReport{
		Banned:       len(matched) > 0,
		MatchedRules: matched,
	}, nil
}

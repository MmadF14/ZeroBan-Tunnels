//go:build !linux

package agent

import (
	"context"
	"net/netip"
)

// IPTablesBanChecker is a stub ban checker for non-Linux hosts.
type IPTablesBanChecker struct{}

func (b *IPTablesBanChecker) CheckBan(ctx context.Context, peerIP netip.Addr) (BanReport, error) {
	return BanReport{Banned: false}, nil
}

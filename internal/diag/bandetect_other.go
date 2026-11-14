//go:build !linux

package diag

import (
	"context"
	"net/netip"
)

// SystemBanDetector is a stub BanDetector for non-Linux platforms.
type SystemBanDetector struct{}

// NewBanDetector creates a new stub BanDetector.
func NewBanDetector() BanDetector {
	return &SystemBanDetector{}
}

func (d *SystemBanDetector) DetectBan(ctx context.Context, peerIP netip.Addr) (BanDetectorResult, error) {
	return BanDetectorResult{Banned: false}, nil
}

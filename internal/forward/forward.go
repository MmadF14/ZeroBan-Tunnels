package forward

import (
	"errors"
	"fmt"
	"net/netip"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

const (
	DefaultMark    = 0x1088
	DefaultTableID = 1088
)

var (
	ErrUnsupported = errors.New("forward: only supported on Linux")
)

// Accounting holds packet and byte statistics for a forward.
type Accounting struct {
	Packets uint64 `json:"packets"`
	Bytes   uint64 `json:"bytes"`
}

// Config describes the forwarding and policy-routing configuration for a tunnel.
type Config struct {
	TunnelName string
	Role       config.Role
	Subnet     string
	Forwards   []config.Forward
	Mark       uint32
	TableID    int

	IranIP   netip.Addr
	KharejIP netip.Addr
}

// ParseConfig validates and resolves Config parameters from a tunnel configuration.
func ParseConfig(tunnelName string, role config.Role, subnetStr string, forwards []config.Forward) (Config, error) {
	if tunnelName == "" {
		return Config{}, errors.New("forward: tunnel name cannot be empty")
	}
	if role != config.RoleIran && role != config.RoleKharej {
		return Config{}, fmt.Errorf("forward: invalid role %q", role)
	}

	subnet, err := netip.ParsePrefix(subnetStr)
	if err != nil {
		return Config{}, fmt.Errorf("forward: invalid subnet %q: %w", subnetStr, err)
	}

	var iranIP, kharejIP netip.Addr
	if role == config.RoleIran {
		iranIP, kharejIP, err = tun.AddrsFromSubnet(subnet, tun.SideIran)
	} else {
		kharejIP, iranIP, err = tun.AddrsFromSubnet(subnet, tun.SideKharej)
	}
	if err != nil {
		return Config{}, err
	}

	return Config{
		TunnelName: tunnelName,
		Role:       role,
		Subnet:     subnetStr,
		Forwards:   forwards,
		Mark:       DefaultMark,
		TableID:    DefaultTableID,
		IranIP:     iranIP,
		KharejIP:   kharejIP,
	}, nil
}

// IfaceName returns the L3 network interface device name for this tunnel (e.g. "zb-t1").
func (c Config) IfaceName() string {
	return tun.IfacePrefix + c.TunnelName
}

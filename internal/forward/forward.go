package forward

import (
	"errors"
	"fmt"
	"hash/fnv"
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

// PeerConfig represents a Kharej destination peer for multi-peer spreading.
type PeerConfig struct {
	ID          int64      `json:"id"`
	Name        string     `json:"name"`
	IP          netip.Addr `json:"ip"`
	Port        int        `json:"port"`
	DailyBudget uint64     `json:"daily_budget"` // 0 = unlimited bytes
	UsedBytes   uint64     `json:"used_bytes"`
	Exhausted   bool       `json:"exhausted"`
}

// Config describes the forwarding and policy-routing configuration for a tunnel.
type Config struct {
	TunnelName string
	Role       config.Role
	Port       int
	Subnet     string
	Forwards   []config.Forward
	Mark       uint32
	TableID    int

	IranIP   netip.Addr
	KharejIP netip.Addr
	Peers    []PeerConfig
}

// ActivePeers returns the list of peers that have not exhausted their budget.
// If all peers are exhausted, it returns all peers to avoid blackholing traffic.
func (c Config) ActivePeers() []PeerConfig {
	if len(c.Peers) == 0 {
		return nil
	}
	var active []PeerConfig
	for _, p := range c.Peers {
		if !p.Exhausted && (p.DailyBudget == 0 || p.UsedBytes < p.DailyBudget) {
			active = append(active, p)
		}
	}
	if len(active) == 0 {
		return c.Peers
	}
	return active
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

	// Derive unique, deterministic fwmark and routing table ID per tunnel
	// (range 10000..59999 avoids Linux reserved tables 0, 253, 254, 255 and avoids
	// multi-tunnel collisions on the same host).
	h := fnv.New32a()
	_, _ = h.Write([]byte(tunnelName))
	tableID := 10000 + int(h.Sum32()%50000)
	mark := uint32(tableID)

	return Config{
		TunnelName: tunnelName,
		Role:       role,
		Subnet:     subnetStr,
		Forwards:   forwards,
		Mark:       mark,
		TableID:    tableID,
		IranIP:     iranIP,
		KharejIP:   kharejIP,
	}, nil
}

// IfaceName returns the L3 network interface device name for this tunnel (e.g. "zb-t1").
func (c Config) IfaceName() string {
	return tun.IfacePrefix + c.TunnelName
}

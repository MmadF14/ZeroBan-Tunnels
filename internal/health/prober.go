package health

import (
	"context"
	"fmt"
	"net"
	"net/netip"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
	"github.com/MmadF14/zeroban-tunnels/internal/tun"
)

// Default timeouts for probes.
const (
	defaultDialTimeout = 1500 * time.Millisecond
	defaultPingTimeout = 1500 * time.Millisecond
)

// SystemProber implements real network probes for L0-L3 health checking.
type SystemProber struct {
	CarrierStatusFunc func(tunnelName string) error
	DialTimeout       time.Duration
	PingTimeout       time.Duration
}

// NewSystemProber returns a new SystemProber.
func NewSystemProber() *SystemProber {
	return &SystemProber{
		DialTimeout: defaultDialTimeout,
		PingTimeout: defaultPingTimeout,
	}
}

// CheckL0 verifies that the tunnel engine process/unit is active.
func (p *SystemProber) CheckL0(ctx context.Context, t *config.Tunnel) error {
	// Query systemd unit status on Linux if available
	unitName := fmt.Sprintf("zeroban-engine@%s.service", t.Name)
	out, err := sysutil.Run(ctx, 2*time.Second, "systemctl", "is-active", unitName)
	if err == nil && string(out) == "active\n" {
		return nil
	}

	// Fallback check: check if the TUN interface exists and is up
	ifaceName := tun.IfacePrefix + t.Name
	ifaces, err := net.Interfaces()
	if err == nil {
		for _, iface := range ifaces {
			if iface.Name == ifaceName && iface.Flags&net.FlagUp != 0 {
				return nil
			}
		}
	}

	return fmt.Errorf("engine unit %s is not active", unitName)
}

// CheckL1 verifies that the carrier is established and receiving authenticated packets.
func (p *SystemProber) CheckL1(ctx context.Context, t *config.Tunnel) error {
	if p.CarrierStatusFunc != nil {
		return p.CarrierStatusFunc(t.Name)
	}
	return nil
}

// CheckL2 verifies tunnel network reachability (ICMP ping to peer tunnel IP).
func (p *SystemProber) CheckL2(ctx context.Context, t *config.Tunnel) error {
	peerIP, err := p.resolvePeerIP(t)
	if err != nil {
		return err
	}

	timeout := p.PingTimeout
	if timeout <= 0 {
		timeout = defaultPingTimeout
	}

	// Run ping with 1 packet
	_, err = sysutil.Run(ctx, timeout, "ping", "-c", "1", "-W", "1", peerIP.String())
	if err != nil {
		return fmt.Errorf("ping peer %s: %w", peerIP, err)
	}

	return nil
}

// CheckL3 verifies that forwarded services on destination are accepting connections.
func (p *SystemProber) CheckL3(ctx context.Context, t *config.Tunnel, forwards []config.Forward) error {
	if len(forwards) == 0 {
		return nil
	}

	peerIP, err := p.resolvePeerIP(t)
	if err != nil {
		return err
	}

	timeout := p.DialTimeout
	if timeout <= 0 {
		timeout = defaultDialTimeout
	}

	for _, f := range forwards {
		if !f.Enabled {
			continue
		}
		if f.Proto != config.ProtoTCP {
			continue // TCP reachability check
		}

		target := net.JoinHostPort(peerIP.String(), fmt.Sprintf("%d", f.DestPort))
		conn, err := net.DialTimeout("tcp", target, timeout)
		if err != nil {
			return fmt.Errorf("connect %s (forward %d): %w", target, f.ID, err)
		}
		_ = conn.Close()
	}

	return nil
}

func (p *SystemProber) resolvePeerIP(t *config.Tunnel) (netip.Addr, error) {
	subnet, err := netip.ParsePrefix(t.Subnet)
	if err != nil {
		return netip.Addr{}, fmt.Errorf("invalid subnet %s: %w", t.Subnet, err)
	}

	side := tun.SideIran
	if t.Role == config.RoleKharej {
		side = tun.SideKharej
	}

	_, peerIP, err := tun.AddrsFromSubnet(subnet, side)
	return peerIP, err
}

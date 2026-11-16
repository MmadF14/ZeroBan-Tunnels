package tun

import (
	"errors"
	"fmt"
	"net/netip"
	"regexp"
)

// IfacePrefix is prepended to the tunnel name to form the interface name.
const IfacePrefix = "zb-"

// MTU bounds accepted by Create.
const (
	MinMTU = 576
	MaxMTU = 9000
)

// ErrInvalid wraps every configuration error.
var ErrInvalid = errors.New("tun: invalid config")

// Linux interface names are at most 15 bytes; "zb-" leaves 12.
var nameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,11}$`)

// Config describes one point-to-point TUN device.
type Config struct {
	Name  string     // tunnel name; the interface is IfacePrefix+Name
	Local netip.Addr // this side's tunnel IP
	Peer  netip.Addr // the other side's tunnel IP
	MTU   int
}

// IfaceName returns the interface name for the config.
func (c Config) IfaceName() string { return IfacePrefix + c.Name }

// Validate checks the config before any system change is made.
func (c Config) Validate() error {
	switch {
	case !nameRe.MatchString(c.Name):
		return fmt.Errorf("%w: name %q: use 1-12 chars a-z, 0-9, '-'", ErrInvalid, c.Name)
	case !c.Local.Is4() || !c.Peer.Is4():
		return fmt.Errorf("%w: local %v and peer %v must be IPv4", ErrInvalid, c.Local, c.Peer)
	case c.Local == c.Peer:
		return fmt.Errorf("%w: local and peer are both %v", ErrInvalid, c.Local)
	case c.MTU < MinMTU || c.MTU > MaxMTU:
		return fmt.Errorf("%w: mtu %d out of range %d-%d", ErrInvalid, c.MTU, MinMTU, MaxMTU)
	}
	return nil
}

// Side picks the address within a tunnel /30.
type Side int

const (
	SideIran   Side = 1 // network address + 1
	SideKharej Side = 2 // network address + 2
)

// AddrsFromSubnet returns (local, peer) for side within an IPv4 /30 network.
func AddrsFromSubnet(subnet netip.Prefix, side Side) (netip.Addr, netip.Addr, error) {
	if !subnet.Addr().Is4() || subnet.Bits() != 30 || subnet.Masked() != subnet {
		return netip.Addr{}, netip.Addr{}, fmt.Errorf("%w: subnet %v: want an IPv4 /30 network address", ErrInvalid, subnet)
	}
	iran := subnet.Addr().Next()
	kharej := iran.Next()
	switch side {
	case SideIran:
		return iran, kharej, nil
	case SideKharej:
		return kharej, iran, nil
	}
	return netip.Addr{}, netip.Addr{}, fmt.Errorf("%w: side %d", ErrInvalid, side)
}

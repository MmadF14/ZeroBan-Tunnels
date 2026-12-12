package config

import (
	"errors"
	"fmt"
	"net/netip"
	"regexp"
	"strings"
)

// NormalizeHost strips optional brackets around IPv6 literals (e.g. "[2001:db8::1]" -> "2001:db8::1")
// and trims surrounding whitespace so net.JoinHostPort works cleanly for IPv4, IPv6, and hostnames.
func NormalizeHost(addr string) string {
	s := strings.TrimSpace(addr)
	if strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]") {
		inner := s[1 : len(s)-1]
		if _, err := netip.ParseAddr(inner); err == nil {
			return inner
		}
	}
	return s
}

// IsIPv6Addr reports whether addr (with or without brackets) parses as an IPv6 address.
func IsIPv6Addr(addr string) bool {
	ip, err := netip.ParseAddr(NormalizeHost(addr))
	return err == nil && ip.Is6()
}

// ErrInvalid wraps every validation failure.
var ErrInvalid = errors.New("invalid config")

// Tunnel names become interface names "zb-<name>"; Linux allows 15 bytes.
var tunnelNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,11}$`)

func invalid(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalid, fmt.Sprintf(format, args...))
}

func validPort(p int) bool { return p >= 1 && p <= 65535 }

// ValidMethod reports whether m is a known carrier.
func ValidMethod(m Method) bool {
	switch m {
	case MethodUDPAEAD, MethodTLSRev, MethodWSCDN, MethodSSAEAD, MethodRathole,
		MethodRatholeNoise, MethodRatholeTCP, MethodRatholeTLS, MethodRatholeWS,
		MethodKCPFEC, MethodRUDPFEC, MethodGOSTQUIC, MethodGOSTGRPC,
		MethodBackhaul, MethodNginxWSDecoy, MethodPacket, MethodBackPack,
		Method6to4, Method6to4GRE, MethodSIT, MethodIPIP, MethodGRE,
		MethodIP6GRE, MethodIPIP6, MethodIP6IP6, MethodWireGuard, MethodAmneziaWG, MethodXFRMIPsec,
		MethodFOUGRE, MethodGUEIPIP, MethodECMPLanes,
		MethodEoIP, MethodGRETAP, MethodIP6GRETAP, MethodVXLAN:
		return true
	default:
		return false
	}
}

// Validate checks a tunnel before it is stored.
func (t *Tunnel) Validate() error {
	t.IranAddr = NormalizeHost(t.IranAddr)
	if t.ActiveAddr != "" {
		t.ActiveAddr = NormalizeHost(t.ActiveAddr)
	}
	for i, sp := range t.SpareAddrs {
		t.SpareAddrs[i] = NormalizeHost(sp)
	}
	switch {
	case !tunnelNameRe.MatchString(t.Name):
		return invalid("tunnel name %q: use 1-12 chars a-z, 0-9, '-'", t.Name)
	case t.Role != RoleIran && t.Role != RoleKharej:
		return invalid("role %q", t.Role)
	case !ValidMethod(t.Method):
		return invalid("method %q", t.Method)
	case t.IranAddr == "":
		return invalid("iran address is empty")
	case !validPort(t.Port):
		return invalid("port %d out of range", t.Port)
	case len(t.Secret) != SecretSize:
		return invalid("secret is %d bytes, want %d", len(t.Secret), SecretSize)
	case t.MTU < 576 || t.MTU > 9000:
		return invalid("mtu %d out of range 576-9000", t.MTU)
	case t.BackupMethod != "" && !ValidMethod(t.BackupMethod):
		return invalid("backup method %q", t.BackupMethod)
	case t.BackupPort != 0 && !validPort(t.BackupPort):
		return invalid("backup port %d out of range", t.BackupPort)
	}
	return validSubnet(t.Subnet)
}

func validSubnet(s string) error {
	p, err := netip.ParsePrefix(s)
	if err != nil {
		return invalid("subnet %q: %v", s, err)
	}
	if !p.Addr().Is4() || p.Bits() != 30 || p.Masked() != p {
		return invalid("subnet %q: want an IPv4 /30 network address", s)
	}
	return nil
}

// Validate checks a forward before it is stored.
func (f *Forward) Validate() error {
	switch {
	case f.TunnelID <= 0:
		return invalid("forward has no tunnel")
	case f.Proto != ProtoTCP && f.Proto != ProtoUDP:
		return invalid("proto %q", f.Proto)
	case !validPort(f.PublicPort):
		return invalid("public port %d out of range", f.PublicPort)
	case !validPort(f.DestPort):
		return invalid("dest port %d out of range", f.DestPort)
	case f.TargetPort != 0 && !validPort(f.TargetPort):
		return invalid("target port %d out of range", f.TargetPort)
	case f.Mode != ModePreserveIP && f.Mode != ModeSNAT:
		return invalid("mode %q", f.Mode)
	}
	return nil
}

// Validate checks an event before it is stored.
func (e *Event) Validate() error {
	switch {
	case e.Level != LevelInfo && e.Level != LevelWarn && e.Level != LevelError:
		return invalid("event level %q", e.Level)
	case e.Kind == "":
		return invalid("event kind is empty")
	}
	return nil
}

// Validate checks a soak result before it is stored.
func (r *SoakResult) Validate() error {
	switch {
	case !ValidMethod(r.Method):
		return invalid("method %q", r.Method)
	case !validPort(r.Port):
		return invalid("port %d out of range", r.Port)
	case r.StartedAt.IsZero():
		return invalid("soak start time is zero")
	case !r.EndedAt.IsZero() && r.EndedAt.Before(r.StartedAt):
		return invalid("soak ends before it starts")
	}
	return nil
}

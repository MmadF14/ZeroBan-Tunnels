package config

import (
	"bytes"
	"errors"
	"testing"
	"time"
)

func goodTunnel() Tunnel {
	return Tunnel{
		Name: "t1", Role: RoleIran, Method: MethodTLSRev, IranAddr: "1.2.3.4",
		Port: 443, Secret: bytes.Repeat([]byte{1}, SecretSize), Subnet: "10.88.1.0/30", MTU: 1400,
	}
}

func TestTunnelValidate(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*Tunnel)
		ok     bool
	}{
		{"good", func(*Tunnel) {}, true},
		{"name max 12", func(t *Tunnel) { t.Name = "abcdefghijkl" }, true},
		{"name too long", func(t *Tunnel) { t.Name = "abcdefghijklm" }, false},
		{"name upper", func(t *Tunnel) { t.Name = "T1" }, false},
		{"name leading dash", func(t *Tunnel) { t.Name = "-a" }, false},
		{"name empty", func(t *Tunnel) { t.Name = "" }, false},
		{"bad role", func(t *Tunnel) { t.Role = "x" }, false},
		{"bad method", func(t *Tunnel) { t.Method = "unsupported-protocol" }, false},
		{"no iran addr", func(t *Tunnel) { t.IranAddr = "" }, false},
		{"port 0", func(t *Tunnel) { t.Port = 0 }, false},
		{"port 65536", func(t *Tunnel) { t.Port = 65536 }, false},
		{"short secret", func(t *Tunnel) { t.Secret = []byte{1} }, false},
		{"mtu low", func(t *Tunnel) { t.MTU = 500 }, false},
		{"subnet /24", func(t *Tunnel) { t.Subnet = "10.88.1.0/24" }, false},
		{"subnet not network addr", func(t *Tunnel) { t.Subnet = "10.88.1.1/30" }, false},
		{"subnet v6", func(t *Tunnel) { t.Subnet = "fd00::/30" }, false},
		{"subnet junk", func(t *Tunnel) { t.Subnet = "junk" }, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tun := goodTunnel()
			tt.mutate(&tun)
			checkValid(t, tun.Validate(), tt.ok)
		})
	}
}

func TestForwardValidate(t *testing.T) {
	good := Forward{TunnelID: 1, Proto: ProtoTCP, PublicPort: 8443, DestPort: 443, Mode: ModePreserveIP}
	tests := []struct {
		name   string
		mutate func(*Forward)
		ok     bool
	}{
		{"good", func(*Forward) {}, true},
		{"snat udp", func(f *Forward) { f.Mode, f.Proto = ModeSNAT, ProtoUDP }, true},
		{"no tunnel", func(f *Forward) { f.TunnelID = 0 }, false},
		{"bad proto", func(f *Forward) { f.Proto = "sctp" }, false},
		{"public port 0", func(f *Forward) { f.PublicPort = 0 }, false},
		{"dest port high", func(f *Forward) { f.DestPort = 70000 }, false},
		{"bad mode", func(f *Forward) { f.Mode = "masq" }, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := good
			tt.mutate(&f)
			checkValid(t, f.Validate(), tt.ok)
		})
	}
}

func TestEventValidate(t *testing.T) {
	tests := []struct {
		name string
		ev   Event
		ok   bool
	}{
		{"good", Event{Level: LevelWarn, Kind: "health"}, true},
		{"bad level", Event{Level: "debug", Kind: "health"}, false},
		{"no kind", Event{Level: LevelInfo}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) { checkValid(t, tt.ev.Validate(), tt.ok) })
	}
}

func TestSoakResultValidate(t *testing.T) {
	now := time.Now()
	tests := []struct {
		name string
		r    SoakResult
		ok   bool
	}{
		{"running", SoakResult{Method: MethodUDPAEAD, Port: 1, StartedAt: now}, true},
		{"finished", SoakResult{Method: MethodUDPAEAD, Port: 1, StartedAt: now, EndedAt: now.Add(time.Hour)}, true},
		{"bad method", SoakResult{Method: "x", Port: 1, StartedAt: now}, false},
		{"bad port", SoakResult{Method: MethodTLSRev, StartedAt: now}, false},
		{"no start", SoakResult{Method: MethodTLSRev, Port: 1}, false},
		{"ends before start", SoakResult{Method: MethodTLSRev, Port: 1, StartedAt: now, EndedAt: now.Add(-time.Second)}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) { checkValid(t, tt.r.Validate(), tt.ok) })
	}
}

func checkValid(t *testing.T, err error, ok bool) {
	t.Helper()
	if ok && err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !ok && !errors.Is(err, ErrInvalid) {
		t.Fatalf("got %v, want ErrInvalid", err)
	}
}

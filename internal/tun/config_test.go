package tun

import (
	"errors"
	"net/netip"
	"testing"
)

func TestConfigValidate(t *testing.T) {
	good := Config{Name: "t1", Local: netip.MustParseAddr("10.88.1.1"), Peer: netip.MustParseAddr("10.88.1.2"), MTU: 1400}
	tests := []struct {
		name   string
		mutate func(*Config)
		ok     bool
	}{
		{"good", func(*Config) {}, true},
		{"12 char name", func(c *Config) { c.Name = "abcdefghijkl" }, true},
		{"13 char name", func(c *Config) { c.Name = "abcdefghijklm" }, false},
		{"upper case", func(c *Config) { c.Name = "T1" }, false},
		{"slash", func(c *Config) { c.Name = "a/b" }, false},
		{"empty name", func(c *Config) { c.Name = "" }, false},
		{"no local", func(c *Config) { c.Local = netip.Addr{} }, false},
		{"v6 peer", func(c *Config) { c.Peer = netip.MustParseAddr("fd00::2") }, false},
		{"same addrs", func(c *Config) { c.Peer = c.Local }, false},
		{"mtu low", func(c *Config) { c.MTU = 575 }, false},
		{"mtu high", func(c *Config) { c.MTU = 9001 }, false},
		{"mtu min", func(c *Config) { c.MTU = MinMTU }, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c := good
			tt.mutate(&c)
			err := c.Validate()
			if tt.ok && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !tt.ok && !errors.Is(err, ErrInvalid) {
				t.Fatalf("got %v, want ErrInvalid", err)
			}
		})
	}
	if got := good.IfaceName(); got != "zb-t1" {
		t.Errorf("IfaceName = %q", got)
	}
}

func TestAddrsFromSubnet(t *testing.T) {
	tests := []struct {
		subnet      string
		side        Side
		local, peer string
		ok          bool
	}{
		{"10.88.1.0/30", SideIran, "10.88.1.1", "10.88.1.2", true},
		{"10.88.1.0/30", SideKharej, "10.88.1.2", "10.88.1.1", true},
		{"10.88.255.252/30", SideIran, "10.88.255.253", "10.88.255.254", true},
		{"10.88.1.0/24", SideIran, "", "", false},
		{"10.88.1.1/30", SideIran, "", "", false},
		{"fd00::/30", SideIran, "", "", false},
		{"10.88.1.0/30", Side(3), "", "", false},
	}
	for _, tt := range tests {
		t.Run(tt.subnet, func(t *testing.T) {
			local, peer, err := AddrsFromSubnet(netip.MustParsePrefix(tt.subnet), tt.side)
			if !tt.ok {
				if !errors.Is(err, ErrInvalid) {
					t.Fatalf("got %v, want ErrInvalid", err)
				}
				return
			}
			if err != nil || local.String() != tt.local || peer.String() != tt.peer {
				t.Fatalf("got %v %v %v, want %s %s", local, peer, err, tt.local, tt.peer)
			}
		})
	}
}

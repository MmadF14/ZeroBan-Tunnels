package forward

import (
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

func TestParseConfig(t *testing.T) {
	forwards := []config.Forward{
		{
			ID:         1,
			Proto:      config.ProtoTCP,
			PublicPort: 8080,
			DestPort:   80,
			Mode:       config.ModePreserveIP,
		},
	}

	// 1. RoleIran
	cfgIran, err := ParseConfig("t1", config.RoleIran, "10.88.1.0/30", forwards)
	if err != nil {
		t.Fatalf("ParseConfig Iran failed: %v", err)
	}

	if cfgIran.IranIP.String() != "10.88.1.1" {
		t.Errorf("iranIP = %s, want 10.88.1.1", cfgIran.IranIP)
	}
	if cfgIran.KharejIP.String() != "10.88.1.2" {
		t.Errorf("kharejIP = %s, want 10.88.1.2", cfgIran.KharejIP)
	}
	if cfgIran.IfaceName() != "zb-t1" {
		t.Errorf("iface = %s, want zb-t1", cfgIran.IfaceName())
	}

	// 2. RoleKharej
	cfgKharej, err := ParseConfig("t1", config.RoleKharej, "10.88.1.0/30", forwards)
	if err != nil {
		t.Fatalf("ParseConfig Kharej failed: %v", err)
	}

	if cfgKharej.KharejIP.String() != "10.88.1.2" {
		t.Errorf("kharejIP = %s, want 10.88.1.2", cfgKharej.KharejIP)
	}
	if cfgKharej.IranIP.String() != "10.88.1.1" {
		t.Errorf("iranIP = %s, want 10.88.1.1", cfgKharej.IranIP)
	}

	// 3. Validation errors
	if _, err := ParseConfig("", config.RoleIran, "10.88.1.0/30", nil); err == nil {
		t.Error("expected error for empty name, got nil")
	}
	if _, err := ParseConfig("t1", "bogus", "10.88.1.0/30", nil); err == nil {
		t.Error("expected error for bogus role, got nil")
	}
	if _, err := ParseConfig("t1", config.RoleIran, "not-a-subnet", nil); err == nil {
		t.Error("expected error for bad subnet, got nil")
	}
}

package panel

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// TunnelInput is the lenient, auto-defaulting representation of a tunnel creation/update request.
type TunnelInput struct {
	ID           int64           `json:"id"`
	Name         string          `json:"name"`
	Role         config.Role     `json:"role"`
	Method       config.Method   `json:"method"`
	IranAddr     string          `json:"iran_addr"`
	RemoteIP     string          `json:"remote_ip"`
	Port         int             `json:"port"`
	Secret       json.RawMessage `json:"secret"`
	SNI          string          `json:"sni"`
	Profile      string          `json:"profile"`
	Subnet       string          `json:"subnet"`
	MTU          int             `json:"mtu"`
	Enabled      *bool           `json:"enabled"`
	BackupMethod config.Method   `json:"backup_method"`
	BackupPort   int             `json:"backup_port"`
	ForwardPorts string          `json:"forward_ports"`
}

// PortForwardSpec defines a port pair to forward across the tunnel.
type PortForwardSpec struct {
	PublicPort int
	DestPort   int
}

// ParsePortForwardSpecs parses comma-separated port strings like "443, 8080, 2053=8443".
func ParsePortForwardSpecs(s string) []PortForwardSpec {
	var specs []PortForwardSpec
	parts := strings.Split(s, ",")
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if strings.Contains(part, "=") {
			sides := strings.SplitN(part, "=", 2)
			pub, err1 := strconv.Atoi(strings.TrimSpace(sides[0]))
			dest, err2 := strconv.Atoi(strings.TrimSpace(sides[1]))
			if err1 == nil && err2 == nil && pub > 0 && dest > 0 {
				specs = append(specs, PortForwardSpec{PublicPort: pub, DestPort: dest})
			}
		} else {
			p, err := strconv.Atoi(part)
			if err == nil && p > 0 {
				specs = append(specs, PortForwardSpec{PublicPort: p, DestPort: p})
			}
		}
	}
	return specs
}

// ParseSecret parses raw secret from any format: empty (random 32B), 64-hex, base64, or any passphrase.
func ParseSecret(raw json.RawMessage) ([]byte, error) {
	if len(raw) == 0 || string(raw) == "null" || string(raw) == `""` {
		sec := make([]byte, config.SecretSize)
		if _, err := rand.Read(sec); err != nil {
			return nil, err
		}
		return sec, nil
	}

	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		s = strings.TrimSpace(s)
		if s == "" {
			sec := make([]byte, config.SecretSize)
			_, _ = rand.Read(sec)
			return sec, nil
		}
		if len(s) == 64 {
			if b, err := hex.DecodeString(s); err == nil && len(b) == config.SecretSize {
				return b, nil
			}
		}
		if b, err := base64.StdEncoding.DecodeString(s); err == nil && len(b) == config.SecretSize {
			return b, nil
		}
		if b, err := base64.URLEncoding.DecodeString(s); err == nil && len(b) == config.SecretSize {
			return b, nil
		}
		h := sha256.Sum256([]byte(s))
		return h[:], nil
	}

	var b []byte
	if err := json.Unmarshal(raw, &b); err == nil {
		if len(b) == config.SecretSize {
			return b, nil
		}
	}

	sec := make([]byte, config.SecretSize)
	_, _ = rand.Read(sec)
	return sec, nil
}

// ToTunnel converts TunnelInput to a validated config.Tunnel, populating intelligent defaults for omitted fields.
func (in *TunnelInput) ToTunnel(ctx context.Context, st *store.Store) (*config.Tunnel, []PortForwardSpec, error) {
	t := &config.Tunnel{
		ID:           in.ID,
		Name:         strings.TrimSpace(in.Name),
		Role:         in.Role,
		Method:       in.Method,
		IranAddr:     strings.TrimSpace(in.IranAddr),
		Port:         in.Port,
		SNI:          strings.TrimSpace(in.SNI),
		Profile:      strings.TrimSpace(in.Profile),
		Subnet:       strings.TrimSpace(in.Subnet),
		MTU:          in.MTU,
		Enabled:      true,
		BackupMethod: in.BackupMethod,
		BackupPort:   in.BackupPort,
	}

	if in.Enabled != nil {
		t.Enabled = *in.Enabled
	}
	if t.Role == "" {
		t.Role = config.RoleIran
	}
	if t.Method == "" {
		t.Method = config.MethodUDPAEAD
	}
	if t.Port <= 0 {
		t.Port = 55443
	}
	if t.MTU <= 0 {
		t.MTU = 1420
	}
	if t.Name == "" {
		t.Name = fmt.Sprintf("ir-%d", t.Port)
	}
	if t.IranAddr == "" {
		if in.RemoteIP != "" && t.Role == config.RoleKharej {
			t.IranAddr = in.RemoteIP
		} else {
			t.IranAddr = "127.0.0.1"
		}
	}

	if t.Subnet == "" {
		used := make(map[int]bool)
		if st != nil {
			tunnels, _ := st.ListTunnels(ctx)
			for _, ex := range tunnels {
				var n int
				if _, err := fmt.Sscanf(ex.Subnet, "10.88.%d.0/30", &n); err == nil {
					used[n] = true
				}
			}
		}
		next := 1
		for used[next] {
			next++
		}
		t.Subnet = fmt.Sprintf("10.88.%d.0/30", next)
	}

	sec, err := ParseSecret(in.Secret)
	if err != nil {
		return nil, nil, err
	}
	t.Secret = sec

	specs := ParsePortForwardSpecs(in.ForwardPorts)
	return t, specs, nil
}

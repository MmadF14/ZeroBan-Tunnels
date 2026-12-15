package panel

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/netip"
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
	ActiveAddr   string          `json:"active_addr"`
	Port         int             `json:"port"`
	Secret       json.RawMessage `json:"secret"`
	SNI          string          `json:"sni"`
	Profile      string          `json:"profile"`
	Subnet       string          `json:"subnet"`
	MTU          int             `json:"mtu"`
	Enabled      *bool           `json:"enabled"`
	BackupMethod config.Method   `json:"backup_method"`
	BackupPort   int             `json:"backup_port"`
	DecoyAddr    string          `json:"decoy_addr"`
	AWGJc        int             `json:"awg_jc"`
	AWGJmin      int             `json:"awg_jmin"`
	AWGJmax      int             `json:"awg_jmax"`
	AWGS1        int             `json:"awg_s1"`
	AWGS2        int             `json:"awg_s2"`
	AWGH1        uint32          `json:"awg_h1"`
	AWGH2        uint32          `json:"awg_h2"`
	AWGH3        uint32          `json:"awg_h3"`
	AWGH4        uint32          `json:"awg_h4"`
	FECEnabled   *bool           `json:"fec_enabled"`
	FECData      int             `json:"fec_data"`
	FECParity    int             `json:"fec_parity"`
	FECTimeoutMS int             `json:"fec_timeout_ms"`
	FECAdaptive  *bool           `json:"fec_adaptive"`
	EntropyMode  string          `json:"entropy_mode"`
	AutoRestart  int             `json:"auto_restart"`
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

// sanitizeTunnelName ensures a name complies with Linux TUN interface naming restrictions (1-12 chars [a-z0-9-]).
func sanitizeTunnelName(raw string) string {
	raw = strings.ToLower(strings.TrimSpace(raw))
	var b strings.Builder
	for _, r := range raw {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' {
			b.WriteRune(r)
		} else if r == ' ' || r == '_' || r == '.' {
			b.WriteRune('-')
		}
	}
	s := strings.Trim(b.String(), "-")
	for len(s) > 0 && s[0] == '-' {
		s = s[1:]
	}
	if len(s) > 12 {
		s = s[:12]
	}
	s = strings.TrimRight(s, "-")
	return s
}

// ToTunnel converts TunnelInput to a validated config.Tunnel, populating intelligent defaults for omitted fields.
func (in *TunnelInput) ToTunnel(ctx context.Context, st *store.Store) (*config.Tunnel, []PortForwardSpec, error) {
	t := &config.Tunnel{
		ID:           in.ID,
		Role:         in.Role,
		Method:       in.Method,
		IranAddr:     strings.TrimSpace(in.IranAddr),
		Port:         in.Port,
		SNI:          strings.TrimSpace(in.SNI),
		Profile:      strings.TrimSpace(in.Profile),
		MTU:          in.MTU,
		Enabled:      true,
		BackupMethod: in.BackupMethod,
		BackupPort:   in.BackupPort,
		DecoyAddr:    strings.TrimSpace(in.DecoyAddr),
	}

	if in.Enabled != nil {
		t.Enabled = *in.Enabled
	}
	if t.Role == "" {
		t.Role = config.RoleIran
	}
	if !config.ValidMethod(t.Method) {
		t.Method = config.MethodUDPAEAD
	}
	if t.BackupMethod != "" && !config.ValidMethod(t.BackupMethod) {
		t.BackupMethod = ""
	}
	if t.BackupMethod != "" && t.BackupPort <= 0 {
		t.BackupPort = t.Port
	}
	t.AutoRestart = in.AutoRestart
	if t.Port <= 0 {
		t.Port = 55443
	}
	if t.MTU <= 0 {
		t.MTU = 1420
	}

	cleanName := sanitizeTunnelName(in.Name)
	if cleanName == "" {
		cleanName = fmt.Sprintf("ir-%d", t.Port)
		if len(cleanName) > 12 {
			cleanName = cleanName[:12]
		}
	}
	if st != nil {
		tunnels, _ := st.ListTunnels(ctx)
		existingNames := make(map[string]bool)
		for _, ex := range tunnels {
			if in.ID == 0 || ex.ID != in.ID {
				existingNames[ex.Name] = true
			}
		}
		if existingNames[cleanName] {
			for i := 2; i <= 99; i++ {
				cand := fmt.Sprintf("%s-%d", cleanName, i)
				if len(cand) > 12 {
					cand = fmt.Sprintf("tun-%d", i)
				}
				if !existingNames[cand] {
					cleanName = cand
					break
				}
			}
		}
	}
	t.Name = cleanName

	remote := strings.TrimSpace(in.RemoteIP)
	if t.Role == config.RoleKharej {
		if remote != "" {
			t.IranAddr = remote
		}
	} else {
		if remote != "" {
			t.ActiveAddr = remote
		}
	}
	if t.IranAddr == "" {
		t.IranAddr = "127.0.0.1"
	}

	sec, err := ParseSecret(in.Secret)
	if err != nil {
		return nil, nil, err
	}
	t.Secret = sec

	// Collect already-used /30 prefixes on other tunnels so we never collide IPs on the same host.
	usedPrefixes := make(map[netip.Prefix]bool)
	if st != nil {
		tunnels, _ := st.ListTunnels(ctx)
		for _, ex := range tunnels {
			if in.ID != 0 && ex.ID == in.ID {
				continue
			}
			if p, pErr := netip.ParsePrefix(ex.Subnet); pErr == nil {
				usedPrefixes[p.Masked()] = true
			}
		}
	}

	cleanSubnet := strings.TrimSpace(in.Subnet)
	if cleanSubnet != "" && !strings.Contains(cleanSubnet, "/") {
		cleanSubnet += "/30"
	}
	validCustom := false
	if cleanSubnet != "" {
		if p, pErr := netip.ParsePrefix(cleanSubnet); pErr == nil && p.Addr().Is4() && p.Bits() == 30 {
			masked := p.Masked()
			if !usedPrefixes[masked] {
				t.Subnet = masked.String()
				validCustom = true
			}
		}
	}
	if !validCustom {
		// Auto-allocate next free 10.88.<N>.0/30 (Iran=.1 odd, Kharej=.2 even)
		allocated := false
		for n := 1; n <= 254; n++ {
			cand := netip.MustParsePrefix(fmt.Sprintf("10.88.%d.0/30", n))
			if !usedPrefixes[cand] {
				t.Subnet = cand.String()
				allocated = true
				break
			}
		}
		if !allocated {
			for n := 1; n <= 254; n++ {
				for host := 4; host <= 252; host += 4 {
					cand := netip.MustParsePrefix(fmt.Sprintf("10.88.%d.%d/30", n, host))
					if !usedPrefixes[cand] {
						t.Subnet = cand.String()
						allocated = true
						break
					}
				}
				if allocated {
					break
				}
			}
		}
	}
	t.AWGJc = in.AWGJc
	t.AWGJmin = in.AWGJmin
	t.AWGJmax = in.AWGJmax
	t.AWGS1 = in.AWGS1
	t.AWGS2 = in.AWGS2
	t.AWGH1 = in.AWGH1
	t.AWGH2 = in.AWGH2
	t.AWGH3 = in.AWGH3
	t.AWGH4 = in.AWGH4

	if in.FECEnabled != nil {
		t.FECEnabled = *in.FECEnabled
	} else if in.Method == config.MethodRUDPFEC || in.Method == config.MethodKCPFEC {
		t.FECEnabled = true
	}
	t.FECData = in.FECData
	t.FECParity = in.FECParity
	t.FECTimeoutMS = in.FECTimeoutMS
	if in.FECAdaptive != nil {
		t.FECAdaptive = *in.FECAdaptive
	} else {
		t.FECAdaptive = true
	}
	t.EntropyMode = in.EntropyMode

	specs := ParsePortForwardSpecs(in.ForwardPorts)
	return t, specs, nil
}

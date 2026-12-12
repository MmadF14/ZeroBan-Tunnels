package pairing

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// Current link protocol version.
const CurrentVersion = 1

// SchemePrefix is the custom URI scheme for ZeroBan pairing links.
const SchemePrefix = "zb://"

var (
	ErrInvalidScheme      = errors.New("pairing: link must start with zb://")
	ErrEmptyPayload       = errors.New("pairing: empty payload")
	ErrUnsupportedVersion = errors.New("pairing: unsupported link version")
	ErrMalformedLink      = errors.New("pairing: malformed link")
)

// Link represents the decoded payload of a zb:// pairing link.
type Link struct {
	Version      int              `json:"v"`
	Name         string           `json:"name"`
	Role         config.Role      `json:"role,omitempty"`
	Method       config.Method    `json:"method"`
	IranAddr     string           `json:"iran_addr"`
	Port         int              `json:"port"`
	Secret       []byte           `json:"secret"`
	SNI          string           `json:"sni,omitempty"`
	Profile      string           `json:"profile,omitempty"`
	Hop          int              `json:"hop,omitempty"`
	Subnet       string           `json:"subnet"`
	MTU          int              `json:"mtu,omitempty"`
	BackupMethod config.Method    `json:"backup_method,omitempty"`
	BackupPort   int              `json:"backup_port,omitempty"`
	DecoyAddr    string           `json:"decoy_addr,omitempty"`
	FECEnabled   bool             `json:"fec_enabled,omitempty"`
	FECData      int              `json:"fec_data,omitempty"`
	FECParity    int              `json:"fec_parity,omitempty"`
	FECTimeoutMS int              `json:"fec_timeout_ms,omitempty"`
	FECAdaptive  bool             `json:"fec_adaptive,omitempty"`
	EntropyMode  string           `json:"entropy_mode,omitempty"`
	AWGJc        int              `json:"awg_jc,omitempty"`
	AWGJmin      int              `json:"awg_jmin,omitempty"`
	AWGJmax      int              `json:"awg_jmax,omitempty"`
	AWGS1        int              `json:"awg_s1,omitempty"`
	AWGS2        int              `json:"awg_s2,omitempty"`
	AWGH1        uint32           `json:"awg_h1,omitempty"`
	AWGH2        uint32           `json:"awg_h2,omitempty"`
	AWGH3        uint32           `json:"awg_h3,omitempty"`
	AWGH4        uint32           `json:"awg_h4,omitempty"`
	SpareAddrs   []string         `json:"spare_addrs,omitempty"`
	Forwards     []config.Forward `json:"forwards,omitempty"`
}

// Encode converts the Link into a zb://<base64url(json)> string.
func (l *Link) Encode() (string, error) {
	if l.Version == 0 {
		l.Version = CurrentVersion
	}
	if l.MTU == 0 {
		l.MTU = 1420
	}
	if err := l.Validate(); err != nil {
		return "", err
	}

	data, err := json.Marshal(l)
	if err != nil {
		return "", fmt.Errorf("pairing: marshal json: %w", err)
	}

	encoded := base64.RawURLEncoding.EncodeToString(data)
	return SchemePrefix + encoded, nil
}

// Decode parses and validates a zb:// pairing link.
func Decode(s string) (*Link, error) {
	s = strings.TrimSpace(s)
	lower := strings.ToLower(s)
	if !strings.HasPrefix(lower, SchemePrefix) {
		return nil, ErrInvalidScheme
	}

	raw := s[len(SchemePrefix):]
	if len(raw) == 0 {
		return nil, ErrEmptyPayload
	}

	// Try base64 RawURL first, then URL, then Standard
	payload, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		payload, err = base64.URLEncoding.DecodeString(raw)
		if err != nil {
			payload, err = base64.StdEncoding.DecodeString(raw)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid base64 encoding", ErrMalformedLink)
			}
		}
	}

	var link Link
	if err := json.Unmarshal(payload, &link); err != nil {
		return nil, fmt.Errorf("%w: invalid json: %v", ErrMalformedLink, err)
	}

	if link.Version != CurrentVersion {
		return nil, fmt.Errorf("%w: got version %d, want %d", ErrUnsupportedVersion, link.Version, CurrentVersion)
	}

	if link.MTU == 0 {
		link.MTU = 1420
	}

	if err := link.Validate(); err != nil {
		return nil, err
	}

	return &link, nil
}

// Validate checks all link parameters for correctness.
func (l *Link) Validate() error {
	if l.Version != CurrentVersion {
		return fmt.Errorf("%w: got version %d, want %d", ErrUnsupportedVersion, l.Version, CurrentVersion)
	}
	t := l.ToTunnel(config.RoleKharej)
	if err := t.Validate(); err != nil {
		return fmt.Errorf("pairing: %w", err)
	}
	return nil
}

// ToTunnel converts a Link into a config.Tunnel struct for the given role.
func (l *Link) ToTunnel(role config.Role) *config.Tunnel {
	mtu := l.MTU
	if mtu == 0 {
		mtu = 1420
	}
	fecEnabled := l.FECEnabled
	if l.Method == config.MethodRUDPFEC || l.Method == config.MethodKCPFEC {
		fecEnabled = true
	}
	return &config.Tunnel{
		Name:         l.Name,
		Role:         role,
		Method:       l.Method,
		IranAddr:     l.IranAddr,
		Port:         l.Port,
		Secret:       l.Secret,
		SNI:          l.SNI,
		Profile:      l.Profile,
		Subnet:       l.Subnet,
		MTU:          mtu,
		Enabled:      true,
		BackupMethod: l.BackupMethod,
		BackupPort:   l.BackupPort,
		DecoyAddr:    l.DecoyAddr,
		FECEnabled:   fecEnabled,
		FECData:      l.FECData,
		FECParity:    l.FECParity,
		FECTimeoutMS: l.FECTimeoutMS,
		FECAdaptive:  l.FECAdaptive,
		EntropyMode:  l.EntropyMode,
		AWGJc:        l.AWGJc,
		AWGJmin:      l.AWGJmin,
		AWGJmax:      l.AWGJmax,
		AWGS1:        l.AWGS1,
		AWGS2:        l.AWGS2,
		AWGH1:        l.AWGH1,
		AWGH2:        l.AWGH2,
		AWGH3:        l.AWGH3,
		AWGH4:        l.AWGH4,
		SpareAddrs:   l.SpareAddrs,
		ActiveMode:   "primary",
		ActiveAddr:   l.IranAddr,
	}
}

// FromTunnel builds a Link from an existing Iran tunnel configuration.
func FromTunnel(t *config.Tunnel) (*Link, error) {
	if t == nil {
		return nil, errors.New("pairing: tunnel cannot be nil")
	}
	if err := t.Validate(); err != nil {
		return nil, fmt.Errorf("pairing: %w", err)
	}

	return &Link{
		Version:      CurrentVersion,
		Name:         t.Name,
		Role:         t.Role,
		Method:       t.Method,
		IranAddr:     t.IranAddr,
		Port:         t.Port,
		Secret:       t.Secret,
		SNI:          t.SNI,
		Profile:      t.Profile,
		Subnet:       t.Subnet,
		MTU:          t.MTU,
		BackupMethod: t.BackupMethod,
		BackupPort:   t.BackupPort,
		DecoyAddr:    t.DecoyAddr,
		FECEnabled:   t.FECEnabled,
		FECData:      t.FECData,
		FECParity:    t.FECParity,
		FECTimeoutMS: t.FECTimeoutMS,
		FECAdaptive:  t.FECAdaptive,
		EntropyMode:  t.EntropyMode,
		AWGJc:        t.AWGJc,
		AWGJmin:      t.AWGJmin,
		AWGJmax:      t.AWGJmax,
		AWGS1:        t.AWGS1,
		AWGS2:        t.AWGS2,
		AWGH1:        t.AWGH1,
		AWGH2:        t.AWGH2,
		AWGH3:        t.AWGH3,
		AWGH4:        t.AWGH4,
		SpareAddrs:   t.SpareAddrs,
	}, nil
}

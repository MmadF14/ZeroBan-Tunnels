package config

import "time"

// Role is the side of the tunnel this server plays.
type Role string

const (
	RoleIran   Role = "iran"
	RoleKharej Role = "kharej"
)

// Method is the carrier used by a tunnel.
type Method string

const (
	// Encrypted & Anti-DPI carriers
	MethodUDPAEAD      Method = "udp-aead"
	MethodTLSRev       Method = "tls-rev"
	MethodWSCDN        Method = "ws-cdn"
	MethodSSAEAD       Method = "ss-aead"
	MethodRathole      Method = "rathole"
	MethodRatholeNoise Method = "rathole-noise"
	MethodRatholeTCP   Method = "rathole-tcp"
	MethodRatholeTLS   Method = "rathole-tls"
	MethodRatholeWS    Method = "rathole-ws"
	MethodKCPFEC       Method = "kcp-fec"
	MethodRUDPFEC      Method = "rudp-fec"
	MethodGOSTQUIC     Method = "gost-quic"
	MethodGOSTGRPC     Method = "gost-grpc"
	MethodBackhaul     Method = "backhaul"
	MethodNginxWSDecoy Method = "nginx-ws-decoy"
	MethodPacket       Method = "packet"
	MethodBackPack     Method = "backpack"

	// L3 Linux Direct & Kernel tunnels
	Method6to4      Method = "6to4"
	Method6to4GRE   Method = "6to4-gre"
	MethodSIT       Method = "sit"
	MethodIPIP      Method = "ipip"
	MethodGRE       Method = "gre"
	MethodIP6GRE    Method = "ip6gre"
	MethodIPIP6     Method = "ipip6"
	MethodIP6IP6    Method = "ip6ip6"
	MethodWireGuard Method = "wireguard"
	MethodAmneziaWG Method = "amneziawg"
	MethodXFRMIPsec Method = "xfrm-ipsec"
	MethodFOUGRE    Method = "fou-gre"
	MethodGUEIPIP   Method = "gue-ipip"
	MethodECMPLanes Method = "ecmp-lanes"

	// L2 Ethernet tunnels
	MethodEoIP      Method = "eoip"
	MethodGRETAP    Method = "gretap"
	MethodIP6GRETAP Method = "ip6gretap"
	MethodVXLAN     Method = "vxlan"
)

// Proto is a forwarded transport protocol.
type Proto string

const (
	ProtoTCP Proto = "tcp"
	ProtoUDP Proto = "udp"
)

// ForwardMode selects how a forward rewrites addresses.
type ForwardMode string

const (
	ModePreserveIP ForwardMode = "preserve-ip"
	ModeSNAT       ForwardMode = "snat"
)

// Level is an event severity.
type Level string

const (
	LevelInfo  Level = "info"
	LevelWarn  Level = "warn"
	LevelError Level = "error"
)

// SecretSize is the tunnel secret length in bytes.
const SecretSize = 32

// DefaultAgentPort is the default TCP port for mutual control-channel communication across the tunnel.
const DefaultAgentPort = 5188

// Tunnel is one tunnel's desired configuration.
type Tunnel struct {
	ID           int64     `json:"id"`
	Name         string    `json:"name"`
	Role         Role      `json:"role"`
	Method       Method    `json:"method"`
	IranAddr     string    `json:"iran_addr"` // host or IP of the iran server
	Port         int       `json:"port"`
	Secret       []byte    `json:"secret,omitempty"`
	SNI          string    `json:"sni,omitempty"`
	Profile      string    `json:"profile,omitempty"`
	Subnet       string    `json:"subnet"` // the tunnel /30, e.g. "10.88.1.0/30"
	MTU          int       `json:"mtu"`
	Enabled      bool      `json:"enabled"`
	BackupMethod Method    `json:"backup_method,omitempty"`
	BackupPort   int       `json:"backup_port,omitempty"`
	SpareAddrs   []string  `json:"spare_addrs,omitempty"`
	ActiveMode   string    `json:"active_mode,omitempty"` // "primary" or "backup"
	ActiveAddr   string    `json:"active_addr,omitempty"`
	DecoyAddr    string    `json:"decoy_addr,omitempty"`     // Camouflage target address, e.g. "127.0.0.1:80" or empty for embedded portal
	AWGJc        int       `json:"awg_jc,omitempty"`         // AmneziaWG junk packet count (0 = auto-derived)
	AWGJmin      int       `json:"awg_jmin,omitempty"`       // AmneziaWG junk packet min size
	AWGJmax      int       `json:"awg_jmax,omitempty"`       // AmneziaWG junk packet max size
	AWGS1        int       `json:"awg_s1,omitempty"`         // AmneziaWG init packet padding
	AWGS2        int       `json:"awg_s2,omitempty"`         // AmneziaWG response packet padding
	AWGH1        uint32    `json:"awg_h1,omitempty"`         // AmneziaWG init magic header
	AWGH2        uint32    `json:"awg_h2,omitempty"`         // AmneziaWG response magic header
	AWGH3        uint32    `json:"awg_h3,omitempty"`         // AmneziaWG cookie/underload magic header
	AWGH4        uint32    `json:"awg_h4,omitempty"`         // AmneziaWG transport data magic header
	FECEnabled   bool      `json:"fec_enabled,omitempty"`    // Reed-Solomon Forward Error Correction
	FECData      int       `json:"fec_data,omitempty"`       // Data shards per group (default 10)
	FECParity    int       `json:"fec_parity,omitempty"`     // Parity shards per group (default 3)
	FECTimeoutMS int       `json:"fec_timeout_ms,omitempty"` // Flush interval in ms for low gaming latency (default 10)
	FECAdaptive  bool      `json:"fec_adaptive,omitempty"`   // Dynamic adaptation to loss rates
	EntropyMode  string    `json:"entropy_mode,omitempty"`   // "gaming", "balanced", "max-stealth"
	AutoRestart  int       `json:"auto_restart,omitempty"`   // Periodic auto-restart interval in minutes (0 = disabled)
	RxBytes      uint64    `json:"rx_bytes"`                 // Total cumulative bytes received / downloaded
	TxBytes      uint64    `json:"tx_bytes"`                 // Total cumulative bytes sent / uploaded
	IfaceIndex   int       `json:"-"`                        // Last seen kernel interface ifindex
	IfaceRx      uint64    `json:"-"`                        // Last seen kernel interface rx_bytes
	IfaceTx      uint64    `json:"-"`                        // Last seen kernel interface tx_bytes
	CreatedAt    time.Time `json:"created_at,omitempty"`
	UpdatedAt    time.Time `json:"updated_at,omitempty"`
}

// EffectiveMethod returns the currently active method (primary or backup).
func (t *Tunnel) EffectiveMethod() Method {
	if t.ActiveMode == "backup" && t.BackupMethod != "" {
		return t.BackupMethod
	}
	return t.Method
}

// EffectivePort returns the currently active port (primary or backup).
func (t *Tunnel) EffectivePort() int {
	if t.ActiveMode == "backup" && t.BackupPort > 0 {
		return t.BackupPort
	}
	return t.Port
}

// EffectiveAddr returns the currently active Iran address.
func (t *Tunnel) EffectiveAddr() string {
	if t.ActiveAddr != "" {
		return t.ActiveAddr
	}
	return t.IranAddr
}

// NextSpareAddr cycles through primary and spare addresses for failover.
func (t *Tunnel) NextSpareAddr() string {
	if len(t.SpareAddrs) == 0 {
		return t.IranAddr
	}
	all := append([]string{t.IranAddr}, t.SpareAddrs...)
	curr := t.EffectiveAddr()
	for i, addr := range all {
		if addr == curr {
			return all[(i+1)%len(all)]
		}
	}
	return all[0]
}

// Forward maps a public port on iran to a port on the kharej tunnel IP,
// or relays it to a target address/port for multi-hop chaining.
type Forward struct {
	ID         int64       `json:"id"`
	TunnelID   int64       `json:"tunnel_id"`
	Proto      Proto       `json:"proto"`
	PublicPort int         `json:"public_port"`
	DestPort   int         `json:"dest_port"`
	TargetAddr string      `json:"target_addr,omitempty"` // For multi-hop relay chaining
	TargetPort int         `json:"target_port,omitempty"` // Optional target port, 0 uses DestPort
	Mode       ForwardMode `json:"mode"`
	Enabled    bool        `json:"enabled"`
	CreatedAt  time.Time   `json:"created_at"`
	UpdatedAt  time.Time   `json:"updated_at"`
}

// Event is one entry in the event timeline. TunnelID 0 means not tied to a tunnel.
type Event struct {
	ID       int64     `json:"id"`
	TunnelID int64     `json:"tunnel_id,omitempty"`
	At       time.Time `json:"at"`
	Level    Level     `json:"level"`
	Kind     string    `json:"kind"`
	Message  string    `json:"message"`
}

// SoakResult records one soak-test run. A zero EndedAt means still running.
type SoakResult struct {
	ID          int64     `json:"id"`
	Method      Method    `json:"method"`
	Port        int       `json:"port"`
	StartedAt   time.Time `json:"started_at"`
	EndedAt     time.Time `json:"ended_at,omitempty"`
	DeathReason string    `json:"death_reason,omitempty"`
	Notes       string    `json:"notes,omitempty"`
}

// MetricPoint is one historical telemetry sample for a tunnel.
type MetricPoint struct {
	ID       int64     `json:"id,omitempty"`
	TunnelID int64     `json:"tunnel_id"`
	At       time.Time `json:"at"`
	RxBytes  uint64    `json:"rx_bytes"`
	TxBytes  uint64    `json:"tx_bytes"`
	RTTMs    float64   `json:"rtt_ms"`
	LossPct  float64   `json:"loss_pct"`
	Up       bool      `json:"up"`
}

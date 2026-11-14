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
	MethodUDPAEAD Method = "udp-aead"
	MethodTLSRev  Method = "tls-rev"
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
	ID        int64
	Name      string
	Role      Role
	Method    Method
	IranAddr  string // host or IP of the iran server
	Port      int
	Secret    []byte
	SNI       string
	Profile   string
	Subnet    string // the tunnel /30, e.g. "10.88.1.0/30"
	MTU       int
	Enabled   bool
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Forward maps a public port on iran to a port on the kharej tunnel IP.
type Forward struct {
	ID         int64
	TunnelID   int64
	Proto      Proto
	PublicPort int
	DestPort   int
	Mode       ForwardMode
	Enabled    bool
	CreatedAt  time.Time
	UpdatedAt  time.Time
}

// Event is one entry in the event timeline. TunnelID 0 means not tied to a tunnel.
type Event struct {
	ID       int64
	TunnelID int64
	At       time.Time
	Level    Level
	Kind     string
	Message  string
}

// SoakResult records one soak-test run. A zero EndedAt means still running.
type SoakResult struct {
	ID          int64
	Method      Method
	Port        int
	StartedAt   time.Time
	EndedAt     time.Time
	DeathReason string
	Notes       string
}

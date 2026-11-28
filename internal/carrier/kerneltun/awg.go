package kerneltun

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"net"
	"strconv"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

// AWGParams represents the obfuscation parameters for AmneziaWG.
type AWGParams struct {
	Jc   int    `json:"jc"`
	Jmin int    `json:"jmin"`
	Jmax int    `json:"jmax"`
	S1   int    `json:"s1"`
	S2   int    `json:"s2"`
	H1   uint32 `json:"h1"`
	H2   uint32 `json:"h2"`
	H3   uint32 `json:"h3"`
	H4   uint32 `json:"h4"`
}

// DeriveAWGParams derives deterministic, pseudo-random AWG obfuscation parameters
// from the tunnel secret. This guarantees both endpoints will use identical magic
// headers and padding ranges without manual coordination.
func DeriveAWGParams(secret []byte) AWGParams {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("zeroban-amneziawg-obfuscation-v1"))
	h := mac.Sum(nil)

	// Ensure headers are non-zero and avoid 1, 2, 3, 4 (standard WireGuard headers)
	h1 := binary.BigEndian.Uint32(h[0:4])
	if h1 < 100 {
		h1 += 0x10000000
	}
	h2 := binary.BigEndian.Uint32(h[4:8])
	if h2 < 100 {
		h2 += 0x20000000
	}
	h3 := binary.BigEndian.Uint32(h[8:12])
	if h3 < 100 {
		h3 += 0x30000000
	}
	h4 := binary.BigEndian.Uint32(h[12:16])
	if h4 < 100 {
		h4 += 0x40000000
	}

	// S1 & S2: Handshake padding size (typically 15 to 150 bytes)
	s1 := int(h[16]%80) + 20 // 20 to 99 bytes
	s2 := int(h[17]%80) + 20 // 20 to 99 bytes

	// Jc: Junk packet count (typically 3 to 7)
	jc := int(h[18]%5) + 3 // 3 to 7 packets

	// Jmin & Jmax: Junk packet size range (typically 40 to 120 bytes)
	jmin := int(h[19]%40) + 30        // 30 to 69 bytes
	jmax := jmin + int(h[20]%60) + 20 // 50 to 149 bytes

	return AWGParams{
		Jc:   jc,
		Jmin: jmin,
		Jmax: jmax,
		S1:   s1,
		S2:   s2,
		H1:   h1,
		H2:   h2,
		H3:   h3,
		H4:   h4,
	}
}

// EffectiveAWGParams returns custom parameters from Tunnel if provided, or derived defaults.
func EffectiveAWGParams(t *config.Tunnel) AWGParams {
	p := DeriveAWGParams(t.Secret)
	if t.AWGJc > 0 {
		p.Jc = t.AWGJc
	}
	if t.AWGJmin > 0 {
		p.Jmin = t.AWGJmin
	}
	if t.AWGJmax > 0 {
		p.Jmax = t.AWGJmax
	}
	if t.AWGS1 > 0 {
		p.S1 = t.AWGS1
	}
	if t.AWGS2 > 0 {
		p.S2 = t.AWGS2
	}
	if t.AWGH1 > 0 {
		p.H1 = t.AWGH1
	}
	if t.AWGH2 > 0 {
		p.H2 = t.AWGH2
	}
	if t.AWGH3 > 0 {
		p.H3 = t.AWGH3
	}
	if t.AWGH4 > 0 {
		p.H4 = t.AWGH4
	}
	return p
}

// GenerateAWGConfig generates an AmneziaWG / WireGuard compatible .conf configuration file.
// If clientIP is not specified, it defaults to 10.88.1.2/32.
func GenerateAWGConfig(t *config.Tunnel, serverEndpoint string, clientSubnet string) (string, error) {
	myPriv, _ := DeriveWGKey(t.Secret, string(config.RoleKharej))
	_, peerPub := DeriveWGKey(t.Secret, string(config.RoleIran))
	params := EffectiveAWGParams(t)

	port := t.Port
	if port <= 0 {
		port = 51820
	}

	endpoint := serverEndpoint
	if endpoint == "" {
		endpoint = t.IranAddr
	}
	if _, _, err := net.SplitHostPort(endpoint); err != nil {
		endpoint = net.JoinHostPort(endpoint, strconv.Itoa(port))
	}

	conf := fmt.Sprintf(`[Interface]
Address = 10.88.1.2/32
PrivateKey = %s
DNS = 1.1.1.1, 8.8.8.8
Jc = %d
Jmin = %d
Jmax = %d
S1 = %d
S2 = %d
H1 = %d
H2 = %d
H3 = %d
H4 = %d

[Peer]
PublicKey = %s
Endpoint = %s
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`, myPriv, params.Jc, params.Jmin, params.Jmax, params.S1, params.S2,
		params.H1, params.H2, params.H3, params.H4,
		peerPub, endpoint)

	return conf, nil
}

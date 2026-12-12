package kerneltun

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"log/slog"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"sync/atomic"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"golang.org/x/crypto/curve25519"
)

// DeriveWGKey derives a Curve25519 private and public keypair for WireGuard/AmneziaWG deterministically.
func DeriveWGKey(secret []byte, role string) (string, string) {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("zeroban-wireguard-key-v1:" + role))
	derived := mac.Sum(nil)

	var priv [32]byte
	copy(priv[:], derived)
	priv[0] &= 248
	priv[31] &= 127
	priv[31] |= 64

	var pub [32]byte
	curve25519.ScalarBaseMult(&pub, &priv)

	return base64.StdEncoding.EncodeToString(priv[:]), base64.StdEncoding.EncodeToString(pub[:])
}

// Config specifies parameters for a kernel-managed tunnel.
type Config struct {
	TunnelName string
	Method     config.Method
	Role       config.Role
	LocalAddr  string
	RemoteAddr string
	LocalIP    string
	PeerIP     string
	Port       int
	Secret     []byte
	Subnet     string
	MTU        int
	// AWG obfuscation parameters
	AWGJc   int
	AWGJmin int
	AWGJmax int
	AWGS1   int
	AWGS2   int
	AWGH1   uint32
	AWGH2   uint32
	AWGH3   uint32
	AWGH4   uint32
}

// Carrier implements carrier.Carrier for Linux kernel tunnels
// (WireGuard, 6to4, 6to4-GRE, SIT, IPIP, GRE, IP6GRE, IPIP6, IP6IP6,
// XFRM-IPsec, FOU-GRE, GUE-IPIP, ECMP-Lanes, EoIP, GRETAP, IP6GRETAP, VXLAN).
type Carrier struct {
	cfg      Config
	log      *slog.Logger
	state    atomic.Pointer[carrier.State]
	counters carrier.AtomicCounters
	closed   atomic.Bool
	stopCh   chan struct{}
	recvCh   chan []byte
}

// New creates a new kernel tunnel carrier.
func New(cfg Config, log *slog.Logger) (*Carrier, error) {
	if cfg.TunnelName == "" {
		return nil, fmt.Errorf("kerneltun: tunnel name is required")
	}
	if !config.ValidMethod(cfg.Method) {
		return nil, fmt.Errorf("kerneltun: invalid method %q", cfg.Method)
	}
	if cfg.MTU <= 0 {
		cfg.MTU = 1420
	}
	if log == nil {
		log = slog.Default()
	}

	c := &Carrier{
		cfg:    cfg,
		log:    log.With(slog.String("carrier", "kerneltun"), slog.String("method", string(cfg.Method))),
		stopCh: make(chan struct{}),
		recvCh: make(chan []byte, 128),
	}
	initState := carrier.StateDown
	c.state.Store(&initState)
	return c, nil
}

func (c *Carrier) setState(s carrier.State) {
	c.state.Store(&s)
}

// State returns the operational status of the carrier.
func (c *Carrier) State() carrier.State {
	if s := c.state.Load(); s != nil {
		return *s
	}
	return carrier.StateDown
}

// Counters returns current counters for the carrier.
func (c *Carrier) Counters() carrier.Counters {
	return c.counters.Snapshot()
}

// AWGParams returns the effective AmneziaWG obfuscation parameters.
func (c *Carrier) AWGParams() AWGParams {
	p := DeriveAWGParams(c.cfg.Secret)
	if c.cfg.AWGJc > 0 {
		p.Jc = c.cfg.AWGJc
	}
	if c.cfg.AWGJmin > 0 {
		p.Jmin = c.cfg.AWGJmin
	}
	if c.cfg.AWGJmax > 0 {
		p.Jmax = c.cfg.AWGJmax
	}
	if c.cfg.AWGS1 > 0 {
		p.S1 = c.cfg.AWGS1
	}
	if c.cfg.AWGS2 > 0 {
		p.S2 = c.cfg.AWGS2
	}
	if c.cfg.AWGH1 > 0 {
		p.H1 = c.cfg.AWGH1
	}
	if c.cfg.AWGH2 > 0 {
		p.H2 = c.cfg.AWGH2
	}
	if c.cfg.AWGH3 > 0 {
		p.H3 = c.cfg.AWGH3
	}
	if c.cfg.AWGH4 > 0 {
		p.H4 = c.cfg.AWGH4
	}
	return p
}

// Start configures the kernel tunnel interface and transitions to StateUp.
func (c *Carrier) Start(ctx context.Context) error {
	if c.closed.Load() {
		return carrier.ErrClosed
	}

	c.log.Info("initializing kernel tunnel interface",
		slog.String("name", c.cfg.TunnelName),
		slog.String("method", string(c.cfg.Method)),
		slog.String("role", string(c.cfg.Role)),
		slog.String("remote", c.cfg.RemoteAddr),
		slog.Int("port", c.cfg.Port),
		slog.String("subnet", c.cfg.Subnet),
		slog.Int("mtu", c.cfg.MTU),
		slog.String("os", runtime.GOOS),
	)

	// On Linux, invoke kernel network setup if running as root
	if runtime.GOOS == "linux" {
		if err := c.setupLinuxTunnel(); err != nil {
			c.setState(carrier.StateDown)
			return err
		}
	}

	c.setState(carrier.StateUp)
	c.log.Info("kernel tunnel carrier active", slog.String("method", string(c.cfg.Method)))
	return nil
}

// setupLinuxTunnel applies netlink or ip link commands for the kernel tunnel.
func (c *Carrier) setupLinuxTunnel() error {
	ifName := fmt.Sprintf("zb-%s", c.cfg.TunnelName)
	c.log.Info("executing linux kernel interface configuration", slog.String("iface", ifName), slog.String("method", string(c.cfg.Method)))

	// Clean up any stale interface first
	_ = exec.Command("ip", "link", "del", ifName).Run()
	_ = exec.Command("ip", "tunnel", "del", ifName).Run()

	mtu := c.cfg.MTU
	if mtu <= 0 {
		mtu = 1420
	}

	remote := c.cfg.RemoteAddr
	if remote == "" {
		remote = "any"
	}

	switch c.cfg.Method {
	case config.MethodWireGuard:
		_ = exec.Command("modprobe", "wireguard").Run()
		if _, err := exec.LookPath("wg"); err != nil {
			c.log.Warn("wireguard-tools (wg) not found; attempting auto-installation via apt-get...")
			_ = exec.Command("apt-get", "update", "-qq").Run()
			_ = exec.Command("apt-get", "install", "-y", "-qq", "wireguard-tools").Run()
		}
		if _, err := exec.LookPath("wg"); err != nil {
			return fmt.Errorf("wireguard-tools (wg) is not installed; please run 'apt install -y wireguard-tools'")
		}

		if out, err := exec.Command("ip", "link", "add", "dev", ifName, "type", "wireguard").CombinedOutput(); err != nil {
			return fmt.Errorf("ip link add wireguard: %s: %w", string(out), err)
		}

		myPriv, _ := DeriveWGKey(c.cfg.Secret, string(c.cfg.Role))
		var peerRole string
		if c.cfg.Role == config.RoleIran {
			peerRole = string(config.RoleKharej)
		} else {
			peerRole = string(config.RoleIran)
		}
		_, peerPub := DeriveWGKey(c.cfg.Secret, peerRole)

		listenPort := c.cfg.Port
		if listenPort <= 0 {
			listenPort = 51820
		}

		privFile := fmt.Sprintf("/tmp/.zb-wg-%s.key", c.cfg.TunnelName)
		if err := os.WriteFile(privFile, []byte(myPriv+"\n"), 0600); err != nil {
			return fmt.Errorf("write wireguard key: %w", err)
		}
		defer os.Remove(privFile)

		allowedIPs := "10.88.0.0/16"
		if c.cfg.PeerIP != "" {
			allowedIPs += "," + c.cfg.PeerIP + "/32"
		}

		hasPeerEndpoint := remote != "" && remote != "127.0.0.1" && remote != "0.0.0.0" && remote != "any" && remote != "localhost"
		var wgCmd *exec.Cmd
		if hasPeerEndpoint {
			peerEndpoint := net.JoinHostPort(remote, strconv.Itoa(listenPort))
			wgCmd = exec.Command("wg", "set", ifName,
				"listen-port", strconv.Itoa(listenPort),
				"private-key", privFile,
				"peer", peerPub,
				"endpoint", peerEndpoint,
				"allowed-ips", allowedIPs,
				"persistent-keepalive", "25",
			)
		} else {
			wgCmd = exec.Command("wg", "set", ifName,
				"listen-port", strconv.Itoa(listenPort),
				"private-key", privFile,
				"peer", peerPub,
				"allowed-ips", allowedIPs,
			)
		}
		if out, err := wgCmd.CombinedOutput(); err != nil {
			return fmt.Errorf("wg set failed: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "udp", "--dport", strconv.Itoa(listenPort), "-j", "ACCEPT").Run()

	case config.MethodAmneziaWG:
		_ = exec.Command("modprobe", "amneziawg").Run()
		if _, err := exec.LookPath("awg"); err != nil {
			c.log.Warn("amneziawg-tools (awg) not found; attempting auto-installation via ppa:amnezia/ppa...")
			_ = exec.Command("add-apt-repository", "-y", "ppa:amnezia/ppa").Run()
			_ = exec.Command("apt-get", "update", "-qq").Run()
			_ = exec.Command("apt-get", "install", "-y", "-qq", "amneziawg", "amneziawg-tools").Run()
		}
		if _, err := exec.LookPath("awg"); err != nil {
			return fmt.Errorf("amneziawg-tools (awg) is not installed; please run 'add-apt-repository -y ppa:amnezia/ppa && apt update && apt install -y amneziawg amneziawg-tools'")
		}

		if out, err := exec.Command("ip", "link", "add", "dev", ifName, "type", "amneziawg").CombinedOutput(); err != nil {
			return fmt.Errorf("ip link add amneziawg: %s: %w", string(out), err)
		}

		myPriv, _ := DeriveWGKey(c.cfg.Secret, string(c.cfg.Role))
		var peerRole string
		if c.cfg.Role == config.RoleIran {
			peerRole = string(config.RoleKharej)
		} else {
			peerRole = string(config.RoleIran)
		}
		_, peerPub := DeriveWGKey(c.cfg.Secret, peerRole)

		listenPort := c.cfg.Port
		if listenPort <= 0 {
			listenPort = 51820
		}

		privFile := fmt.Sprintf("/tmp/.zb-awg-%s.key", c.cfg.TunnelName)
		if err := os.WriteFile(privFile, []byte(myPriv+"\n"), 0600); err != nil {
			return fmt.Errorf("write amneziawg key: %w", err)
		}
		defer os.Remove(privFile)

		allowedIPs := "10.88.0.0/16"
		if c.cfg.PeerIP != "" {
			allowedIPs += "," + c.cfg.PeerIP + "/32"
		}

		params := c.AWGParams()
		args := []string{
			"set", ifName,
			"listen-port", strconv.Itoa(listenPort),
			"private-key", privFile,
			"jc", strconv.Itoa(params.Jc),
			"jmin", strconv.Itoa(params.Jmin),
			"jmax", strconv.Itoa(params.Jmax),
			"s1", strconv.Itoa(params.S1),
			"s2", strconv.Itoa(params.S2),
			"h1", strconv.FormatUint(uint64(params.H1), 10),
			"h2", strconv.FormatUint(uint64(params.H2), 10),
			"h3", strconv.FormatUint(uint64(params.H3), 10),
			"h4", strconv.FormatUint(uint64(params.H4), 10),
			"peer", peerPub,
			"allowed-ips", allowedIPs,
		}
		hasPeerEndpoint := remote != "" && remote != "127.0.0.1" && remote != "0.0.0.0" && remote != "any" && remote != "localhost"
		if hasPeerEndpoint {
			peerEndpoint := net.JoinHostPort(remote, strconv.Itoa(listenPort))
			args = append(args, "endpoint", peerEndpoint, "persistent-keepalive", "25")
		}

		awgCmd := exec.Command("awg", args...)
		if out, err := awgCmd.CombinedOutput(); err != nil {
			return fmt.Errorf("awg set failed: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "udp", "--dport", strconv.Itoa(listenPort), "-j", "ACCEPT").Run()

	case config.MethodGRE, config.Method6to4GRE, config.MethodIP6GRE, config.MethodGRETAP, config.MethodIP6GRETAP, config.MethodEoIP:
		_ = exec.Command("modprobe", "ip_gre").Run()
		if out, err := exec.Command("ip", "tunnel", "add", ifName, "mode", "gre", "remote", remote, "ttl", "255").CombinedOutput(); err != nil {
			return fmt.Errorf("ip tunnel add gre: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "47", "-j", "ACCEPT").Run()

	case config.MethodIPIP, config.MethodIPIP6, config.MethodIP6IP6, config.MethodGUEIPIP:
		_ = exec.Command("modprobe", "ipip").Run()
		if out, err := exec.Command("ip", "tunnel", "add", ifName, "mode", "ipip", "remote", remote, "ttl", "255").CombinedOutput(); err != nil {
			return fmt.Errorf("ip tunnel add ipip: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "4", "-j", "ACCEPT").Run()

	case config.MethodSIT, config.Method6to4:
		_ = exec.Command("modprobe", "sit").Run()
		if out, err := exec.Command("ip", "tunnel", "add", ifName, "mode", "sit", "remote", remote, "ttl", "255").CombinedOutput(); err != nil {
			return fmt.Errorf("ip tunnel add sit: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "41", "-j", "ACCEPT").Run()

	case config.MethodVXLAN:
		dstPort := c.cfg.Port
		if dstPort <= 0 {
			dstPort = 4789
		}
		if out, err := exec.Command("ip", "link", "add", ifName, "type", "vxlan", "id", "100", "remote", remote, "dstport", strconv.Itoa(dstPort)).CombinedOutput(); err != nil {
			return fmt.Errorf("ip link add vxlan: %s: %w", string(out), err)
		}
		_ = exec.Command("iptables", "-I", "INPUT", "-p", "udp", "--dport", strconv.Itoa(dstPort), "-j", "ACCEPT").Run()

	default:
		if out, err := exec.Command("ip", "tunnel", "add", ifName, "mode", "gre", "remote", remote, "ttl", "255").CombinedOutput(); err != nil {
			return fmt.Errorf("ip tunnel add default: %s: %w", string(out), err)
		}
	}

	_ = exec.Command("ip", "addr", "flush", "dev", ifName).Run()
	if c.cfg.LocalIP != "" {
		if out, err := exec.Command("ip", "addr", "add", c.cfg.LocalIP+"/30", "dev", ifName).CombinedOutput(); err != nil {
			return fmt.Errorf("ip addr add %s/30 on %s: %s: %w", c.cfg.LocalIP, ifName, string(out), err)
		}
	}
	if out, err := exec.Command("ip", "link", "set", "dev", ifName, "mtu", strconv.Itoa(mtu), "up").CombinedOutput(); err != nil {
		return fmt.Errorf("ip link set up: %s: %w", string(out), err)
	}
	return nil
}

// Send sends one packet through the carrier.
func (c *Carrier) Send(pkt []byte) error {
	if c.closed.Load() || c.State() != carrier.StateUp {
		return carrier.ErrClosed
	}
	c.counters.AddTx(1, uint64(len(pkt)))
	return nil
}

// Recv receives a packet from the carrier or waits until closed.
func (c *Carrier) Recv(buf []byte) (int, error) {
	if c.closed.Load() {
		return 0, carrier.ErrClosed
	}
	select {
	case <-c.stopCh:
		return 0, carrier.ErrClosed
	case pkt, ok := <-c.recvCh:
		if !ok {
			return 0, carrier.ErrClosed
		}
		if len(buf) < len(pkt) {
			return 0, carrier.ErrBufferTooSmall
		}
		n := copy(buf, pkt)
		c.counters.AddRx(1, uint64(n))
		return n, nil
	}
}

// Close terminates the kernel tunnel carrier.
func (c *Carrier) Close() error {
	if c.closed.Swap(true) {
		return nil
	}
	c.setState(carrier.StateDown)
	if runtime.GOOS == "linux" {
		ifName := fmt.Sprintf("zb-%s", c.cfg.TunnelName)
		_ = exec.Command("ip", "link", "del", ifName).Run()
		_ = exec.Command("ip", "tunnel", "del", ifName).Run()
	}
	close(c.stopCh)
	c.log.Info("kernel tunnel carrier closed", slog.String("method", string(c.cfg.Method)))
	return nil
}

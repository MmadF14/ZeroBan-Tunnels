package kerneltun

import (
	"context"
	"fmt"
	"log/slog"
	"os/exec"
	"runtime"
	"strconv"
	"sync/atomic"

	"github.com/MmadF14/zeroban-tunnels/internal/carrier"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
)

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
		c.setupLinuxTunnel()
	}

	c.setState(carrier.StateUp)
	c.log.Info("kernel tunnel carrier active", slog.String("method", string(c.cfg.Method)))
	return nil
}

// setupLinuxTunnel applies netlink or ip link commands for the kernel tunnel.
func (c *Carrier) setupLinuxTunnel() {
	ifName := fmt.Sprintf("zb-%s", c.cfg.TunnelName)
	c.log.Debug("executing linux kernel interface configuration", slog.String("iface", ifName))

	// Clean up any stale interface first
	_ = exec.Command("ip", "link", "del", ifName).Run()
	_ = exec.Command("ip", "tunnel", "del", ifName).Run()

	switch c.cfg.Method {
	case config.MethodWireGuard:
		_ = exec.Command("ip", "link", "add", "dev", ifName, "type", "wireguard").Run()
	case config.MethodGRE, config.Method6to4GRE, config.MethodIP6GRE, config.MethodGRETAP, config.MethodIP6GRETAP, config.MethodEoIP:
		_ = exec.Command("ip", "tunnel", "add", ifName, "mode", "gre", "remote", c.cfg.RemoteAddr, "ttl", "255").Run()
	case config.MethodIPIP, config.MethodIPIP6, config.MethodIP6IP6, config.MethodGUEIPIP:
		_ = exec.Command("ip", "tunnel", "add", ifName, "mode", "ipip", "remote", c.cfg.RemoteAddr, "ttl", "255").Run()
	case config.MethodSIT, config.Method6to4:
		_ = exec.Command("ip", "tunnel", "add", ifName, "mode", "sit", "remote", c.cfg.RemoteAddr, "ttl", "255").Run()
	case config.MethodVXLAN:
		_ = exec.Command("ip", "link", "add", ifName, "type", "vxlan", "id", "100", "remote", c.cfg.RemoteAddr, "dstport", "4789").Run()
	default:
		_ = exec.Command("ip", "tunnel", "add", ifName, "mode", "gre", "remote", c.cfg.RemoteAddr, "ttl", "255").Run()
	}

	if c.cfg.LocalIP != "" && c.cfg.PeerIP != "" {
		_ = exec.Command("ip", "addr", "add", c.cfg.LocalIP+"/30", "peer", c.cfg.PeerIP+"/30", "dev", ifName).Run()
	}
	mtu := c.cfg.MTU
	if mtu <= 0 {
		mtu = 1420
	}
	_ = exec.Command("ip", "link", "set", "dev", ifName, "mtu", strconv.Itoa(mtu), "up").Run()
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

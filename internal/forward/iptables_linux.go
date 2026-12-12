//go:build linux

package forward

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

const iptablesTimeout = 5 * time.Second

type iptablesBackend struct{}

func (b *iptablesBackend) Apply(ctx context.Context, cfg Config) error {
	iface := cfg.IfaceName()

	// Ensure base chains exist
	if err := b.initChains(ctx); err != nil {
		return err
	}

	// Clean any previous rules for this interface first
	_ = b.flushTunnelRules(ctx, cfg)

	// Always accept traffic arriving on this tunnel interface (ICMP echo, peer packets)
	_ = b.run(ctx, "-t", "filter", "-A", "ZB-INPUT", "-i", iface, "-j", "ACCEPT")

	// Always accept incoming traffic on the carrier listen port (TCP & UDP)
	if cfg.Port > 0 {
		_ = b.run(ctx, "-t", "filter", "-A", "ZB-INPUT", "-p", "tcp", "--dport", strconv.Itoa(cfg.Port), "-j", "ACCEPT")
		_ = b.run(ctx, "-t", "filter", "-A", "ZB-INPUT", "-p", "udp", "--dport", strconv.Itoa(cfg.Port), "-j", "ACCEPT")
	}

	if cfg.Role == config.RoleIran {
		// 1. Forwarding acceptance
		if err := b.run(ctx, "-t", "filter", "-A", "ZB-FORWARD", "-o", iface, "-j", "ACCEPT"); err != nil {
			return err
		}
		if err := b.run(ctx, "-t", "filter", "-A", "ZB-FORWARD", "-i", iface, "-j", "ACCEPT"); err != nil {
			return err
		}

		// 2. MSS clamping
		if err := b.run(ctx, "-t", "mangle", "-A", "ZB-FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"); err != nil {
			return err
		}
		_ = b.run(ctx, "-t", "mangle", "-A", "ZB-FORWARD", "-i", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu")

		// 3. Accounting rules for each peer
		for _, p := range cfg.Peers {
			_ = b.run(ctx, "-t", "filter", "-A", "ZB-FORWARD", "-d", p.IP.String(), "-j", "ACCEPT")
		}

		// 4. Forwards: DNAT and optional SNAT across active peers
		activePeers := cfg.ActivePeers()
		for _, f := range cfg.Forwards {
			if !f.Enabled {
				continue
			}
			proto := string(f.Proto)
			targetPort := f.DestPort
			if f.TargetPort > 0 {
				targetPort = f.TargetPort
			}

			if f.TargetAddr != "" {
				// Multi-hop relay chaining: forward directly to target address/relay hop
				dest := fmt.Sprintf("%s:%d", f.TargetAddr, targetPort)
				err := b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", proto, "--dport", strconv.Itoa(f.PublicPort), "-j", "DNAT", "--to-destination", dest)
				if err != nil {
					return fmt.Errorf("dnat relay forward %d: %w", f.ID, err)
				}
				if f.Mode == config.ModeSNAT {
					_ = b.run(ctx, "-t", "nat", "-A", "ZB-POSTROUTING", "-o", iface, "-p", proto, "-d", f.TargetAddr, "--dport", strconv.Itoa(targetPort), "-j", "SNAT", "--to-source", cfg.IranIP.String())
				}
				continue
			}

			if len(activePeers) <= 1 {
				destIP := cfg.KharejIP.String()
				if len(activePeers) == 1 {
					destIP = activePeers[0].IP.String()
				}
				dest := fmt.Sprintf("%s:%d", destIP, f.DestPort)
				err := b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", proto, "--dport", strconv.Itoa(f.PublicPort), "-j", "DNAT", "--to-destination", dest)
				if err != nil {
					return fmt.Errorf("dnat forward %d: %w", f.ID, err)
				}
			} else {
				// Multi-peer balancing across active peers with nth rule
				for i := 0; i < len(activePeers)-1; i++ {
					every := len(activePeers) - i
					dest := fmt.Sprintf("%s:%d", activePeers[i].IP.String(), f.DestPort)
					err := b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", proto, "--dport", strconv.Itoa(f.PublicPort),
						"-m", "statistic", "--mode", "nth", "--every", strconv.Itoa(every), "--packet", "0",
						"-j", "DNAT", "--to-destination", dest)
					if err != nil {
						return fmt.Errorf("dnat multi-peer forward %d (peer %d): %w", f.ID, i, err)
					}
				}
				// Last active peer takes the rest
				lastDest := fmt.Sprintf("%s:%d", activePeers[len(activePeers)-1].IP.String(), f.DestPort)
				err := b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", proto, "--dport", strconv.Itoa(f.PublicPort),
					"-j", "DNAT", "--to-destination", lastDest)
				if err != nil {
					return fmt.Errorf("dnat multi-peer forward %d (last peer): %w", f.ID, err)
				}
			}

			// SNAT rule if configured
			if f.Mode == config.ModeSNAT {
				if len(activePeers) <= 1 {
					destIP := cfg.KharejIP.String()
					if len(activePeers) == 1 {
						destIP = activePeers[0].IP.String()
					}
					err := b.run(ctx, "-t", "nat", "-A", "ZB-POSTROUTING", "-o", iface, "-p", proto, "-d", destIP, "--dport", strconv.Itoa(f.DestPort), "-j", "SNAT", "--to-source", cfg.IranIP.String())
					if err != nil {
						return fmt.Errorf("snat forward %d: %w", f.ID, err)
					}
				} else {
					for _, p := range activePeers {
						err := b.run(ctx, "-t", "nat", "-A", "ZB-POSTROUTING", "-o", iface, "-p", proto, "-d", p.IP.String(), "--dport", strconv.Itoa(f.DestPort), "-j", "SNAT", "--to-source", cfg.IranIP.String())
						if err != nil {
							return fmt.Errorf("snat multi-peer forward %d (peer %s): %w", f.ID, p.IP.String(), err)
						}
					}
				}
			}
		}

		// 5. Always ensure MASQUERADE on Iran tunnel interface for clean return routing
		_ = b.run(ctx, "-t", "nat", "-A", "ZB-POSTROUTING", "-o", iface, "-j", "MASQUERADE")

		_ = ensureIPForwarding()
		return nil
	}

	// RoleKharej
	// 1. Save connmark for new connections coming in on tunnel interface
	markHex := fmt.Sprintf("0x%x", cfg.Mark)
	err := b.run(ctx, "-t", "mangle", "-A", "ZB-PREROUTING", "-i", iface, "-m", "conntrack", "--ctstate", "NEW", "-j", "CONNMARK", "--set-mark", markHex)
	if err != nil {
		return fmt.Errorf("kharej connmark set: %w", err)
	}

	// 2. Restore mark on local replies
	err = b.run(ctx, "-t", "mangle", "-A", "ZB-OUTPUT", "-m", "connmark", "--mark", markHex, "-j", "CONNMARK", "--restore-mark")
	if err != nil {
		return fmt.Errorf("kharej connmark restore: %w", err)
	}

	// 3. Accept forwarding and input on tunnel interface
	_ = b.run(ctx, "-t", "filter", "-A", "ZB-FORWARD", "-o", iface, "-j", "ACCEPT")
	_ = b.run(ctx, "-t", "filter", "-A", "ZB-FORWARD", "-i", iface, "-j", "ACCEPT")
	_ = b.run(ctx, "-t", "filter", "-A", "ZB-INPUT", "-i", iface, "-j", "ACCEPT")

	// 3.5. MSS clamping on Kharej to avoid PMTU black holes
	_ = b.run(ctx, "-t", "mangle", "-A", "ZB-FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu")
	_ = b.run(ctx, "-t", "mangle", "-A", "ZB-FORWARD", "-i", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu")

	// 4. Setup policy routing via netlink
	if err := setupPolicyRouting(cfg); err != nil {
		return fmt.Errorf("kharej policy routing: %w", err)
	}

	// 5. Port forwarding rules on Kharej
	for _, f := range cfg.Forwards {
		if !f.Enabled {
			continue
		}
		if f.TargetAddr == "127.0.0.1" {
			// Explicit localhost redirect
			_ = os.WriteFile("/proc/sys/net/ipv4/conf/all/route_localnet", []byte("1\n"), 0644)
			_ = os.WriteFile(fmt.Sprintf("/proc/sys/net/ipv4/conf/%s/route_localnet", iface), []byte("1\n"), 0644)
			dest := fmt.Sprintf("127.0.0.1:%d", f.DestPort)
			_ = b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", string(f.Proto), "-i", iface, "--dport", strconv.Itoa(f.DestPort), "-j", "DNAT", "--to-destination", dest)
		} else if f.TargetAddr != "" {
			// Multi-hop relay chaining: forward to external target address
			targetPort := f.DestPort
			if f.TargetPort > 0 {
				targetPort = f.TargetPort
			}
			dest := fmt.Sprintf("%s:%d", f.TargetAddr, targetPort)
			_ = b.run(ctx, "-t", "nat", "-A", "ZB-PREROUTING", "-p", string(f.Proto), "-i", iface, "--dport", strconv.Itoa(f.DestPort), "-j", "DNAT", "--to-destination", dest)
			_ = b.run(ctx, "-t", "nat", "-A", "ZB-POSTROUTING", "-p", string(f.Proto), "-d", f.TargetAddr, "--dport", strconv.Itoa(targetPort), "-j", "MASQUERADE")
		} else {
			// Direct local delivery: local service (Xray/VLESS/Marzban) listens on 0.0.0.0:DestPort
			// Accept directly on the tunnel IP without mangling packets
			_ = b.run(ctx, "-t", "filter", "-A", "ZB-INPUT", "-p", string(f.Proto), "-i", iface, "--dport", strconv.Itoa(f.DestPort), "-j", "ACCEPT")
		}
	}

	return nil
}

func (b *iptablesBackend) Teardown(ctx context.Context, cfg Config) error {
	_ = b.flushTunnelRules(ctx, cfg)
	if cfg.Role == config.RoleKharej {
		_ = teardownPolicyRouting(cfg)
	}
	return nil
}

func (b *iptablesBackend) Stats(ctx context.Context, cfg Config) (map[int64]Accounting, error) {
	stats := make(map[int64]Accounting)
	if cfg.Role != config.RoleIran {
		return stats, nil
	}

	out, err := sysutil.Run(ctx, iptablesTimeout, "iptables", "-t", "nat", "-L", "ZB-PREROUTING", "-v", "-n", "-x")
	if err != nil {
		return stats, err
	}

	lines := strings.Split(string(out), "\n")
	for _, f := range cfg.Forwards {
		targetPort := fmt.Sprintf("dpt:%d", f.PublicPort)
		targetProto := string(f.Proto)

		for _, line := range lines {
			fields := strings.Fields(line)
			if len(fields) < 10 {
				continue
			}
			// fields[0]=pkts, fields[1]=bytes, fields[3]=prot
			if fields[3] == targetProto && strings.Contains(line, targetPort) {
				pkts, _ := strconv.ParseUint(fields[0], 10, 64)
				bytesVal, _ := strconv.ParseUint(fields[1], 10, 64)
				stats[f.ID] = Accounting{Packets: pkts, Bytes: bytesVal}
				break
			}
		}
	}

	return stats, nil
}

func (b *iptablesBackend) CheckDrift(ctx context.Context, cfg Config) (bool, error) {
	iface := cfg.IfaceName()

	if cfg.Role == config.RoleIran {
		checks := [][]string{
			{"-t", "filter", "-C", "FORWARD", "-j", "ZB-FORWARD"},
			{"-t", "mangle", "-C", "FORWARD", "-j", "ZB-FORWARD"},
			{"-t", "nat", "-C", "PREROUTING", "-j", "ZB-PREROUTING"},
			{"-t", "nat", "-C", "POSTROUTING", "-j", "ZB-POSTROUTING"},
			{"-t", "filter", "-C", "ZB-FORWARD", "-o", iface, "-j", "ACCEPT"},
			{"-t", "filter", "-C", "ZB-FORWARD", "-i", iface, "-j", "ACCEPT"},
			{"-t", "mangle", "-C", "ZB-FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"},
		}
		for _, args := range checks {
			if err := b.run(ctx, args...); err != nil {
				var exitErr *sysutil.ExitError
				if errors.As(err, &exitErr) {
					return true, nil
				}
				return false, err
			}
		}

		for _, f := range cfg.Forwards {
			if !f.Enabled {
				continue
			}
			proto := string(f.Proto)
			dest := fmt.Sprintf("%s:%d", cfg.KharejIP.String(), f.DestPort)

			if err := b.run(ctx, "-t", "nat", "-C", "ZB-PREROUTING", "-p", proto, "--dport", strconv.Itoa(f.PublicPort), "-j", "DNAT", "--to-destination", dest); err != nil {
				var exitErr *sysutil.ExitError
				if errors.As(err, &exitErr) {
					return true, nil
				}
				return false, err
			}

			if f.Mode == config.ModeSNAT {
				if err := b.run(ctx, "-t", "nat", "-C", "ZB-POSTROUTING", "-o", iface, "-p", proto, "-d", cfg.KharejIP.String(), "--dport", strconv.Itoa(f.DestPort), "-j", "SNAT", "--to-source", cfg.IranIP.String()); err != nil {
					var exitErr *sysutil.ExitError
					if errors.As(err, &exitErr) {
						return true, nil
					}
					return false, err
				}
			}
		}

		return false, nil
	}

	// RoleKharej
	markHex := fmt.Sprintf("0x%x", cfg.Mark)
	kharejChecks := [][]string{
		{"-t", "mangle", "-C", "PREROUTING", "-j", "ZB-PREROUTING"},
		{"-t", "mangle", "-C", "OUTPUT", "-j", "ZB-OUTPUT"},
		{"-t", "filter", "-C", "FORWARD", "-j", "ZB-FORWARD"},
		{"-t", "mangle", "-C", "ZB-PREROUTING", "-i", iface, "-m", "conntrack", "--ctstate", "NEW", "-j", "CONNMARK", "--set-mark", markHex},
		{"-t", "mangle", "-C", "ZB-OUTPUT", "-m", "connmark", "--mark", markHex, "-j", "CONNMARK", "--restore-mark"},
		{"-t", "filter", "-C", "ZB-FORWARD", "-o", iface, "-j", "ACCEPT"},
		{"-t", "filter", "-C", "ZB-FORWARD", "-i", iface, "-j", "ACCEPT"},
	}
	for _, args := range kharejChecks {
		if err := b.run(ctx, args...); err != nil {
			var exitErr *sysutil.ExitError
			if errors.As(err, &exitErr) {
				return true, nil
			}
			return false, err
		}
	}

	return checkPolicyRoutingDrift(cfg)
}

func (b *iptablesBackend) initChains(ctx context.Context) error {
	chains := []struct {
		table string
		chain string
		base  string
	}{
		{"filter", "ZB-INPUT", "INPUT"},
		{"nat", "ZB-PREROUTING", "PREROUTING"},
		{"nat", "ZB-POSTROUTING", "POSTROUTING"},
		{"filter", "ZB-FORWARD", "FORWARD"},
		{"mangle", "ZB-FORWARD", "FORWARD"},
		{"mangle", "ZB-PREROUTING", "PREROUTING"},
		{"mangle", "ZB-OUTPUT", "OUTPUT"},
	}

	for _, c := range chains {
		// Create chain if not exists
		_ = b.run(ctx, "-t", c.table, "-N", c.chain)

		// Hook into base chain if not already jumped
		if err := b.run(ctx, "-t", c.table, "-C", c.base, "-j", c.chain); err != nil {
			_ = b.run(ctx, "-t", c.table, "-I", c.base, "1", "-j", c.chain)
		}
	}
	return nil
}

func (b *iptablesBackend) flushTunnelRules(ctx context.Context, cfg Config) error {
	iface := cfg.IfaceName()
	markHex := fmt.Sprintf("0x%x", cfg.Mark)

	// Only remove rules belonging to THIS tunnel so multiple tunnels on the same
	// host never wipe each other's iptables rules.
	tokens := []string{iface, markHex}
	if cfg.KharejIP.IsValid() {
		tokens = append(tokens, cfg.KharejIP.String())
	}
	if cfg.IranIP.IsValid() {
		tokens = append(tokens, cfg.IranIP.String())
	}
	for _, f := range cfg.Forwards {
		if f.TargetAddr != "" && f.TargetAddr != "127.0.0.1" {
			tokens = append(tokens, f.TargetAddr)
		}
	}
	for _, p := range cfg.Peers {
		if p.IP.IsValid() {
			tokens = append(tokens, p.IP.String())
		}
	}

	chains := []struct {
		table string
		chain string
	}{
		{"filter", "ZB-INPUT"},
		{"nat", "ZB-PREROUTING"},
		{"nat", "ZB-POSTROUTING"},
		{"filter", "ZB-FORWARD"},
		{"mangle", "ZB-FORWARD"},
		{"mangle", "ZB-PREROUTING"},
		{"mangle", "ZB-OUTPUT"},
	}

	for _, c := range chains {
		out, err := sysutil.Run(ctx, iptablesTimeout, "iptables", "-t", c.table, "-S", c.chain)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(out), "\n") {
			line = strings.TrimSpace(line)
			if !strings.HasPrefix(line, "-A "+c.chain+" ") {
				continue
			}
			matched := false
			for _, tok := range tokens {
				if tok != "" && strings.Contains(line, tok) {
					matched = true
					break
				}
			}
			if !matched {
				continue
			}
			fields := strings.Fields(line)
			if len(fields) >= 2 && fields[0] == "-A" {
				args := append([]string{"-t", c.table, "-D"}, fields[1:]...)
				_ = b.run(ctx, args...)
			}
		}
	}
	return nil
}

func (b *iptablesBackend) run(ctx context.Context, args ...string) error {
	_, err := sysutil.Run(ctx, iptablesTimeout, "iptables", args...)
	return err
}

func (b *iptablesBackend) PeerBytes(ctx context.Context, peerIP netip.Addr) (uint64, error) {
	out, err := sysutil.Run(ctx, iptablesTimeout, "iptables", "-t", "filter", "-L", "ZB-FORWARD", "-v", "-n", "-x")
	if err != nil {
		return 0, err
	}
	return parsePeerBytes(string(out), peerIP.String()), nil
}

func parsePeerBytes(output, peerIP string) uint64 {
	var total uint64
	lines := strings.Split(output, "\n")
	for _, line := range lines {
		fields := strings.Fields(line)
		// e.g. "105 147000 ACCEPT all -- * zb-t1 0.0.0.0/0 10.88.1.2"
		if len(fields) >= 9 && strings.Contains(fields[8], peerIP) {
			if bytesVal, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
				total += bytesVal
			}
		}
	}
	return total
}

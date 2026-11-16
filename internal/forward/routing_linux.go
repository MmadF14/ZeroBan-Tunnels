//go:build linux

package forward

import (
	"errors"
	"fmt"
	"os"

	"github.com/vishvananda/netlink"
)

// setupPolicyRouting sets up connmark/fwmark policy routing for preserve-ip mode on Kharej.
// Packets with mark are looked up in tableID, which routes default via the tunnel interface.
func setupPolicyRouting(cfg Config) error {
	link, err := netlink.LinkByName(cfg.IfaceName())
	if err != nil {
		return fmt.Errorf("find link %s: %w", cfg.IfaceName(), err)
	}

	// 1. Ensure ip rule: fwmark <mark> lookup <tableID>
	rule := netlink.NewRule()
	rule.Mark = cfg.Mark
	rule.Table = cfg.TableID
	rule.Priority = 1000

	rules, err := netlink.RuleList(netlink.FAMILY_V4)
	if err == nil {
		var exists bool
		for _, r := range rules {
			if r.Mark == cfg.Mark && r.Table == cfg.TableID {
				exists = true
				break
			}
		}
		if !exists {
			if err := netlink.RuleAdd(rule); err != nil {
				return fmt.Errorf("add rule fwmark 0x%x table %d: %w", cfg.Mark, cfg.TableID, err)
			}
		}
	}

	// 2. Ensure default route in tableID via tunnel interface
	route := &netlink.Route{
		LinkIndex: link.Attrs().Index,
		Table:     cfg.TableID,
		Scope:     netlink.SCOPE_UNIVERSE,
	}
	if err := netlink.RouteReplace(route); err != nil {
		return fmt.Errorf("add default route dev %s table %d: %w", cfg.IfaceName(), cfg.TableID, err)
	}

	// 3. Configure rp_filter (loose mode = 2) so incoming packets with external source IPs are not dropped
	_ = setRPFilter(cfg.IfaceName(), 2)

	// 4. Ensure ipv4 forwarding is enabled
	_ = ensureIPForwarding()

	return nil
}

// teardownPolicyRouting cleans up the routing rule and table routes.
func teardownPolicyRouting(cfg Config) error {
	rule := netlink.NewRule()
	rule.Mark = cfg.Mark
	rule.Table = cfg.TableID

	rules, err := netlink.RuleList(netlink.FAMILY_V4)
	if err == nil {
		for _, r := range rules {
			if r.Mark == cfg.Mark && r.Table == cfg.TableID {
				_ = netlink.RuleDel(&r)
			}
		}
	}

	link, err := netlink.LinkByName(cfg.IfaceName())
	if err == nil {
		route := &netlink.Route{
			LinkIndex: link.Attrs().Index,
			Table:     cfg.TableID,
			Scope:     netlink.SCOPE_UNIVERSE,
		}
		_ = netlink.RouteDel(route)
	}

	return nil
}

// checkPolicyRoutingDrift checks if the rule and route in tableID are present.
func checkPolicyRoutingDrift(cfg Config) (bool, error) {
	rules, err := netlink.RuleList(netlink.FAMILY_V4)
	if err != nil {
		return false, err
	}
	var ruleFound bool
	for _, r := range rules {
		if r.Mark == cfg.Mark && r.Table == cfg.TableID {
			ruleFound = true
			break
		}
	}
	if !ruleFound {
		return true, nil
	}

	link, err := netlink.LinkByName(cfg.IfaceName())
	if err != nil {
		return true, nil
	}

	routes, err := netlink.RouteListFiltered(netlink.FAMILY_V4, &netlink.Route{
		Table: cfg.TableID,
	}, netlink.RT_FILTER_TABLE)
	if err != nil || len(routes) == 0 {
		return true, nil
	}

	var defaultFound bool
	for _, rt := range routes {
		if rt.LinkIndex == link.Attrs().Index && rt.Dst == nil {
			defaultFound = true
			break
		}
	}
	return !defaultFound, nil
}

func setRPFilter(iface string, val int) error {
	paths := []string{
		fmt.Sprintf("/proc/sys/net/ipv4/conf/%s/rp_filter", iface),
		"/proc/sys/net/ipv4/conf/all/rp_filter",
	}
	valBytes := []byte(fmt.Sprintf("%d\n", val))
	for _, p := range paths {
		_ = os.WriteFile(p, valBytes, 0644)
	}
	return nil
}

func ensureIPForwarding() error {
	err := os.WriteFile("/proc/sys/net/ipv4/ip_forward", []byte("1\n"), 0644)
	if err != nil && !errors.Is(err, os.ErrPermission) {
		return err
	}
	return nil
}

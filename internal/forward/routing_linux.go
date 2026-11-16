//go:build linux

package forward

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

// setupPolicyRouting sets up connmark/fwmark policy routing for preserve-ip mode on Kharej.
// Packets with mark are looked up in tableID, which routes default via the tunnel interface.
func setupPolicyRouting(cfg Config) error {
	iface := cfg.IfaceName()
	markHex := fmt.Sprintf("0x%x", cfg.Mark)
	tableStr := strconv.Itoa(cfg.TableID)

	// 1. Ensure ip rule: fwmark <mark> lookup <tableID>
	ruleOut, _ := sysutil.Run(context.Background(), 2*time.Second, "ip", "rule", "show")
	if !strings.Contains(string(ruleOut), fmt.Sprintf("lookup %s", tableStr)) && !strings.Contains(string(ruleOut), fmt.Sprintf("lookup %d", cfg.TableID)) {
		_, _ = sysutil.Run(context.Background(), 2*time.Second, "ip", "rule", "add", "fwmark", markHex, "table", tableStr, "pref", "1000")
	}

	// 2. Ensure subnet route exists in tableID
	if cfg.Subnet != "" {
		_, _ = sysutil.Run(context.Background(), 2*time.Second, "ip", "route", "replace", cfg.Subnet, "dev", iface, "table", tableStr)
	}

	// 3. Ensure default route in tableID via tunnel interface
	var routeErr error
	if cfg.IranIP.IsValid() {
		_, routeErr = sysutil.Run(context.Background(), 2*time.Second, "ip", "route", "replace", "default", "via", cfg.IranIP.String(), "dev", iface, "onlink", "table", tableStr)
	}
	if routeErr != nil || !cfg.IranIP.IsValid() {
		_, routeErr = sysutil.Run(context.Background(), 2*time.Second, "ip", "route", "replace", "default", "dev", iface, "table", tableStr)
	}
	if routeErr != nil {
		return fmt.Errorf("ip route replace default dev %s table %s: %w", iface, tableStr, routeErr)
	}

	// 4. Configure rp_filter (loose mode = 2) so incoming packets with external source IPs are not dropped
	_ = setRPFilter(iface, 2)

	// 5. Ensure ipv4 forwarding is enabled
	_ = ensureIPForwarding()

	return nil
}

// teardownPolicyRouting cleans up the routing rule and table routes.
func teardownPolicyRouting(cfg Config) error {
	markHex := fmt.Sprintf("0x%x", cfg.Mark)
	tableStr := strconv.Itoa(cfg.TableID)

	_, _ = sysutil.Run(context.Background(), 2*time.Second, "ip", "route", "flush", "table", tableStr)
	_, _ = sysutil.Run(context.Background(), 2*time.Second, "ip", "rule", "del", "fwmark", markHex, "table", tableStr)
	return nil
}

// checkPolicyRoutingDrift checks if the rule and route in tableID are present.
func checkPolicyRoutingDrift(cfg Config) (bool, error) {
	tableStr := strconv.Itoa(cfg.TableID)
	out, err := sysutil.Run(context.Background(), 2*time.Second, "ip", "route", "show", "table", tableStr)
	if err != nil {
		// When table does not exist yet or has no routes, Linux returns exit status 2:
		// "Error: ipv4: FIB table does not exist. Dump terminated".
		// That means policy route is missing -> DRIFT detected, return true, nil so reconciler applies it.
		return true, nil
	}
	if !strings.Contains(string(out), cfg.IfaceName()) {
		return true, nil
	}

	ruleOut, err := sysutil.Run(context.Background(), 2*time.Second, "ip", "rule", "show")
	if err != nil {
		return true, nil
	}
	if !strings.Contains(string(ruleOut), fmt.Sprintf("lookup %s", tableStr)) && !strings.Contains(string(ruleOut), fmt.Sprintf("lookup %d", cfg.TableID)) {
		return true, nil
	}

	return false, nil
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

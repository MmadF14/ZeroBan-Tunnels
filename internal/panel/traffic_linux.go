//go:build linux

package panel

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ReadInterfaceStats reads cumulative rx/tx bytes and kernel ifindex from Linux sysfs for ifaceName (e.g. "zb-tun1").
func ReadInterfaceStats(ifaceName string) (rx uint64, tx uint64, ifindex int, err error) {
	base := filepath.Join("/sys/class/net", ifaceName)
	rxB, err1 := os.ReadFile(filepath.Join(base, "statistics", "rx_bytes"))
	txB, err2 := os.ReadFile(filepath.Join(base, "statistics", "tx_bytes"))
	if err1 != nil || err2 != nil {
		return 0, 0, 0, fmt.Errorf("read stats for %s: %v, %v", ifaceName, err1, err2)
	}

	rx, _ = strconv.ParseUint(strings.TrimSpace(string(rxB)), 10, 64)
	tx, _ = strconv.ParseUint(strings.TrimSpace(string(txB)), 10, 64)
	if idxB, errIdx := os.ReadFile(filepath.Join(base, "ifindex")); errIdx == nil {
		ifindex, _ = strconv.Atoi(strings.TrimSpace(string(idxB)))
	}
	return rx, tx, ifindex, nil
}

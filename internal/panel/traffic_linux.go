//go:build linux

package panel

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ReadInterfaceStats reads cumulative rx and tx bytes from Linux sysfs for ifaceName (e.g. "zb-tun1").
func ReadInterfaceStats(ifaceName string) (rx uint64, tx uint64, err error) {
	rxPath := filepath.Join("/sys/class/net", ifaceName, "statistics", "rx_bytes")
	txPath := filepath.Join("/sys/class/net", ifaceName, "statistics", "tx_bytes")

	rxB, err1 := os.ReadFile(rxPath)
	txB, err2 := os.ReadFile(txPath)
	if err1 != nil || err2 != nil {
		return 0, 0, fmt.Errorf("read stats for %s: %v, %v", ifaceName, err1, err2)
	}

	rx, _ = strconv.ParseUint(strings.TrimSpace(string(rxB)), 10, 64)
	tx, _ = strconv.ParseUint(strings.TrimSpace(string(txB)), 10, 64)
	return rx, tx, nil
}

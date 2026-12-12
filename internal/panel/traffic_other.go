//go:build !linux

package panel

import "errors"

// ReadInterfaceStats is a stub for non-Linux OS environments (e.g. tests on Windows or macOS).
func ReadInterfaceStats(ifaceName string) (rx uint64, tx uint64, ifindex int, err error) {
	return 0, 0, 0, errors.New("sysfs stats unavailable on non-linux")
}

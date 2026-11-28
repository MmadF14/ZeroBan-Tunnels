//go:build !linux

package panel

// ReadInterfaceStats is a stub for non-Linux OS environments (e.g. tests on Windows or macOS).
func ReadInterfaceStats(ifaceName string) (rx uint64, tx uint64, err error) {
	return 0, 0, nil
}

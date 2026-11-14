//go:build !linux

package agent

import (
	"net"
)

type defaultIfaceChecker struct{}

// NewInterfaceChecker returns an InterfaceChecker for non-Linux systems.
func NewInterfaceChecker() InterfaceChecker {
	return &defaultIfaceChecker{}
}

func (d *defaultIfaceChecker) InterfaceExists(name string) (bool, error) {
	_, err := net.InterfaceByName(name)
	if err == nil {
		return true, nil
	}
	return false, nil
}

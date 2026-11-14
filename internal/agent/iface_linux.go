//go:build linux

package agent

import (
	"errors"

	"github.com/vishvananda/netlink"
)

type netlinkIfaceChecker struct{}

// NewInterfaceChecker returns an InterfaceChecker using netlink on Linux.
func NewInterfaceChecker() InterfaceChecker {
	return &netlinkIfaceChecker{}
}

func (n *netlinkIfaceChecker) InterfaceExists(name string) (bool, error) {
	_, err := netlink.LinkByName(name)
	if err == nil {
		return true, nil
	}
	var linkNotFound netlink.LinkNotFoundError
	if errors.As(err, &linkNotFound) {
		return false, nil
	}
	return false, err
}

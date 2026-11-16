//go:build !linux

package tun

import (
	"errors"
	"fmt"
)

// ErrUnsupported is returned by Create on non-Linux systems.
var ErrUnsupported = errors.New("tun: only supported on Linux")

// Device is an open TUN device (Linux only).
type Device struct{}

// Create always fails outside Linux.
func Create(cfg Config) (*Device, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return nil, fmt.Errorf("tun %s: %w", cfg.IfaceName(), ErrUnsupported)
}

func (*Device) Name() string                { return "" }
func (*Device) MTU() int                    { return 0 }
func (*Device) Read(p []byte) (int, error)  { return 0, ErrUnsupported }
func (*Device) Write(p []byte) (int, error) { return 0, ErrUnsupported }
func (*Device) Close() error                { return ErrUnsupported }

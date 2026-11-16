//go:build linux

package tun

import (
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"

	"github.com/vishvananda/netlink"
	"golang.org/x/sys/unix"
)

const cloneDevice = "/dev/net/tun"

// Device is an open TUN device. Each Read returns one IP packet and each
// Write sends one. The device is not persistent: it disappears when the
// Device is closed or the process exits.
type Device struct {
	file *os.File
	name string
	mtu  int
}

// Create opens the TUN device for cfg, assigns its point-to-point address,
// sets the MTU and brings it up. The device lives in the network namespace of
// the calling OS thread. On any error nothing is left behind.
func Create(cfg Config) (*Device, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	name := cfg.IfaceName()
	file, err := open(name)
	if err != nil {
		return nil, err
	}
	if err := configure(name, cfg); err != nil {
		return nil, errors.Join(err, file.Close())
	}
	return &Device{file: file, name: name, mtu: cfg.MTU}, nil
}

// open creates the interface via TUNSETIFF and returns a non-blocking file
// registered with the Go runtime poller.
func open(name string) (*os.File, error) {
	fd, err := unix.Open(cloneDevice, unix.O_RDWR|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, fmt.Errorf("tun %s: open %s: %w", name, cloneDevice, err)
	}
	ifr, err := unix.NewIfreq(name)
	if err != nil {
		return nil, errors.Join(fmt.Errorf("tun %s: %w", name, err), unix.Close(fd))
	}
	ifr.SetUint16(unix.IFF_TUN | unix.IFF_NO_PI)
	if err := unix.IoctlIfreq(fd, unix.TUNSETIFF, ifr); err != nil {
		return nil, errors.Join(fmt.Errorf("tun %s: TUNSETIFF: %w", name, err), unix.Close(fd))
	}
	if got := ifr.Name(); got != name {
		return nil, errors.Join(fmt.Errorf("tun %s: kernel named it %q", name, got), unix.Close(fd))
	}
	if err := unix.SetNonblock(fd, true); err != nil {
		return nil, errors.Join(fmt.Errorf("tun %s: set nonblock: %w", name, err), unix.Close(fd))
	}
	return os.NewFile(uintptr(fd), name), nil
}

func configure(name string, cfg Config) error {
	link, err := netlink.LinkByName(name)
	if err != nil {
		return fmt.Errorf("tun %s: find link: %w", name, err)
	}
	addr := &netlink.Addr{IPNet: hostNet(cfg.Local), Peer: hostNet(cfg.Peer)}
	addrs, err := netlink.AddrList(link, netlink.FAMILY_V4)
	hasAddr := false
	if err == nil {
		for _, a := range addrs {
			if a.IP.Equal(cfg.Local.AsSlice()) {
				hasAddr = true
			} else {
				_ = netlink.AddrDel(link, &a)
			}
		}
	}
	if !hasAddr {
		if err := netlink.AddrAdd(link, addr); err != nil {
			return fmt.Errorf("tun %s: add address %v peer %v: %w", name, cfg.Local, cfg.Peer, err)
		}
	}
	if err := netlink.LinkSetMTU(link, cfg.MTU); err != nil {
		return fmt.Errorf("tun %s: set mtu %d: %w", name, cfg.MTU, err)
	}
	_ = netlink.LinkSetTxQLen(link, 10000)
	if err := netlink.LinkSetUp(link); err != nil {
		return fmt.Errorf("tun %s: set up: %w", name, err)
	}
	return nil
}

func hostNet(a netip.Addr) *net.IPNet {
	return &net.IPNet{IP: a.AsSlice(), Mask: net.CIDRMask(32, 32)}
}

// Name returns the interface name, e.g. "zb-t1".
func (d *Device) Name() string { return d.name }

// MTU returns the configured MTU.
func (d *Device) MTU() int { return d.mtu }

// Read reads one packet into p. p should be at least MTU bytes; a shorter
// buffer truncates the packet.
func (d *Device) Read(p []byte) (int, error) {
	n, err := d.file.Read(p)
	if err != nil {
		return n, fmt.Errorf("tun %s: read: %w", d.name, err)
	}
	return n, nil
}

// Write sends one packet.
func (d *Device) Write(p []byte) (int, error) {
	n, err := d.file.Write(p)
	if err != nil {
		return n, fmt.Errorf("tun %s: write: %w", d.name, err)
	}
	return n, nil
}

// Close removes the device. Blocked Read and Write calls return an error
// wrapping os.ErrClosed.
func (d *Device) Close() error {
	if err := d.file.Close(); err != nil {
		return fmt.Errorf("tun %s: close: %w", d.name, err)
	}
	return nil
}

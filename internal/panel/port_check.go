package panel

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"syscall"

	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// IsSystemPortInUse checks if a TCP or UDP port is already bound by another process on the system.
func IsSystemPortInUse(port int) (bool, string) {
	if port <= 0 || port > 65535 {
		return true, fmt.Sprintf("شماره پورت %d نامعتبر است (باید بین ۱ تا ۶۵۵۳۵ باشد)", port)
	}

	// 1. Check TCP bind
	addrTCP := fmt.Sprintf(":%d", port)
	ln, errTCP := net.Listen("tcp", addrTCP)
	if errTCP != nil {
		if isAddrInUseErr(errTCP) {
			return true, fmt.Sprintf("پورت %d (TCP) روی این سرور در حال حاضر توسط سرویس دیگری در حال استفاده است", port)
		}
	} else {
		_ = ln.Close()
	}

	// 2. Check UDP bind
	addrUDP := fmt.Sprintf(":%d", port)
	pc, errUDP := net.ListenPacket("udp", addrUDP)
	if errUDP != nil {
		if isAddrInUseErr(errUDP) {
			return true, fmt.Sprintf("پورت %d (UDP) روی این سرور در حال حاضر توسط سرویس دیگری در حال استفاده است", port)
		}
	} else {
		_ = pc.Close()
	}

	return false, ""
}

func isAddrInUseErr(err error) bool {
	if err == nil {
		return false
	}
	s := strings.ToLower(err.Error())
	if strings.Contains(s, "address already in use") || strings.Contains(s, "only one usage of each socket address") {
		return true
	}
	var opErr *net.OpError
	if ok := netErrAsOpError(err, &opErr); ok && opErr.Err != nil {
		if sysErr, ok := opErr.Err.(*syscall.Errno); ok {
			// WSAEADDRINUSE (10048) on Windows, EADDRINUSE (98) on Linux
			return *sysErr == syscall.EADDRINUSE || sysErr.Error() == "address already in use"
		}
	}
	return false
}

func netErrAsOpError(err error, target **net.OpError) bool {
	if op, ok := err.(*net.OpError); ok {
		*target = op
		return true
	}
	return false
}

// CheckPortConflict checks whether a given port conflicts with existing tunnels, forwards, or host sockets.
func CheckPortConflict(ctx context.Context, st *store.Store, port int, excludeTunnelID int64, checkSystem bool) error {
	if port <= 0 || port > 65535 {
		return fmt.Errorf("شماره پورت %d نامعتبر است", port)
	}

	// 1. Check against existing tunnels in database
	if st != nil {
		tunnels, err := st.ListTunnels(ctx)
		if err == nil {
			for _, t := range tunnels {
				if excludeTunnelID > 0 && t.ID == excludeTunnelID {
					continue
				}
				if !t.Enabled {
					continue
				}
				if t.Port == port {
					return fmt.Errorf("پورت %d در حال حاضر توسط تانل %q در حال استفاده است", port, t.Name)
				}
				if t.BackupPort > 0 && t.BackupPort == port {
					return fmt.Errorf("پورت %d به عنوان پورت جایگزین تانل %q تنظیم شده است", port, t.Name)
				}
			}
		}

		// 2. Check against existing forwards in database
		forwards, err := st.ListForwards(ctx)
		if err == nil {
			for _, f := range forwards {
				if excludeTunnelID > 0 && f.TunnelID == excludeTunnelID {
					continue
				}
				if !f.Enabled {
					continue
				}
				if f.PublicPort == port {
					return fmt.Errorf("پورت %d در حال حاضر توسط یک فوروارد پورت دیگر رزرو شده است", port)
				}
			}
		}
	}

	// 3. Check against live system sockets
	if checkSystem {
		if inUse, reason := IsSystemPortInUse(port); inUse {
			return errors.New(reason)
		}
	}

	return nil
}

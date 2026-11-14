//go:build linux

package agent

import (
	"context"
	"errors"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

const systemctlTimeout = 10 * time.Second

type systemdUnitManager struct{}

// NewSystemdUnitManager returns a UnitManager that commands systemd via systemctl.
func NewSystemdUnitManager() UnitManager {
	return &systemdUnitManager{}
}

func (s *systemdUnitManager) IsActive(ctx context.Context, unit string) (bool, error) {
	_, err := sysutil.Run(ctx, systemctlTimeout, "systemctl", "is-active", "--quiet", unit)
	if err == nil {
		return true, nil
	}
	var exitErr *sysutil.ExitError
	if errors.As(err, &exitErr) {
		// Non-zero exit code: 3 (inactive), 4 (failed), etc.
		return false, nil
	}
	return false, err
}

func (s *systemdUnitManager) Start(ctx context.Context, unit string) error {
	_, err := sysutil.Run(ctx, systemctlTimeout, "systemctl", "start", unit)
	return err
}

func (s *systemdUnitManager) Stop(ctx context.Context, unit string) error {
	_, err := sysutil.Run(ctx, systemctlTimeout, "systemctl", "stop", unit)
	return err
}

func (s *systemdUnitManager) Restart(ctx context.Context, unit string) error {
	_, err := sysutil.Run(ctx, systemctlTimeout, "systemctl", "restart", unit)
	return err
}

//go:build !linux

package agent

import "context"

type stubUnitManager struct{}

// NewSystemdUnitManager returns a stub UnitManager on non-Linux platforms.
func NewSystemdUnitManager() UnitManager {
	return &stubUnitManager{}
}

func (s *stubUnitManager) IsActive(ctx context.Context, unit string) (bool, error) {
	return false, nil
}

func (s *stubUnitManager) Start(ctx context.Context, unit string) error {
	return nil
}

func (s *stubUnitManager) Stop(ctx context.Context, unit string) error {
	return nil
}

func (s *stubUnitManager) Restart(ctx context.Context, unit string) error {
	return nil
}

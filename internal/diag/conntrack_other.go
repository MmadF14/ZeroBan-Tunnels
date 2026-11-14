//go:build !linux

package diag

import "context"

type SystemConntrackCollector struct{}

// NewConntrackCollector returns a stub ConntrackCollector on non-Linux platforms.
func NewConntrackCollector() ConntrackCollector {
	return &SystemConntrackCollector{}
}

func (c *SystemConntrackCollector) Collect(ctx context.Context, destPorts []int) (ConntrackStats, error) {
	return ConntrackStats{
		PerForward: make(map[int]int64),
	}, nil
}

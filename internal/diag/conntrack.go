package diag

import "context"

// ConntrackStats reports conntrack table saturation and per-forward connection counts.
type ConntrackStats struct {
	Count        int64         `json:"count"`
	Max          int64         `json:"max"`
	UsagePercent float64       `json:"usage_percent"`
	PerForward   map[int]int64 `json:"per_forward,omitempty"`
}

// ConntrackCollector collects conntrack statistics.
type ConntrackCollector interface {
	Collect(ctx context.Context, destPorts []int) (ConntrackStats, error)
}

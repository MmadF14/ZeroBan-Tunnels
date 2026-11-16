//go:build linux

package diag

import (
	"context"
	"os"
	"strconv"
	"strings"
)

type SystemConntrackCollector struct{}

// NewConntrackCollector returns a ConntrackCollector for Linux.
func NewConntrackCollector() ConntrackCollector {
	return &SystemConntrackCollector{}
}

func (c *SystemConntrackCollector) Collect(ctx context.Context, destPorts []int) (ConntrackStats, error) {
	stats := ConntrackStats{
		PerForward: make(map[int]int64),
	}

	countVal := readIntFromFile("/proc/sys/net/netfilter/nf_conntrack_count")
	if countVal == 0 {
		countVal = readIntFromFile("/proc/sys/net/ipv4/netfilter/ip_conntrack_count")
	}
	stats.Count = countVal

	maxVal := readIntFromFile("/proc/sys/net/netfilter/nf_conntrack_max")
	if maxVal == 0 {
		maxVal = readIntFromFile("/proc/sys/net/ipv4/netfilter/ip_conntrack_max")
	}
	stats.Max = maxVal

	if stats.Max > 0 {
		stats.UsagePercent = (float64(stats.Count) / float64(stats.Max)) * 100.0
	}

	return stats, nil
}

func readIntFromFile(path string) int64 {
	b, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	val, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	if err != nil {
		return 0
	}
	return val
}

package diag

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

type TracerouteHop struct {
	TTL     int           `json:"ttl"`
	Host    string        `json:"host"`
	Latency time.Duration `json:"latency"`
	Reached bool          `json:"reached"`
}

var pingTTLFunc = pingTTLDefault

func pingTTLDefault(ctx context.Context, target string, ttl int, timeout time.Duration) ([]byte, error) {
	return sysutil.Run(ctx, timeout, "ping", "-c", "1", "-t", fmt.Sprintf("%d", ttl), "-W", "1", target)
}

// Traceroute traces the route to target with increasing TTL up to maxHops.
func Traceroute(ctx context.Context, target string, maxHops int, timeout time.Duration) ([]TracerouteHop, error) {
	if maxHops <= 0 {
		maxHops = 30
	}
	if timeout <= 0 {
		timeout = 2 * time.Second
	}

	var hops []TracerouteHop
	for ttl := 1; ttl <= maxHops; ttl++ {
		if ctx.Err() != nil {
			return hops, ctx.Err()
		}

		t0 := time.Now()
		out, err := pingTTLFunc(ctx, target, ttl, timeout)
		lat := time.Since(t0)

		hop := parsePingTTLOutput(string(out), ttl, lat, err == nil)
		hops = append(hops, hop)

		if hop.Reached {
			break
		}
	}

	return hops, nil
}

func parsePingTTLOutput(output string, ttl int, latency time.Duration, success bool) TracerouteHop {
	if success {
		return TracerouteHop{
			TTL:     ttl,
			Host:    extractHostFromPing(output),
			Latency: latency,
			Reached: true,
		}
	}

	lines := strings.Split(output, "\n")
	for _, l := range lines {
		lower := strings.ToLower(l)
		if strings.Contains(lower, "time to live exceeded") || strings.Contains(lower, "ttl exceeded") {
			fields := strings.Fields(l)
			for i, f := range fields {
				if strings.EqualFold(f, "from") && i+1 < len(fields) {
					host := strings.Trim(fields[i+1], ":()")
					return TracerouteHop{TTL: ttl, Host: host, Latency: latency, Reached: false}
				}
			}
		}
	}

	return TracerouteHop{TTL: ttl, Host: "*", Latency: latency, Reached: false}
}

func extractHostFromPing(output string) string {
	lines := strings.Split(output, "\n")
	for _, l := range lines {
		fields := strings.Fields(l)
		for i, f := range fields {
			if strings.EqualFold(f, "from") && i+1 < len(fields) {
				return strings.Trim(fields[i+1], "():")
			}
		}
	}
	return ""
}

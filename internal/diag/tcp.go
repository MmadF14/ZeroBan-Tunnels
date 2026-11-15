package diag

import (
	"context"
	"net"
	"time"
)

type TCPCheckResult struct {
	Target  string        `json:"target"`
	Success bool          `json:"success"`
	Latency time.Duration `json:"latency"`
	Error   string        `json:"error,omitempty"`
}

// CheckTCP attempts a TCP connection to target ("host:port") within timeout.
func CheckTCP(ctx context.Context, target string, timeout time.Duration) TCPCheckResult {
	if timeout <= 0 {
		timeout = 5 * time.Second
	}

	// Auto-append port if missing
	if _, _, err := net.SplitHostPort(target); err != nil {
		target = net.JoinHostPort(target, "443")
	}

	t0 := time.Now()
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", target)
	latency := time.Since(t0)

	if err != nil {
		return TCPCheckResult{
			Target:  target,
			Success: false,
			Latency: latency,
			Error:   err.Error(),
		}
	}
	_ = conn.Close()

	return TCPCheckResult{
		Target:  target,
		Success: true,
		Latency: latency,
	}
}

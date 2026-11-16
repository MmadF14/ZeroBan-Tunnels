package diag

import (
	"context"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
)

type ClockSkewResult struct {
	Skew      time.Duration `json:"skew"`
	LocalTime time.Time     `json:"local_time"`
	PeerTime  time.Time     `json:"peer_time"`
}

// MeasureClockSkew queries the peer's control channel to calculate the clock skew.
func MeasureClockSkew(ctx context.Context, client *agent.ControlClient) (ClockSkewResult, error) {
	localTime := time.Now()
	skew, err := client.ClockSkew(ctx)
	if err != nil {
		return ClockSkewResult{}, err
	}
	peerTime := localTime.Add(skew)

	return ClockSkewResult{
		Skew:      skew,
		LocalTime: localTime,
		PeerTime:  peerTime,
	}, nil
}

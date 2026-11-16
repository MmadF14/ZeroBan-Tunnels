package diag

import (
	"context"
	"fmt"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/sysutil"
)

type PMTUResult struct {
	Target string `json:"target"`
	MTU    int    `json:"mtu"`
}

var probeMTUFunc = probeMTUDefault

func probeMTUDefault(ctx context.Context, target string, payload int, timeout time.Duration) bool {
	_, err := sysutil.Run(ctx, timeout, "ping", "-c", "1", "-M", "do", "-s", fmt.Sprintf("%d", payload), "-W", "1", target)
	return err == nil
}

// SearchPMTU performs binary search to find the Path MTU to target between minMTU and maxMTU.
func SearchPMTU(ctx context.Context, target string, minMTU, maxMTU int, timeout time.Duration) (PMTUResult, error) {
	if minMTU <= 0 {
		minMTU = 576
	}
	if maxMTU <= 0 {
		maxMTU = 1500
	}
	if minMTU > maxMTU {
		return PMTUResult{}, fmt.Errorf("minMTU %d greater than maxMTU %d", minMTU, maxMTU)
	}
	if timeout <= 0 {
		timeout = 2 * time.Second
	}

	best := minMTU
	low := minMTU
	high := maxMTU

	for low <= high {
		if ctx.Err() != nil {
			return PMTUResult{}, ctx.Err()
		}

		mid := (low + high) / 2
		payload := mid - 28
		if payload < 0 {
			payload = 0
		}

		ok := probeMTUFunc(ctx, target, payload, timeout)
		if ok {
			best = mid
			low = mid + 1
		} else {
			high = mid - 1
		}
	}

	return PMTUResult{Target: target, MTU: best}, nil
}

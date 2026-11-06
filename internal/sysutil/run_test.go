package sysutil

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// The test binary re-executes itself as the child command, so the tests need
// no external programs and run on any OS.
const helperEnv = "ZB_SYSUTIL_HELPER"

func TestMain(m *testing.M) {
	if mode := os.Getenv(helperEnv); mode != "" {
		os.Exit(helper(mode))
	}
	os.Exit(m.Run())
}

func helper(mode string) int {
	switch mode {
	case "ok":
		fmt.Print("hello")
		return 0
	case "fail":
		fmt.Fprint(os.Stderr, "  boom  \n")
		return 3
	case "sleep":
		time.Sleep(time.Minute)
		return 0
	}
	return 99
}

func TestRun(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()

	tests := []struct {
		name      string
		ctx       context.Context
		mode      string
		bin       string
		timeout   time.Duration
		wantOut   string
		wantErrIs error
		wantExit  *ExitError
		wantErr   string
	}{
		{name: "success", mode: "ok", timeout: 10 * time.Second, wantOut: "hello"},
		{name: "non-zero exit", mode: "fail", timeout: 10 * time.Second,
			wantExit: &ExitError{Code: 3, Stderr: "boom"}},
		{name: "timeout", mode: "sleep", timeout: 300 * time.Millisecond, wantErrIs: ErrTimeout},
		{name: "parent cancelled", ctx: cancelled, mode: "sleep", timeout: 10 * time.Second,
			wantErrIs: context.Canceled},
		{name: "not found", bin: "zb-no-such-binary", timeout: time.Second, wantErrIs: exec.ErrNotFound},
		{name: "zero timeout", mode: "ok", timeout: 0, wantErr: "timeout must be positive"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(helperEnv, tt.mode)
			ctx := tt.ctx
			if ctx == nil {
				ctx = context.Background()
			}
			bin := tt.bin
			if bin == "" {
				bin = self
			}
			start := time.Now()
			out, err := Run(ctx, tt.timeout, bin, "-test.run=^$")
			if elapsed := time.Since(start); elapsed > 15*time.Second {
				t.Fatalf("Run took %v", elapsed)
			}
			switch {
			case tt.wantExit != nil:
				var ee *ExitError
				if !errors.As(err, &ee) || ee.Code != tt.wantExit.Code || ee.Stderr != tt.wantExit.Stderr {
					t.Fatalf("got %v, want exit %d stderr %q", err, tt.wantExit.Code, tt.wantExit.Stderr)
				}
				if !strings.Contains(err.Error(), bin) {
					t.Errorf("error %q does not name the command", err)
				}
			case tt.wantErrIs != nil:
				if !errors.Is(err, tt.wantErrIs) {
					t.Fatalf("got %v, want %v", err, tt.wantErrIs)
				}
			case tt.wantErr != "":
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("got %v, want %q", err, tt.wantErr)
				}
			default:
				if err != nil || string(out) != tt.wantOut {
					t.Fatalf("got %q, %v; want %q", out, err, tt.wantOut)
				}
			}
		})
	}
}

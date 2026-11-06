package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestRun(t *testing.T) {
	tests := []struct {
		name       string
		args       []string
		wantCode   int
		wantStdout string
		wantStderr string
	}{
		{"no args", nil, exitUsage, "", "usage: zeroban"},
		{"version", []string{"version"}, exitOK, "zeroban dev\n", ""},
		{"version extra arg", []string{"version", "x"}, exitUsage, "", "takes no arguments"},
		{"help", []string{"help"}, exitOK, "usage: zeroban", ""},
		{"unknown", []string{"bogus"}, exitUsage, "", `unknown command "bogus"`},
		{"serve stub", []string{"serve"}, exitError, "", "not implemented"},
		{"serve extra arg", []string{"serve", "x"}, exitUsage, "", "takes no arguments"},
		{"engine stub", []string{"engine", "t1"}, exitError, "", `tunnel "t1": not implemented`},
		{"engine no name", []string{"engine"}, exitUsage, "", "exactly one tunnel name"},
		{"engine empty name", []string{"engine", ""}, exitUsage, "", "exactly one tunnel name"},
		{"engine two names", []string{"engine", "a", "b"}, exitUsage, "", "exactly one tunnel name"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var stdout, stderr bytes.Buffer
			code := run(tt.args, &stdout, &stderr)
			if code != tt.wantCode {
				t.Errorf("exit code = %d, want %d", code, tt.wantCode)
			}
			if !strings.Contains(stdout.String(), tt.wantStdout) {
				t.Errorf("stdout = %q, want it to contain %q", stdout.String(), tt.wantStdout)
			}
			if tt.wantStdout == "" && stdout.Len() != 0 {
				t.Errorf("stdout = %q, want empty", stdout.String())
			}
			if !strings.Contains(stderr.String(), tt.wantStderr) {
				t.Errorf("stderr = %q, want it to contain %q", stderr.String(), tt.wantStderr)
			}
			if tt.wantStderr == "" && stderr.Len() != 0 {
				t.Errorf("stderr = %q, want empty", stderr.String())
			}
		})
	}
}

package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/pairing"
)

func TestRun(t *testing.T) {
	origServe := runServeFunc
	runServeFunc = func() error { return nil }
	defer func() { runServeFunc = origServe }()

	origEngine := runEngineFunc
	runEngineFunc = func(name string) error { return fmt.Errorf("tunnel %q: not implemented", name) }
	defer func() { runEngineFunc = origEngine }()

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
		{"serve success", []string{"serve"}, exitOK, "", ""},
		{"serve extra arg", []string{"serve", "x"}, exitUsage, "", "takes no arguments"},
		{"engine stub", []string{"engine", "t1"}, exitError, "", `tunnel "t1": not implemented`},
		{"engine no name", []string{"engine"}, exitUsage, "", "exactly one tunnel name"},
		{"engine empty name", []string{"engine", ""}, exitUsage, "", "exactly one tunnel name"},
		{"engine two names", []string{"engine", "a", "b"}, exitUsage, "", "exactly one tunnel name"},
		{"pair no link", []string{"pair"}, exitUsage, "", "exactly one zb:// link"},
		{"pair empty link", []string{"pair", ""}, exitUsage, "", "exactly one zb:// link"},
		{"pair two links", []string{"pair", "l1", "l2"}, exitUsage, "", "exactly one zb:// link"},
		{"pair invalid link", []string{"pair", "zb://bad"}, exitError, "", "invalid pairing link"},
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

func TestRunPairSuccess(t *testing.T) {
	dbPath := t.TempDir() + "/test.db"
	t.Setenv("ZEROBAN_DB", dbPath)

	secret := bytes.Repeat([]byte{0x99}, 32)
	link := pairing.Link{
		Version:  1,
		Name:     "t1",
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   secret,
		Subnet:   "10.88.1.0/30",
	}

	linkStr, err := link.Encode()
	if err != nil {
		t.Fatalf("encode failed: %v", err)
	}

	var stdout, stderr bytes.Buffer
	code := run([]string{"pair", linkStr}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("exit code = %d, want %d, stderr: %s", code, exitOK, stderr.String())
	}

	if !strings.Contains(stdout.String(), `Successfully paired tunnel "t1"`) {
		t.Errorf("stdout = %q, want it to contain success message", stdout.String())
	}
}

func TestRunBackupAndRestoreCLI(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ZEROBAN_DIR", dir)
	t.Setenv("ZEROBAN_DB", filepath.Join(dir, "zeroban.db"))

	// Create dummy DB and cert
	_ = os.WriteFile(filepath.Join(dir, "zeroban.db"), []byte("db-data"), 0600)
	_ = os.WriteFile(filepath.Join(dir, "panel.crt"), []byte("cert-data"), 0600)

	backupFile := filepath.Join(dir, "backup.tar.gz")
	var stdout, stderr bytes.Buffer
	code := run([]string{"backup", backupFile}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("backup failed: %d, stderr: %s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), "Backup successfully created") {
		t.Errorf("expected success message, got: %s", stdout.String())
	}

	// Delete DB and restore
	_ = os.Remove(filepath.Join(dir, "zeroban.db"))

	stdout.Reset()
	stderr.Reset()
	code = run([]string{"restore", backupFile}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("restore failed: %d, stderr: %s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), "Restore successfully completed") {
		t.Errorf("expected restore success, got: %s", stdout.String())
	}

	// Verify restored file
	content, err := os.ReadFile(filepath.Join(dir, "zeroban.db"))
	if err != nil || string(content) != "db-data" {
		t.Errorf("restored db mismatch: %v, got %s", err, string(content))
	}
}


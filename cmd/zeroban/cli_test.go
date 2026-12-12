package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

func TestCLIStatusAndDiag(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	t.Setenv("ZEROBAN_DB", dbPath)

	st, err := store.Open(context.Background(), dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	err = st.CreateTunnel(context.Background(), &config.Tunnel{
		Name:     "tun1",
		Role:     config.RoleIran,
		Method:   config.MethodUDPAEAD,
		IranAddr: "198.51.100.1",
		Port:     4433,
		Secret:   bytes.Repeat([]byte{0x42}, config.SecretSize),
		Subnet:   "10.88.1.0/30",
		MTU:      1380,
		Enabled:  true,
	})
	st.Close()
	if err != nil {
		t.Fatalf("create tunnel: %v", err)
	}

	var out, errBuf bytes.Buffer
	if code := run([]string{"status"}, &out, &errBuf); code != exitOK {
		t.Fatalf("status exit=%d stderr=%s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), "tun1") || !strings.Contains(out.String(), "udp-aead") {
		t.Fatalf("unexpected status output:\n%s", out.String())
	}

	out.Reset()
	errBuf.Reset()
	if code := run([]string{"diag"}, &out, &errBuf); code != exitOK {
		t.Fatalf("diag exit=%d stderr=%s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), "Database: OK") || !strings.Contains(out.String(), "tun1") {
		t.Fatalf("unexpected diag output:\n%s", out.String())
	}
}

func TestCLIUpdateAndRollback(t *testing.T) {
	if runtime.GOARCH != "amd64" && runtime.GOARCH != "arm64" {
		t.Skip("unsupported arch")
	}

	newBin := []byte("#!/bin/sh\necho zeroban v1.2.0\n")
	sum := sha256.Sum256(newBin)
	sumHex := hex.EncodeToString(sum[:])
	assetName := fmt.Sprintf("zeroban-linux-%s", runtime.GOARCH)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/test/repo/releases/latest":
			_, _ = w.Write([]byte(`{"tag_name":"v1.2.0"}`))
		case "/download/v1.2.0/SHA256SUMS":
			_, _ = fmt.Fprintf(w, "%s  %s\n", sumHex, assetName)
		case "/download/v1.2.0/" + assetName:
			_, _ = w.Write(newBin)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	target := filepath.Join(dir, "zeroban")
	origBin := []byte("old-binary-v1.1.0")
	if err := os.WriteFile(target, origBin, 0755); err != nil {
		t.Fatal(err)
	}

	// Dry run does not modify binary
	var out bytes.Buffer
	err := executeUpdate(context.Background(), updateOptions{
		Version:    "latest",
		Repo:       "test/repo",
		DryRun:     true,
		TargetPath: target,
		HTTPClient: srv.Client(),
		APIBaseURL: srv.URL,
	}, &out)
	if err != nil {
		t.Fatalf("dry-run update failed: %v", err)
	}
	if !strings.Contains(out.String(), "v1.2.0") {
		t.Fatalf("expected v1.2.0 in dry-run output: %s", out.String())
	}

	// Real update replaces binary and creates .bak
	out.Reset()
	err = executeUpdate(context.Background(), updateOptions{
		Version:    "latest",
		Repo:       "test/repo",
		TargetPath: target,
		HTTPClient: srv.Client(),
		APIBaseURL: srv.URL,
	}, &out)
	if err != nil {
		t.Fatalf("update failed: %v", err)
	}
	got, _ := os.ReadFile(target)
	if !bytes.Equal(got, newBin) {
		t.Fatalf("binary not updated")
	}
	bak, _ := os.ReadFile(target + ".bak")
	if !bytes.Equal(bak, origBin) {
		t.Fatalf("backup binary mismatch")
	}

	// Rollback restores original binary
	out.Reset()
	err = executeUpdate(context.Background(), updateOptions{
		Rollback:   true,
		TargetPath: target,
	}, &out)
	if err != nil {
		t.Fatalf("rollback failed: %v", err)
	}
	got, _ = os.ReadFile(target)
	if !bytes.Equal(got, origBin) {
		t.Fatalf("rollback did not restore original binary")
	}
}

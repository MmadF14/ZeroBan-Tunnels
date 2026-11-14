package backup

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestBackupAndRestoreRoundTrip(t *testing.T) {
	srcDir := t.TempDir()
	dstDir := t.TempDir()

	dbContent := []byte("SQLITE FORMAT 3 - test database content")
	crtContent := []byte("-----BEGIN CERTIFICATE-----\nTEST_CERT\n-----END CERTIFICATE-----")
	keyContent := []byte("-----BEGIN PRIVATE KEY-----\nTEST_KEY\n-----END PRIVATE KEY-----")

	dbPath := filepath.Join(srcDir, "zeroban.db")
	crtPath := filepath.Join(srcDir, "panel.crt")
	keyPath := filepath.Join(srcDir, "panel.key")

	if err := os.WriteFile(dbPath, dbContent, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(crtPath, crtContent, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keyPath, keyContent, 0600); err != nil {
		t.Fatal(err)
	}

	cfg := Config{
		BaseDir:  srcDir,
		DBPath:   dbPath,
		CertPath: crtPath,
		KeyPath:  keyPath,
	}

	var buf bytes.Buffer
	ctx := context.Background()

	manifest, err := Create(ctx, &buf, cfg)
	if err != nil {
		t.Fatalf("Create backup failed: %v", err)
	}

	if len(manifest.Files) != 3 {
		t.Fatalf("expected 3 files in manifest, got %d", len(manifest.Files))
	}

	// Restore into dstDir
	restoredMan, err := Restore(ctx, &buf, dstDir)
	if err != nil {
		t.Fatalf("Restore failed: %v", err)
	}

	if restoredMan.Version != manifest.Version {
		t.Errorf("manifest version mismatch: %d != %d", restoredMan.Version, manifest.Version)
	}

	// Check extracted files
	resDB, err := os.ReadFile(filepath.Join(dstDir, "zeroban.db"))
	if err != nil || !bytes.Equal(resDB, dbContent) {
		t.Errorf("db content mismatch or read error: %v", err)
	}

	resCrt, err := os.ReadFile(filepath.Join(dstDir, "panel.crt"))
	if err != nil || !bytes.Equal(resCrt, crtContent) {
		t.Errorf("crt content mismatch or read error: %v", err)
	}

	resKey, err := os.ReadFile(filepath.Join(dstDir, "panel.key"))
	if err != nil || !bytes.Equal(resKey, keyContent) {
		t.Errorf("key content mismatch or read error: %v", err)
	}
}

func TestRestore_ChecksumMismatch(t *testing.T) {
	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gw)

	manJSON := []byte(`{"version":1,"files":{"zeroban.db":"0000000000000000000000000000000000000000000000000000000000000000"}}`)
	_ = tw.WriteHeader(&tar.Header{
		Name: ManifestFileName,
		Mode: 0600,
		Size: int64(len(manJSON)),
	})
	_, _ = tw.Write(manJSON)

	dbContent := []byte("tampered content")
	_ = tw.WriteHeader(&tar.Header{
		Name: "zeroban.db",
		Mode: 0600,
		Size: int64(len(dbContent)),
	})
	_, _ = tw.Write(dbContent)

	_ = tw.Close()
	_ = gw.Close()

	dstDir := t.TempDir()
	_, err := Restore(context.Background(), &buf, dstDir)
	if err == nil {
		t.Fatal("expected error due to checksum mismatch, got nil")
	}
}

func TestRestore_PathTraversalRejected(t *testing.T) {
	var buf bytes.Buffer
	gw := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gw)

	manJSON := []byte(`{"version":1,"files":{}}`)
	_ = tw.WriteHeader(&tar.Header{
		Name: ManifestFileName,
		Mode: 0600,
		Size: int64(len(manJSON)),
	})
	_, _ = tw.Write(manJSON)

	badContent := []byte("malicious")
	_ = tw.WriteHeader(&tar.Header{
		Name: "../evil.txt",
		Mode: 0600,
		Size: int64(len(badContent)),
	})
	_, _ = tw.Write(badContent)

	_ = tw.Close()
	_ = gw.Close()

	dstDir := t.TempDir()
	_, err := Restore(context.Background(), &buf, dstDir)
	if err == nil {
		t.Fatal("expected path traversal error, got nil")
	}
}

func TestBackup_EmptyError(t *testing.T) {
	var buf bytes.Buffer
	_, err := Create(context.Background(), &buf, Config{})
	if err == nil {
		t.Fatal("expected error when no files found, got nil")
	}
}

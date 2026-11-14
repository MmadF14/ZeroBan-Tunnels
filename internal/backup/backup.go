package backup

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	ManifestVersion  = 1
	ManifestFileName = "manifest.json"
)

// Manifest records metadata and checksums of backed-up components.
type Manifest struct {
	Version   int               `json:"version"`
	CreatedAt time.Time         `json:"created_at"`
	Files     map[string]string `json:"files"` // relative filename -> sha256 hex
}

// Config defines paths of files to back up.
type Config struct {
	BaseDir  string // directory where certs are kept (e.g. /etc/zeroban)
	DBPath   string // full path to zeroban.db
	CertPath string // full path to panel.crt (optional, defaults to BaseDir/panel.crt)
	KeyPath  string // full path to panel.key (optional, defaults to BaseDir/panel.key)
}

// DefaultConfig returns the default configuration.
func DefaultConfig() Config {
	base := os.Getenv("ZEROBAN_DIR")
	if base == "" {
		base = "/etc/zeroban"
	}
	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = filepath.Join(base, "zeroban.db")
	}
	return Config{
		BaseDir:  base,
		DBPath:   dbPath,
		CertPath: filepath.Join(base, "panel.crt"),
		KeyPath:  filepath.Join(base, "panel.key"),
	}
}

// Create packs the database, certificates, and manifest into a .tar.gz archive written to w.
func Create(ctx context.Context, w io.Writer, cfg Config) (*Manifest, error) {
	gw := gzip.NewWriter(w)
	defer gw.Close()

	tw := tar.NewWriter(gw)
	defer tw.Close()

	filesToPack := make(map[string]string) // archive name -> local file path

	// 1. Check SQLite database
	if cfg.DBPath != "" {
		if _, err := os.Stat(cfg.DBPath); err == nil {
			filesToPack["zeroban.db"] = cfg.DBPath
		}
	}

	// 2. Check TLS certificates and keys
	certPath := cfg.CertPath
	if certPath == "" && cfg.BaseDir != "" {
		certPath = filepath.Join(cfg.BaseDir, "panel.crt")
	}
	if _, err := os.Stat(certPath); err == nil {
		filesToPack["panel.crt"] = certPath
	}

	keyPath := cfg.KeyPath
	if keyPath == "" && cfg.BaseDir != "" {
		keyPath = filepath.Join(cfg.BaseDir, "panel.key")
	}
	if _, err := os.Stat(keyPath); err == nil {
		filesToPack["panel.key"] = keyPath
	}

	if len(filesToPack) == 0 {
		return nil, errors.New("backup: no existing files found to back up")
	}

	// Read and hash files
	manifest := &Manifest{
		Version:   ManifestVersion,
		CreatedAt: time.Now().UTC(),
		Files:     make(map[string]string),
	}

	fileData := make(map[string][]byte)
	for arcName, localPath := range filesToPack {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}

		data, err := os.ReadFile(localPath)
		if err != nil {
			return nil, fmt.Errorf("backup read %s: %w", localPath, err)
		}

		hash := sha256.Sum256(data)
		manifest.Files[arcName] = hex.EncodeToString(hash[:])
		fileData[arcName] = data
	}

	// Write manifest.json
	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal manifest: %w", err)
	}

	manHdr := &tar.Header{
		Name:     ManifestFileName,
		Mode:     0600,
		Size:     int64(len(manifestBytes)),
		ModTime:  manifest.CreatedAt,
		Typeflag: tar.TypeReg,
	}
	if err := tw.WriteHeader(manHdr); err != nil {
		return nil, fmt.Errorf("tar write manifest header: %w", err)
	}
	if _, err := tw.Write(manifestBytes); err != nil {
		return nil, fmt.Errorf("tar write manifest body: %w", err)
	}

	// Write files into tar
	for arcName, data := range fileData {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}

		hdr := &tar.Header{
			Name:     arcName,
			Mode:     0600,
			Size:     int64(len(data)),
			ModTime:  manifest.CreatedAt,
			Typeflag: tar.TypeReg,
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return nil, fmt.Errorf("tar write header for %s: %w", arcName, err)
		}
		if _, err := tw.Write(data); err != nil {
			return nil, fmt.Errorf("tar write data for %s: %w", arcName, err)
		}
	}

	return manifest, nil
}

// Restore unpacks an archive from r into targetDir, verifying file checksums.
func Restore(ctx context.Context, r io.Reader, targetDir string) (*Manifest, error) {
	if err := os.MkdirAll(targetDir, 0755); err != nil {
		return nil, fmt.Errorf("restore mkdir %s: %w", targetDir, err)
	}

	gr, err := gzip.NewReader(r)
	if err != nil {
		return nil, fmt.Errorf("gzip reader: %w", err)
	}
	defer gr.Close()

	tr := tar.NewReader(gr)

	var manifest *Manifest
	extractedFiles := make(map[string][]byte)

	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}

		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("tar read: %w", err)
		}

		// Security: prevent Zip Slip / path traversal
		cleanName := filepath.Clean(hdr.Name)
		if strings.HasPrefix(cleanName, "..") || filepath.IsAbs(cleanName) {
			return nil, fmt.Errorf("security: illegal path in archive: %q", hdr.Name)
		}

		content, err := io.ReadAll(tr)
		if err != nil {
			return nil, fmt.Errorf("tar read content %s: %w", hdr.Name, err)
		}

		if cleanName == ManifestFileName {
			var man Manifest
			if err := json.Unmarshal(content, &man); err != nil {
				return nil, fmt.Errorf("unmarshal manifest: %w", err)
			}
			manifest = &man
		} else {
			extractedFiles[cleanName] = content
		}
	}

	if manifest == nil {
		return nil, errors.New("restore: missing manifest.json in archive")
	}

	// Verify checksums of all expected files
	for expectedFile, expectedHash := range manifest.Files {
		data, exists := extractedFiles[expectedFile]
		if !exists {
			return nil, fmt.Errorf("restore: missing expected file %s from archive", expectedFile)
		}

		hash := sha256.Sum256(data)
		actualHash := hex.EncodeToString(hash[:])
		if actualHash != expectedHash {
			return nil, fmt.Errorf("restore: checksum mismatch on %s: expected %s, got %s",
				expectedFile, expectedHash, actualHash)
		}
	}

	// Write verified files to target directory atomically
	for name, data := range extractedFiles {
		destPath := filepath.Join(targetDir, name)
		tmpPath := destPath + ".tmp"

		if err := os.WriteFile(tmpPath, data, 0600); err != nil {
			return nil, fmt.Errorf("write %s: %w", tmpPath, err)
		}

		if err := os.Rename(tmpPath, destPath); err != nil {
			// On Windows, Rename fails if destPath already exists; remove and retry
			_ = os.Remove(destPath)
			if err := os.Rename(tmpPath, destPath); err != nil {
				return nil, fmt.Errorf("rename %s to %s: %w", tmpPath, destPath, err)
			}
		}
	}

	return manifest, nil
}

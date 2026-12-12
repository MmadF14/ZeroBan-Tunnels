package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/diag"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

const defaultUpdateRepo = "MmadF14/ZeroBan-Tunnels"

func openCLIStore(ctx context.Context) (*store.Store, error) {
	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = "/etc/zeroban/zeroban.db"
	}
	return store.Open(ctx, dbPath)
}

// runStatus prints a summary table of configured tunnels, forwards, and service state.
func runStatus(stdout io.Writer) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	st, err := openCLIStore(ctx)
	if err != nil {
		return fmt.Errorf("open store: %w", err)
	}
	defer st.Close()

	tunnels, err := st.ListTunnels(ctx)
	if err != nil {
		return fmt.Errorf("list tunnels: %w", err)
	}
	forwards, _ := st.ListForwards(ctx)

	fmt.Fprintf(stdout, "ZeroBan %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
	if runtime.GOOS == "linux" {
		fmt.Fprintf(stdout, "Panel service: %s\n", systemdState("zeroban.service"))
	}
	fmt.Fprintf(stdout, "Tunnels: %d | Forwards: %d\n\n", len(tunnels), len(forwards))

	if len(tunnels) == 0 {
		fmt.Fprintln(stdout, "No tunnels configured.")
		return nil
	}

	tw := tabwriter.NewWriter(stdout, 0, 4, 2, ' ', 0)
	fmt.Fprintln(tw, "NAME\tROLE\tMETHOD\tENDPOINT\tMODE\tENABLED\tRX\tTX\tUNIT")
	for _, t := range tunnels {
		unitState := "-"
		if runtime.GOOS == "linux" {
			unitState = systemdState("zeroban-engine@" + t.Name + ".service")
		}
		mode := t.ActiveMode
		if mode == "" {
			mode = "primary"
		}
		endpoint := fmt.Sprintf("%s:%d", t.EffectiveAddr(), t.EffectivePort())
		fmt.Fprintf(tw, "%s\t%s\t%s\t%s\t%s\t%v\t%s\t%s\t%s\n",
			t.Name, t.Role, t.EffectiveMethod(), endpoint, mode, t.Enabled,
			humanBytes(t.RxBytes), humanBytes(t.TxBytes), unitState)
	}
	return tw.Flush()
}

func systemdState(unit string) string {
	out, err := exec.Command("systemctl", "is-active", unit).Output()
	if err != nil {
		s := strings.TrimSpace(string(out))
		if s != "" {
			return s
		}
		return "inactive"
	}
	return strings.TrimSpace(string(out))
}

func humanBytes(b uint64) string {
	const unit = 1024
	if b < unit {
		return fmt.Sprintf("%dB", b)
	}
	div, exp := uint64(unit), 0
	for n := b / unit; n >= unit; n /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f%ciB", float64(b)/float64(div), "KMGTPE"[exp])
}

// runLogs streams or prints recent journald logs for the panel or a specific tunnel engine.
func runLogs(args []string, stdout, stderr io.Writer) error {
	unit := "zeroban.service"
	lines := 50
	follow := false

	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "-f", "--follow":
			follow = true
		case "-n", "--lines":
			if i+1 >= len(args) {
				return errors.New("-n requires a line count")
			}
			n, err := strconv.Atoi(args[i+1])
			if err != nil || n <= 0 {
				return fmt.Errorf("invalid line count: %q", args[i+1])
			}
			lines = n
			i++
		default:
			if strings.HasPrefix(args[i], "-") {
				return fmt.Errorf("unknown flag %q", args[i])
			}
			unit = "zeroban-engine@" + args[i] + ".service"
		}
	}

	if runtime.GOOS != "linux" {
		return fmt.Errorf("logs via journalctl is supported on Linux only (unit=%s)", unit)
	}

	cmdArgs := []string{"-u", unit, "-n", strconv.Itoa(lines), "--no-pager"}
	if follow {
		cmdArgs = append(cmdArgs, "-f")
	}
	cmd := exec.Command("journalctl", cmdArgs...)
	cmd.Stdout = stdout
	cmd.Stderr = stderr
	return cmd.Run()
}

// runRestart restarts the panel service or a specific tunnel engine service.
func runRestart(args []string, stdout io.Writer) error {
	unit := "zeroban.service"
	if len(args) == 1 && args[0] != "" {
		unit = "zeroban-engine@" + args[0] + ".service"
	} else if len(args) > 1 {
		return errors.New("restart accepts at most one tunnel name")
	}

	if runtime.GOOS != "linux" {
		return fmt.Errorf("restart via systemctl is supported on Linux only (unit=%s)", unit)
	}

	if out, err := exec.Command("systemctl", "restart", unit).CombinedOutput(); err != nil {
		return fmt.Errorf("systemctl restart %s: %v (%s)", unit, err, strings.TrimSpace(string(out)))
	}
	fmt.Fprintf(stdout, "restarted %s (%s)\n", unit, systemdState(unit))
	return nil
}

// runDiag runs local diagnostics (conntrack, tunnels, firewall check) and prints a report.
func runDiag(stdout io.Writer) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	fmt.Fprintf(stdout, "ZeroBan Diagnostics (%s)\n", version)
	fmt.Fprintln(stdout, strings.Repeat("-", 40))

	if ct, err := diag.NewConntrackCollector().Collect(ctx, nil); err == nil {
		pct := 0.0
		if ct.Max > 0 {
			pct = float64(ct.Count) / float64(ct.Max) * 100
		}
		fmt.Fprintf(stdout, "Conntrack: %d / %d (%.1f%%)\n", ct.Count, ct.Max, pct)
	} else {
		fmt.Fprintf(stdout, "Conntrack: unavailable (%v)\n", err)
	}

	st, err := openCLIStore(ctx)
	if err != nil {
		fmt.Fprintf(stdout, "Database: error (%v)\n", err)
		return nil
	}
	defer st.Close()

	tunnels, err := st.ListTunnels(ctx)
	if err != nil {
		return fmt.Errorf("list tunnels: %w", err)
	}
	forwards, _ := st.ListForwards(ctx)
	fmt.Fprintf(stdout, "Database: OK (%d tunnels, %d forwards)\n", len(tunnels), len(forwards))

	for _, t := range tunnels {
		status := "disabled"
		if t.Enabled {
			status = "enabled"
		}
		fmt.Fprintf(stdout, "  - %-16s role=%-6s method=%-12s addr=%s:%d (%s)\n",
			t.Name, t.Role, t.EffectiveMethod(), t.EffectiveAddr(), t.EffectivePort(), status)
	}
	return nil
}

// updateOptions configures zeroban update.
type updateOptions struct {
	Version    string
	Repo       string
	DryRun     bool
	Rollback   bool
	TargetPath string
	HTTPClient *http.Client
	APIBaseURL string // overridable for tests
}

// runUpdate atomically updates the zeroban binary from GitHub Releases with SHA256
// verification and preserves the previous binary as <bin>.bak for rollback.
func runUpdate(args []string, stdout io.Writer) error {
	opts := updateOptions{
		Version: "latest",
		Repo:    defaultUpdateRepo,
	}
	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "--version":
			if i+1 >= len(args) {
				return errors.New("--version requires a value")
			}
			opts.Version = args[i+1]
			i++
		case "--repo":
			if i+1 >= len(args) {
				return errors.New("--repo requires a value")
			}
			opts.Repo = args[i+1]
			i++
		case "--dry-run":
			opts.DryRun = true
		case "--rollback":
			opts.Rollback = true
		default:
			return fmt.Errorf("unknown flag %q", args[i])
		}
	}
	return executeUpdate(context.Background(), opts, stdout)
}

func executeUpdate(ctx context.Context, opts updateOptions, stdout io.Writer) error {
	binPath := opts.TargetPath
	if binPath == "" {
		exe, err := os.Executable()
		if err != nil {
			return fmt.Errorf("resolve executable path: %w", err)
		}
		binPath, _ = filepath.EvalSymlinks(exe)
		if binPath == "" {
			binPath = exe
		}
	}
	bakPath := binPath + ".bak"

	if opts.Rollback {
		if _, err := os.Stat(bakPath); err != nil {
			return fmt.Errorf("no rollback backup found at %s", bakPath)
		}
		if opts.DryRun {
			fmt.Fprintf(stdout, "[dry-run] would restore %s -> %s\n", bakPath, binPath)
			return nil
		}
		if err := os.Rename(bakPath, binPath); err != nil {
			return fmt.Errorf("rollback rename: %w", err)
		}
		fmt.Fprintf(stdout, "Rolled back %s from %s\n", binPath, bakPath)
		return nil
	}

	client := opts.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 60 * time.Second}
	}

	apiBase := opts.APIBaseURL
	if apiBase == "" {
		apiBase = "https://api.github.com"
	}

	tag := opts.Version
	if tag == "" || tag == "latest" {
		resolved, err := fetchLatestReleaseTag(ctx, client, apiBase, opts.Repo)
		if err != nil {
			return fmt.Errorf("fetch latest release: %w", err)
		}
		tag = resolved
	}

	arch := runtime.GOARCH
	if arch != "amd64" && arch != "arm64" {
		return fmt.Errorf("unsupported architecture for auto-update: %s", arch)
	}
	assetName := fmt.Sprintf("zeroban-linux-%s", arch)

	dlBase := fmt.Sprintf("https://github.com/%s/releases/download/%s", opts.Repo, tag)
	if opts.APIBaseURL != "" {
		dlBase = strings.TrimRight(opts.APIBaseURL, "/") + "/download/" + tag
	}
	binURL := dlBase + "/" + assetName
	sumsURL := dlBase + "/SHA256SUMS"

	if opts.DryRun {
		fmt.Fprintf(stdout, "[dry-run] current=%s target=%s asset=%s\n", version, tag, assetName)
		fmt.Fprintf(stdout, "[dry-run] would download %s and verify against %s\n", binURL, sumsURL)
		fmt.Fprintf(stdout, "[dry-run] would backup %s -> %s and install atomically\n", binPath, bakPath)
		return nil
	}

	expectedHash, err := fetchExpectedSHA256(ctx, client, sumsURL, assetName)
	if err != nil {
		return fmt.Errorf("fetch SHA256SUMS: %w", err)
	}

	tmpPath := binPath + ".new"
	actualHash, err := downloadAndHash(ctx, client, binURL, tmpPath)
	if err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("download %s: %w", assetName, err)
	}
	if !strings.EqualFold(actualHash, expectedHash) {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("SHA256 mismatch for %s: expected %s, got %s", assetName, expectedHash, actualHash)
	}

	if err := os.Chmod(tmpPath, 0755); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("chmod new binary: %w", err)
	}

	// Preserve current binary as .bak before atomic replacement
	if data, err := os.ReadFile(binPath); err == nil {
		_ = os.WriteFile(bakPath, data, 0755)
	}

	if err := os.Rename(tmpPath, binPath); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("install new binary: %w", err)
	}

	fmt.Fprintf(stdout, "Updated zeroban to %s (verified sha256: %s...)\n", tag, actualHash[:12])
	fmt.Fprintf(stdout, "Previous binary saved to %s (use 'zeroban update --rollback' to revert)\n", bakPath)
	if runtime.GOOS == "linux" {
		fmt.Fprintln(stdout, "Restart services with: systemctl restart zeroban")
	}
	return nil
}

func fetchLatestReleaseTag(ctx context.Context, client *http.Client, apiBase, repo string) (string, error) {
	url := fmt.Sprintf("%s/repos/%s/releases/latest", strings.TrimRight(apiBase, "/"), repo)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("GitHub API returned status %d", resp.StatusCode)
	}
	var payload struct {
		TagName string `json:"tag_name"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	if payload.TagName == "" {
		return "", errors.New("empty tag_name in release response")
	}
	return payload.TagName, nil
}

func fetchExpectedSHA256(ctx context.Context, client *http.Client, sumsURL, assetName string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sumsURL, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("status %d fetching %s", resp.StatusCode, sumsURL)
	}
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) >= 2 && (fields[1] == assetName || strings.TrimPrefix(fields[1], "*") == assetName) {
			return fields[0], nil
		}
	}
	return "", fmt.Errorf("checksum for %s not found in SHA256SUMS", assetName)
}

func downloadAndHash(ctx context.Context, client *http.Client, url, destPath string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("status %d downloading %s", resp.StatusCode, url)
	}
	f, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(f, h), resp.Body); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Command zeroban is the single ZeroBan binary: web panel, control agent,
// per-tunnel data-plane engine and CLI.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/MmadF14/zeroban-tunnels/internal/agent"
	"github.com/MmadF14/zeroban-tunnels/internal/backup"
	"github.com/MmadF14/zeroban-tunnels/internal/config"
	"github.com/MmadF14/zeroban-tunnels/internal/forward"
	"github.com/MmadF14/zeroban-tunnels/internal/logging"
	"github.com/MmadF14/zeroban-tunnels/internal/pairing"
	"github.com/MmadF14/zeroban-tunnels/internal/panel"
	"github.com/MmadF14/zeroban-tunnels/internal/store"
)

// version is set at build time with -ldflags "-X main.version=...".
var version = "dev"

// Exit codes.
const (
	exitOK    = 0
	exitError = 1
	exitUsage = 2
)

var errNotImplemented = errors.New("not implemented yet")

const usage = `usage: zeroban <command> [args]

commands:
  serve          run the web panel and control agent
  engine <name>  run the data plane for one tunnel
  pair <link>    pair this server with a zb:// link (kharej role)
  backup [file]  create a tar.gz backup of database and certificates
  restore <file> restore database and certificates from a tar.gz archive
  password [pw]  set or reset the panel admin password
  version        print the version
`

var runServeFunc = runServe
var runEngineFunc = runEngine

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

// run dispatches a subcommand and returns the process exit code.
func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, usage)
		return exitUsage
	}
	cmd, rest := args[0], args[1:]
	switch cmd {
	case "version":
		if len(rest) != 0 {
			return usageError(stderr, "version takes no arguments")
		}
		fmt.Fprintf(stdout, "zeroban %s\n", version)
		return exitOK
	case "serve":
		if len(rest) != 0 {
			return usageError(stderr, "serve takes no arguments")
		}
		return report(stderr, cmd, runServeFunc())
	case "engine":
		if len(rest) != 1 || rest[0] == "" {
			return usageError(stderr, "engine needs exactly one tunnel name")
		}
		return report(stderr, cmd, runEngineFunc(rest[0]))
	case "pair":
		if len(rest) != 1 || rest[0] == "" {
			return usageError(stderr, "pair needs exactly one zb:// link")
		}
		return report(stderr, cmd, runPair(rest[0], stdout))
	case "backup":
		outPath := ""
		if len(rest) == 1 {
			outPath = rest[0]
		} else if len(rest) > 1 {
			return usageError(stderr, "backup accepts at most one output filename")
		}
		return report(stderr, cmd, runBackup(outPath, stdout))
	case "restore":
		if len(rest) != 1 || rest[0] == "" {
			return usageError(stderr, "restore needs exactly one archive filename")
		}
		return report(stderr, cmd, runRestore(rest[0], stdout))
	case "password":
		newPass := "admin"
		if len(rest) >= 1 && rest[0] != "" {
			newPass = rest[0]
		}
		return report(stderr, cmd, runSetPassword(newPass, stdout))
	case "help", "-h", "--help":
		fmt.Fprint(stdout, usage)
		return exitOK
	default:
		return usageError(stderr, fmt.Sprintf("unknown command %q", cmd))
	}
}

func usageError(stderr io.Writer, msg string) int {
	fmt.Fprintf(stderr, "zeroban: %s\n\n%s", msg, usage)
	return exitUsage
}

func report(stderr io.Writer, cmd string, err error) int {
	if err == nil {
		return exitOK
	}
	fmt.Fprintf(stderr, "zeroban %s: %v\n", cmd, err)
	return exitError
}

// runServe runs the web panel, REST API and control agent.
func runServe() error {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = "/etc/zeroban/zeroban.db"
	}
	if dir := filepath.Dir(dbPath); dir != "." && dir != "" {
		_ = os.MkdirAll(dir, 0755)
	}

	st, err := store.Open(ctx, dbPath)
	if err != nil {
		return fmt.Errorf("open store at %s: %w", dbPath, err)
	}
	defer st.Close()

	portStr, _ := st.GetSetting(ctx, "panel_port")
	if portStr == "" {
		portStr = "8443"
	}
	listenAddr := os.Getenv("ZEROBAN_LISTEN")
	if listenAddr == "" {
		listenAddr = ":" + portStr
	}

	prefix, _ := st.GetSetting(ctx, "path_prefix")
	if envPrefix := os.Getenv("ZEROBAN_PREFIX"); envPrefix != "" {
		prefix = envPrefix
	}

	certFile, _ := st.GetSetting(ctx, "tls_cert")
	if certFile == "" {
		certFile = "/etc/zeroban/panel.crt"
	}
	keyFile, _ := st.GetSetting(ctx, "tls_key")
	if keyFile == "" {
		keyFile = "/etc/zeroban/panel.key"
	}

	if _, err := os.Stat(certFile); err != nil {
		certFile = ""
	}
	if _, err := os.Stat(keyFile); err != nil {
		keyFile = ""
	}

	fwdMgr := forward.New()

	broadcaster := logging.NewBroadcaster(500)
	logger := slog.New(broadcaster.Wrap(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))

	reconciler := agent.NewReconciler(st, fwdMgr, nil, nil, agent.Config{}, logger)
	go func() {
		_ = reconciler.Run(ctx)
	}()

	failoverMgr := agent.NewFailoverManager(st, nil, nil, agent.FailoverConfig{}, logger)
	go func() {
		_ = failoverMgr.Run(ctx)
	}()

	srv, err := panel.NewServer(panel.ServerConfig{
		Store:       st,
		FwdMgr:      fwdMgr,
		PathPrefix:  prefix,
		ListenAddr:  listenAddr,
		TLSCertFile: certFile,
		TLSKeyFile:  keyFile,
		Logger:      logger,
		Broadcaster: broadcaster,
	})
	if err != nil {
		return fmt.Errorf("init panel server: %w", err)
	}

	if err := srv.Start(); err != nil {
		return fmt.Errorf("start panel server: %w", err)
	}

	<-ctx.Done()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	return srv.Stop(shutdownCtx)
}

// runPair decodes a zb:// link and configures the tunnel in the local store.
func runPair(linkStr string, stdout io.Writer) error {
	link, err := pairing.Decode(linkStr)
	if err != nil {
		return fmt.Errorf("invalid pairing link: %w", err)
	}

	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = "/etc/zeroban/zeroban.db"
	}

	if dir := filepath.Dir(dbPath); dir != "." && dir != "" {
		_ = os.MkdirAll(dir, 0755)
	}

	ctx := context.Background()
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		return fmt.Errorf("open store at %s: %w", dbPath, err)
	}
	defer st.Close()

	var tunnelID int64
	existing, err := st.GetTunnelByName(ctx, link.Name)
	if err == nil {
		// Update existing tunnel
		existing.Role = config.RoleKharej
		existing.Method = link.Method
		existing.IranAddr = link.IranAddr
		existing.Port = link.Port
		existing.Secret = link.Secret
		existing.SNI = link.SNI
		existing.Profile = link.Profile
		existing.Subnet = link.Subnet
		existing.MTU = link.MTU
		existing.Enabled = true
		if err := st.UpdateTunnel(ctx, &existing); err != nil {
			return fmt.Errorf("update tunnel %s: %w", link.Name, err)
		}
		tunnelID = existing.ID
	} else if errors.Is(err, store.ErrNotFound) {
		// Create new tunnel
		t := link.ToTunnel(config.RoleKharej)
		if err := st.CreateTunnel(ctx, t); err != nil {
			return fmt.Errorf("create tunnel %s: %w", link.Name, err)
		}
		tunnelID = t.ID
	} else {
		return fmt.Errorf("check tunnel %s: %w", link.Name, err)
	}

	_ = st.AddEvent(ctx, &config.Event{
		TunnelID: tunnelID,
		Level:    config.LevelInfo,
		Kind:     "tunnel_paired",
		Message:  fmt.Sprintf("Paired tunnel %s with iran server %s:%d via zb:// link", link.Name, link.IranAddr, link.Port),
	})

	fmt.Fprintf(stdout, "Successfully paired tunnel %q (method: %s, iran: %s:%d, subnet: %s)\n",
		link.Name, link.Method, link.IranAddr, link.Port, link.Subnet)
	return nil
}

func runBackup(outPath string, stdout io.Writer) error {
	cfg := backup.DefaultConfig()
	if outPath == "" {
		outPath = fmt.Sprintf("zeroban-backup-%s.tar.gz", time.Now().Format("20060102-150405"))
	}
	f, err := os.OpenFile(outPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return fmt.Errorf("create backup file: %w", err)
	}
	defer f.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	manifest, err := backup.Create(ctx, f, cfg)
	if err != nil {
		_ = os.Remove(outPath)
		return fmt.Errorf("backup failed: %w", err)
	}

	fmt.Fprintf(stdout, "Backup successfully created: %s (%d files)\n", outPath, len(manifest.Files))
	for file, hash := range manifest.Files {
		h := hash
		if len(h) > 12 {
			h = h[:12]
		}
		fmt.Fprintf(stdout, "  - %s (sha256: %s...)\n", file, h)
	}
	return nil
}

func runRestore(archivePath string, stdout io.Writer) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return fmt.Errorf("open archive %s: %w", archivePath, err)
	}
	defer f.Close()

	cfg := backup.DefaultConfig()
	targetDir := cfg.BaseDir
	if targetDir == "" {
		targetDir = "/etc/zeroban"
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	manifest, err := backup.Restore(ctx, f, targetDir)
	if err != nil {
		return fmt.Errorf("restore failed: %w", err)
	}

	fmt.Fprintf(stdout, "Restore successfully completed to %s (%d files verified)\n", targetDir, len(manifest.Files))
	for file := range manifest.Files {
		fmt.Fprintf(stdout, "  - %s restored\n", file)
	}
	fmt.Fprintln(stdout, "Please restart zeroban service: systemctl restart zeroban")
	return nil
}

func runSetPassword(newPass string, stdout io.Writer) error {
	dbPath := os.Getenv("ZEROBAN_DB")
	if dbPath == "" {
		dbPath = "/etc/zeroban/zeroban.db"
	}
	ctx := context.Background()
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		return fmt.Errorf("open store at %s: %w", dbPath, err)
	}
	defer st.Close()

	hash, err := panel.HashPassword(newPass)
	if err != nil {
		return fmt.Errorf("hash password: %w", err)
	}
	if err := st.SetSetting(ctx, "password_hash", hash); err != nil {
		return fmt.Errorf("save password: %w", err)
	}
	fmt.Fprintf(stdout, "admin password updated successfully to %q\n", newPass)
	return nil
}

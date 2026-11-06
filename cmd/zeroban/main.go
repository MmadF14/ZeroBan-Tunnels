// Command zeroban is the single ZeroBan binary: web panel, control agent,
// per-tunnel data-plane engine and CLI.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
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
  version        print the version
`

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
		return report(stderr, cmd, runServe())
	case "engine":
		if len(rest) != 1 || rest[0] == "" {
			return usageError(stderr, "engine needs exactly one tunnel name")
		}
		return report(stderr, cmd, runEngine(rest[0]))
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

// runServe is a stub for the panel + agent process.
func runServe() error { return errNotImplemented }

// runEngine is a stub for one tunnel's data-plane process.
func runEngine(name string) error {
	return fmt.Errorf("tunnel %q: %w", name, errNotImplemented)
}

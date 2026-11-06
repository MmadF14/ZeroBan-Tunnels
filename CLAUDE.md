# CLAUDE.md — working rules for ZeroBan-Tunnels

Read `SPEC.md` before any task. `TASKS.md` lists the work in order; do one task at a time,
and only that task.

## Project
- Go 1.23+, module `github.com/<owner>/zeroban-tunnels`. `CGO_ENABLED=0` always.
- Frontend in `web/` (React + TypeScript + Vite + Tailwind), built into `internal/panel/dist`
  and embedded with `//go:embed`.
- Linux only (amd64, arm64). Runs as root.

## Layout
```
cmd/zeroban/           main: serve, engine, cli subcommands
internal/config/       DB schema, migrations, typed config
internal/store/        SQLite access (modernc.org/sqlite)
internal/crypto/       key derivation, AEAD, replay window
internal/carrier/      carrier interface + udpaead/, tlsrev/
internal/tun/          TUN device
internal/engine/       one tunnel's data plane (TUN <-> carrier)
internal/forward/      nftables/iptables rules, policy routing, accounting
internal/health/       L0–L3 checks, hysteresis
internal/agent/        reconciler, failover, rotation, alerts
internal/diag/         MTU, traceroute, TCP check, clock skew, ban detector
internal/pairing/      zb:// links
internal/panel/        HTTP API, auth, sessions, embedded UI
internal/sysutil/      exec wrappers for ip/nft/iptables/systemctl
web/                   frontend
deploy/                systemd units, install.sh
test/netns/            integration tests in network namespaces
```

## Rules
1. **No silent failures.** Every error is returned, or logged with a reason and counted.
   Never `_ = err` on anything that matters. Never `continue` on a dropped packet without
   incrementing a counter.
2. **Logging**: `log/slog` only, structured fields (`tunnel`, `stream`, `peer`, `reason`).
   Rate-limit repeated events; don't drop them.
3. **Tests**: every package has table-driven unit tests. Data-plane changes need an
   integration test in `test/netns/` (two network namespaces + veth, run the real engines,
   push traffic, kill streams, check recovery). Run `go test ./...` and `go vet ./...` before
   finishing.
4. **No external commands where a Go library exists** (netlink via `vishvananda/netlink`,
   nftables via `google/nftables`). Shell out only through `internal/sysutil`, with timeouts.
5. **Allowed dependencies** (permissive licenses only): `refraction-networking/utls`,
   `vishvananda/netlink`, `google/nftables`, `go-chi/chi`, `modernc.org/sqlite`,
   `golang.org/x/crypto`, `golang.org/x/sys`. Ask before adding anything else.
6. **Do not copy code** from other tunnel projects (C-Tunnel, Arange-tun, BackPack, Backhaul,
   Tunnel-Panel, frp, rathole). Ideas are fine; code is not. Write it fresh.
7. **Never** add IP spoofing, forged-source packets, or anything that scans other people's
   networks.
8. **No timer-based restarts** of tunnels. Recovery is triggered by health checks only.
9. Config changes go through the store; engines never write config.
10. Every mutating panel/API action has a preview step and a verify step (SPEC §8).
11. UI strings go in `web/src/i18n/{fa,en}.json`. Persian is the default; layout must work
    RTL.
12. Keep functions small and packages focused. No feature outside the current task.
13. Finish a task with: what changed, how it was tested, anything left open.

## Commands
```
make build        # frontend + static binary
make test         # unit tests
make netns-test   # integration tests (needs root)
make lint         # go vet + staticcheck + eslint + tsc
```

# ZeroBan-Tunnels — Task list

Give Claude Code one task at a time: "Do task X from TASKS.md." Each task ends with its
acceptance check passing. Tick the box when done.

## Phase 0 — skeleton

- [x] **0.1 Repo skeleton.** Layout from CLAUDE.md, `go.mod`, `Makefile`, empty packages with
  doc comments, `cmd/zeroban` with `serve`, `engine`, `version` subcommands (stubs).
  *Check:* `make build` produces a static binary; `zeroban version` prints the version.
- [x] **0.2 Store.** SQLite schema + migrations: `settings`, `tunnels`, `forwards`, `events`,
  `soak_results`. Typed CRUD in `internal/store`.
  *Check:* unit tests for every CRUD function and migration from empty DB.
- [x] **0.3 Logging + sysutil.** slog setup (JSON to stdout/journald), rate-limited logger
  helper, `sysutil.Run(ctx, timeout, cmd, args...)`.
  *Check:* unit tests; rate limiter emits first event + summary.
- [x] **0.4 systemd + installer.** `deploy/zeroban.service`, `deploy/zeroban-engine@.service`,
  `install.sh` (download release, verify SHA256, install units, generate panel password,
  random port, random path, self-signed cert; print them once). Offline mode from a bundle.
  *Check:* shellcheck clean; dry-run mode prints actions.
- [x] **0.5 CI + release.** GitHub Actions: lint, test, build amd64/arm64, `SHA256SUMS`,
  offline bundle, release on tag.
  *Check:* workflow passes on a test tag.

## Phase 1 — data plane

- [x] **1.1 crypto.** HKDF key derivation (per direction), AEAD wrapper (AES-GCM / ChaCha
  auto-select), nonce from sequence, sliding replay window (≥ 4096).
  *Check:* tests for replay, reorder within window, old packet rejection, wrong key.
- [x] **1.2 TUN.** Create/configure `zb-<name>` (address, peer, MTU) via netlink; read/write
  packets.
  *Check:* netns test: two TUNs bridged by a test pipe pass ping.
- [x] **1.3 carrier interface + engine.** `Carrier` interface (Start, Send, Recv, State,
  Counters). Engine pumps TUN <-> carrier, owns counters, exits non-zero on fatal error.
  *Check:* engine test with an in-memory loopback carrier.
- [x] **1.4 udp-aead.** Framing profiles `plain` + `quic`, padding, keepalive, dead-peer
  detection, reverse mode (iran learns kharej address), all drop reasons counted.
  *Check:* netns test: ping + iperf through tunnel; drop the link 30 s → state `down`;
  restore → `up` without restarting the engine.
- [x] **1.5 tls-rev.** uTLS client (kharej) / crypto/tls server (iran), auth frame, pool of N
  streams, flow pinning by 5-tuple hash, per-stream echo liveness (5 s / 15 s), redial with
  backoff, stuck-send-queue detection.
  *Check:* netns test: blackhole one stream's TCP flow (iptables DROP on its port) → stream
  detected dead within 20 s and replaced; no inner flow stays on a dead stream.
- [x] **1.6 pairing.** `zb://` encode/decode, validation, CLI `zeroban pair <link>`.
  *Check:* round-trip tests; malformed links rejected with clear errors.
- [x] **1.7 forwards.** nftables table `zeroban`: DNAT, optional SNAT, MSS clamp, accounting
  counters. **preserve-ip** mode: connmark + fwmark policy routing on kharej so replies return
  through the tunnel. iptables fallback.
  *Check:* netns test with a client ns, iran ns, kharej ns: an HTTP server on kharej logs the
  **client ns IP** in preserve-ip mode and the iran tunnel IP in snat mode.

## Phase 2 — health and diagnostics

- [x] **2.1 health checker.** L0–L3 with hysteresis, events written to the store.
  *Check:* netns test: stop the service on kharej → L3 fails, L0–L2 pass, event recorded.
- [x] **2.2 reconciler.** Desired vs actual for interfaces, rules, routes, units; fixes drift
  and logs each fix.
  *Check:* delete a DNAT rule by hand → restored within 30 s with a log line.
- [x] **2.3 control channel.** Small authenticated API between the two agents over the tunnel
  (peer agent port on tunnel IP): ping, clock, counters, ban-check request.
  *Check:* unit + netns tests.
- [x] **2.4 diagnostics.** PMTU search, traceroute, TCP check, clock skew, ban detector
  (scan INPUT/nft for rules matching the iran tunnel IP), rule check, conntrack count/max.
  *Check:* netns test: add `iptables -I INPUT -s 10.88.1.1 -p tcp -j REJECT` on kharej →
  ban detector reports it.

## Phase 3 — panel

- [x] **3.1 API + auth.** chi router, argon2id, sessions, login rate limit, HTTPS, random path
  prefix, JSON API for tunnels/forwards/health/diag/settings with preview/apply/verify.
  *Check:* API tests incl. auth required on every route.
- [x] **3.2 frontend shell.** Vite + React + TS + Tailwind, i18n fa/en, RTL, layout, login,
  embed into binary.
- [x] **3.3 dashboard + tunnel detail.**
- [x] **3.4 new-tunnel wizard + pair page.**
- [x] **3.5 forwards + diagnostics + settings pages.**
  *Check (3.2–3.5):* `make lint`, Vitest component tests, manual run against netns setup.

## Phase 4 — resilience

- [x] **4.1 stream rotation** (make-before-break, random 8–25 min) for tls-rev.
- [x] **4.2 decoy** on failed auth for tls-rev.
- [x] **4.3 port hopping** for udp-aead with clock-skew guard.
- [x] **4.4 failover** to backup method/port with deterministic schedule; hourly primary retry.
- [x] **4.5 iran address list** on kharej with failover.
- [x] **4.5b multi-peer spreading** — several kharej peers per tunnel, source-hash flow
  spreading, per-peer daily volume budget, optional rate/lifetime shaping.
  *Check:* netns test with two kharej peers: flows split; peer A hits its budget → new flows
  go only to B.
- [x] **4.6 soak test** runner + results page.
- [x] **4.7 Telegram alerts** (relay through peer when Telegram unreachable).
- [x] **4.8 backup/restore** of the DB and certs.

## Phase 5 — security & authentication extras

- [x] **5.1 Telegram 2FA.** One-time passcode (OTP) two-factor authentication via Telegram bot
  with automatic peer relay fallback; 6-digit verification challenge on panel login, resend
  throttling, brute-force guard, and Settings toggle.

## Phase 6 — multi-panel feature integration (C-Tunnel, Gost-Manager, RatholeEngine)

- [x] **6.1 WebSocket + CDN carrier.** Reverse-proxy and Cloudflare CDN-friendly carrier transport
  with early TLS termination and HTTP upgrade tunneling (inspired by C-Tunnel / Gost).
- [x] **6.2 Anti-DPI transports (Shadowsocks / DTLS / DNS).** Pluggable obfuscated transport carriers
  for hostile networks with active DPI probing (inspired by Gost-Tunnel-Manager): Shadowsocks-AEAD
  pure-entropy TCP transport with chunk framing, plus DTLS 1.2 and DNS framing profiles for UDP.
- [x] **6.3 Rathole-style high-performance NAT traversal & multiplexing.** Low-latency multiplexed
  stream carrier with sub-second heartbeats, pre-warmed channel pool, and instant zero-stall
  failover upon ISP TCP connection drops (inspired by RatholeEngine).
- [x] **6.4 Multi-hop relay chaining.** Forwarding traffic through an intermediate bounce node
  (Iran -> Relay Kharej -> Target Kharej / Exit Node) with target_addr and target_port support
  in forward engine and web UI.
- [x] **6.5 Real-time log streaming & interactive traffic topology graph.** Server-Sent Events (SSE) live log broadcast handler and streaming endpoint, full terminal log viewer in panel with level filtering/search/pause, and interactive traffic topology visualizer with multi-hop support (inspired by Tunnel-Panel).

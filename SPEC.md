# ZeroBan-Tunnels — Specification

ZeroBan-Tunnels (binary `zeroban`) is a self-hosted tunnel panel for linking an **Iran** server to a **kharej** (abroad)
server. One Go binary per server runs the web panel, the control agent and the data-plane
engines. Each server has its own panel; two panels are paired with a one-line link.

Primary use: carrying VPN-service traffic (e.g. Xray/3x-ui on kharej) and game-relay traffic
from users in Iran, through the Iran server, to the kharej server — and keeping that link
alive as long as possible on a heavily filtered network.

---

## 1. Goals and non-goals

### Goals
1. **Few transports that survive**, not many that don't. Phase 1 ships two encrypted carriers.
2. **Health means the data path works**, not that a process is running. Every forwarded port is
   tested end to end.
3. **No silent failure.** Every dropped packet, failed handshake, dead stream and refused login
   is counted, logged with a reason, and visible in the panel.
4. **Keep the real client IP** reaching the kharej service, so per-IP features (IP limit,
   fail2ban, logs) on the service keep working.
5. **Recover without a human**: dead streams are replaced, a dead method fails over to a backup,
   a burned address or port is rotated.
6. **A panel worth using**: clear, bilingual (Persian RTL / English), every change previewed,
   applied, then verified against the real system state.

### Non-goals
- No central multi-server controller. One panel per server.
- No CDN mode, no domain-fronting.
- No IP spoofing or raw-packet injection of forged sources, ever. These get datacenter IPs
  flagged and suspended.
- Not a VPN user panel. ZeroBan carries traffic for an existing service (3x-ui, WireGuard, …);
  it does not manage VPN users.

---

## 2. Architecture

```
user ──▶ Iran public IP:port ──▶ [Iran: forward] ──▶ zb tunnel (TUN, 10.88.N.0/30)
                                                          │  carrier (encrypted)
                                                          ▼
                                       [kharej: TUN] ──▶ service on kharej (xray, wg, …)
```

### Processes (all in one binary `zeroban`)
| Command | Runs as | Role |
|---|---|---|
| `zeroban serve` | `zeroban.service` | Web panel + HTTP API + control agent (health, failover, rotation, alerts) |
| `zeroban engine <name>` | `zeroban-engine@<name>.service` | Data plane for one tunnel: TUN device + carrier |
| `zeroban <cli subcommand>` | interactive | Status, logs, restart, reset password, pairing, diagnostics |

One engine process per tunnel, so one crashing tunnel never takes others down. systemd
restarts engines; the agent never restarts them on a timer (no "auto refresh").

### Roles
- **iran**: exposes forwarded ports on its public IP. In reverse mode it only listens.
- **kharej**: hosts the real services. In reverse mode it dials the Iran server.

Default mode is **reverse** (kharej dials Iran) for every carrier that supports it.

### Addressing
Each tunnel gets a `/30` from `10.88.0.0/16` (`10.88.N.1` = iran, `10.88.N.2` = kharej),
configurable. A tunnel is a TUN (L3) device named `zb-<name>`.

---

## 3. Carriers (transports)

A carrier moves IP packets between the two TUN devices. All carriers:
- Encrypt with **AES-256-GCM** (or ChaCha20-Poly1305 when the CPU lacks AES-NI), keys derived
  with HKDF-SHA256 from the tunnel secret, **one key per direction**.
- Use a sliding anti-replay window (≥ 4096 packets) per key.
- Send keepalives and **detect a dead peer**: no authenticated packet for `dead_after`
  (default 20 s) ⇒ the carrier reports `down` and starts recovery.
- Expose counters for every drop reason (see §6).

### Phase 1

#### `udp-aead` — encrypted UDP
- Datagram: `[header (profile)][8B obfuscated seq][AEAD ciphertext][random padding]`.
- **Framing profiles** shape the header only: `plain` (random-looking), `quic` (QUIC short
  header shape). More profiles in later phases.
- **Port hopping** (optional): both ends derive the current port from
  `HMAC(secret, floor(unix_time / hop_interval)) mod port_range`. The receiver listens on the
  current and previous port during a transition. Requires clock skew < 2 s (checked, see §6).
- Reverse mode: kharej sends first; iran learns kharej's address from the first authenticated
  packet and follows address changes.

#### `tls-rev` — reverse TCP over real TLS 1.3
- kharej dials iran with **uTLS** (Chrome fingerprint, configurable SNI). iran terminates with
  `crypto/tls` using a self-signed cert (TLS 1.3 encrypts the certificate).
- After the handshake the client sends an auth frame (stream id + HMAC over secret + timestamp).
  **On auth failure the server proxies the connection to a decoy** (configurable local HTTP
  site, default a static 404 page) so an active prober sees an ordinary HTTPS server.
- A **pool of N streams** (default 6). Inner flows are pinned to a stream by 5-tuple hash.
- **Stream rotation**: every stream lives a random 8–25 min, then is replaced
  make-before-break (new stream authenticated first, then flows move, then the old one closes).
  Avoids a handful of TCP connections living for days.
- **Per-stream liveness**: each stream echoes a probe every 5 s; a stream with no echo for 15 s,
  or with send queue stuck for 15 s, is closed and redialed. A dead stream never keeps
  receiving flows.

### Later phases
- `wireguard` (kernel), for compatibility with WireGuard-based services.
- Inner kernel encapsulations (GRE/VXLAN/EoIP) **only on top of** an encrypted carrier.
- More `udp-aead` profiles; FEC for lossy links.

---

## 4. Port forwarding

Forwards are defined on the Iran side: `public_port[/proto] → kharej_tunnel_ip:dest_port`.

Two modes per forward:

1. **preserve-ip (default)**: iptables/nftables DNAT on iran **without SNAT**. On kharej,
   policy routing sends replies to packets that came in on `zb-<name>` back through the tunnel
   (connmark + `ip rule fwmark` + a dedicated table). The kharej service sees the **real client
   IP**.
2. **snat**: DNAT + SNAT to the iran tunnel IP (simple, works everywhere; the service sees
   `10.88.N.1` for everyone). The panel warns that per-IP limits on the service will misbehave.

Also:
- MSS clamping on the tunnel device.
- Balancing across several destinations (round-robin, source-hash, weighted) with dead
  destinations removed from the ruleset by the health checker.
- Per-forward byte/packet accounting and optional traffic caps (warn / enforce).
- Rules live in one nftables table `zeroban` (iptables chains `ZB-*` as fallback) and are
  re-applied if something (ufw, docker, a panel reload) removes them — detected by the
  reconciler (§7).

---

## 5. Pairing

1. On iran: create tunnel (method, port, forwards). The panel shows a link:
   `zb://<base64url(json{v,name,method,iran_addr,port,secret,sni,profile,hop,subnet})>`
2. On kharej: paste the link. The panel previews the config, applies it, and starts the engine.
3. Both panels show "paired" once the first authenticated packet arrives.

The secret is 32 random bytes. The link is shown once and can be regenerated (which rotates
the secret on both sides on next pairing).

---

## 6. Health, diagnostics and observability

### Health levels (each tunnel, every 5 s, with hysteresis: 3 fails ⇒ down, 2 passes ⇒ up)
| Level | Check |
|---|---|
| L0 process | engine unit active |
| L1 carrier | authenticated packet from peer within `dead_after` |
| L2 tunnel | ICMP to peer tunnel IP, **and** TCP connect to the peer agent port (ICMP alone can lie) |
| L3 service | for every forward: TCP connect from iran to `kharej_tunnel_ip:dest_port` (optional HTTP/TLS check) |

The tunnel is **healthy only if L0–L3 pass**. The panel shows which level failed.

### Counters (per tunnel, exported to the panel and `/metrics`)
`rx/tx packets/bytes`, `auth_fail`, `replay_drop`, `decrypt_fail`, `short_packet`,
`queue_drop`, `stream_dead`, `stream_rotated`, `dial_fail`, `handshake_fail`,
`decoy_served`, `peer_addr_change`, `hop_switch`.

### Diagnostics page
- Path-MTU search, traceroute, TCP reachability to any host:port.
- **Clock skew** between the two servers (via the control channel).
- **Ban detector**: scans iptables/nftables INPUT on the kharej side for rules that match the
  iran tunnel IP or would reject forwarded traffic (catches fail2ban / 3x-ui IP-limit bans of
  the tunnel IP).
- **Rule check**: are the DNAT/policy-routing rules still present.
- Conntrack: count / max, live connections per forward.

### Soak test
A background test that runs a candidate method on a spare port for hours, keeps L1–L2 probes
going, and records when and how it died (stream death, carrier timeout, port unreachable).
Results are kept per method so the user can see which method survives on this route.

### Logging
Structured logs (`log/slog`, JSON to journald). Every failure path logs a reason. Repeated
events are rate-limited (first occurrence + periodic summary), never silently swallowed.

---

## 7. Control agent

- **Reconciler** (every 30 s): compares desired state (SQLite) with real state (interfaces,
  nftables rules, routes, units) and fixes drift. Logs every fix.
- **Failover**: a tunnel may have a backup method + port. If L1/L2 is down for 45 s, switch to
  the backup. Both ends decide from the same deterministic schedule (time windows) and refuse to
  switch if clock skew > 2 s. Try the primary again every hour.
- **Address list**: kharej keeps a list of iran addresses (primary + spares). On prolonged
  carrier failure it tries the next. Spare addresses are configured by the user.
- **Traffic spreading (pattern defence)**: a tunnel may have several kharej peers. The iran
  side spreads user flows across them (source-hash), so no single Iran↔foreign IP pair carries
  all the volume. Each peer has an optional **daily volume budget**; when a peer reaches it,
  new flows go to the others. Flows already open stay where they are.
- **Traffic shape**: optional limits per peer on sustained rate and connection lifetime, so the
  link looks less like one permanent high-volume pipe. Off by default; tuned with soak tests.
- **Alerts**: Telegram bot (optional) on state change, sent through the tunnel by the peer when
  the local server cannot reach Telegram.

---

## 8. Web panel

- Backend: Go, `chi` router, SQLite via `modernc.org/sqlite` (no CGO).
- Frontend: React + TypeScript + Vite + Tailwind, built and embedded with `embed`.
- Languages: Persian (RTL, default) and English. All strings in i18n files.
- Auth: argon2id password hash, session cookies (HttpOnly, Secure, SameSite=Strict),
  per-IP login rate limit, optional Telegram 2FA (later phase).
- Served over HTTPS by default (self-signed cert generated at install; optional ACME).
  Listens on a random high port and a random URL path prefix chosen at install. Also reachable
  on the tunnel IP.
- Every mutating action: **preview** (diff of what will change on the system) → **apply** →
  **verify** (re-read real state; show pass/fail).

### Pages
1. **Dashboard** — tunnels with health level, throughput sparkline, uptime, last failure reason.
2. **Tunnel detail** — config, health levels L0–L3, counters, stream list (for `tls-rev`), live
   log, events timeline.
3. **New tunnel** — wizard: role → method → port/hopping → forwards → preview → apply → link.
4. **Pair** — paste a `zb://` link.
5. **Forwards** — per-forward stats, balancing, caps.
6. **Diagnostics** — §6 tools, soak tests.
7. **Settings** — password, panel port/path/TLS, Telegram, backup/restore, update.

---

## 9. Storage and files

```
/usr/local/bin/zeroban
/etc/zeroban/zeroban.db          # SQLite: tunnels, forwards, settings, events, soak results
/etc/zeroban/panel.crt|key
/var/lib/zeroban/                # runtime state
/etc/systemd/system/zeroban.service
/etc/systemd/system/zeroban-engine@.service
```

Engines read their config from the DB (read-only) at start; the agent restarts an engine
only when its config changed.

---

## 10. Install and release

- GitHub Actions builds `linux/amd64` and `linux/arm64` static binaries, a `SHA256SUMS`, and an
  offline bundle (`zeroban-<ver>-<arch>.tar.gz` with the installer).
- `install.sh`: downloads the release, verifies the checksum, installs units, generates the
  panel password/port/path/cert, prints them once. Works offline from the bundle.
- `zeroban update` replaces the binary atomically and restarts services; keeps the previous
  binary for rollback.

---

## 11. Phases

| Phase | Content |
|---|---|
| **0** | Repo skeleton, config/DB, CLI, logging, systemd units, CI, release pipeline |
| **1** | TUN, `udp-aead` (no hopping), `tls-rev` with pool + liveness, engine service, pairing, forwards (snat + preserve-ip) |
| **2** | Health L0–L3, counters, reconciler, diagnostics (MTU, traceroute, TCP check, clock skew, ban detector, rule check) |
| **3** | Web panel (all pages above) |
| **4** | Stream rotation, port hopping, decoy, failover, address list, soak test, Telegram alerts, backup/restore |
| **5** | WireGuard, inner kernel encapsulations, more profiles, FEC, Prometheus, 2FA |

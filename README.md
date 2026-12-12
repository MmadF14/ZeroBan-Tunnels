# ZeroBan-Tunnels

<p align="center">
  <a href="https://github.com/MmadF14/ZeroBan-Tunnels/releases/latest"><img src="https://img.shields.io/github/v/release/MmadF14/ZeroBan-Tunnels?style=flat-square&color=10b981" alt="Release"></a>
  <a href="https://github.com/MmadF14/ZeroBan-Tunnels/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/MmadF14/ZeroBan-Tunnels/ci.yml?style=flat-square" alt="CI"></a>
  <img src="https://img.shields.io/badge/Go-1.24%2B-00ADD8?style=flat-square&logo=go" alt="Go 1.24+">
  <img src="https://img.shields.io/badge/Platform-Linux%20amd64%20%7C%20arm64-slate?style=flat-square&logo=linux" alt="Linux amd64/arm64">
</p>

<p align="center">
  <strong>Self-hosted, anti-DPI, resilience-first tunnel panel for linking Iran &harr; Kharej servers.</strong><br/>
  <em>پنل تانل خودمیزبان، ضد فیلترینگ (Anti-DPI) و خودترمیم برای اتصال پایدار سرور ایران به خارج</em>
</p>

---

## Overview

**ZeroBan-Tunnels** (`zeroban`) is a single static Go binary (`CGO_ENABLED=0`) that bundles the web panel, REST API, control agent, health/diagnostics engine, and per-tunnel data-plane engines. Each server runs its own isolated panel; two servers pair in seconds with a single `zb://` link.

Primary use case: carrying VPN-service traffic (Xray / 3x-ui, WireGuard, AmneziaWG) and low-latency game/VoIP relay traffic from Iran to Kharej while preserving real client IPs and surviving aggressive DPI filtering.

### Key Capabilities
- **Encrypted & Anti-DPI Carriers**:
  - `udp-aead`: AES-256-GCM / ChaCha20-Poly1305 with `plain`, `quic`, `dtls`, and `dns` framing profiles, port hopping (HMAC time-window with clock-skew guard), and **Adaptive Reed-Solomon FEC**.
  - `tls-rev`: Reverse TLS 1.3 with uTLS Chrome fingerprint, multiplexed stream pool, flow pinning, make-before-break stream rotation, and active-probe **decoy** proxy.
  - `ws-cdn`: WebSocket + TLS transport compatible with reverse proxies and CDNs.
  - `ss-aead`: Pure-entropy Shadowsocks-AEAD TCP transport.
  - `rathole`: Pre-warmed multiplexed channel pool with sub-second heartbeats and zero-stall failover.
  - **Kernel Tunnels**: `wireguard`, `amneziawg`, `gre`, `ipip`, `sit`, `6to4`, `vxlan`, `eoip`, `xfrm-ipsec`, and more.
- **Real Client IP Preservation**: `preserve-ip` mode via `nftables`/`iptables` DNAT + connmark/fwmark policy routing on Kharej (no IP spoofing, ever), plus optional `snat` and **multi-hop relay chaining**.
- **End-to-End Health & Auto-Recovery**:
  - 4-layer health checks (**L0** process, **L1** carrier, **L2** tunnel ICMP+TCP, **L3** forwarded service) with hysteresis.
  - **Reconciler** detects and fixes drifted interfaces, routes, or firewall rules every 30s.
  - **Failover & Auto-Pilot**: automatic switch to backup method/port or spare Iran IP on outage or sustained quality degradation, with hourly primary retry.
  - **Safe Config Sync**: push tunnel parameter updates to the paired peer over the authenticated control channel with automatic rollback if the link fails to recover.
- **Observability & Diagnostics**:
  - Real-time SSE log streaming, interactive traffic topology graph, historical metrics rollups (24h/7d charts), and Prometheus `/metrics`.
  - Built-in PMTU discovery, traceroute, clock-skew check, Kharej firewall **ban detector**, conntrack monitor, real bidirectional protocol **benchmark**, and multi-hour **soak test**.
- **Security & Bilingual Panel**:
  - Embedded React + Tailwind UI in **Persian (RTL, default)** and **English**.
  - Argon2id password hashing, HttpOnly/SameSite=Strict sessions, login rate-limiting, **Telegram 2FA (OTP)** & alerts (with peer relay fallback), HTTPS (self-signed or **ACME / Let's Encrypt**), random port & URL path prefix.

---

## Architecture

```
user ──▶ Iran public IP:port ──▶ [Iran: nftables/iptables DNAT] ──▶ zb-<name> TUN (10.88.N.1)
                                                                          │  encrypted carrier
                                                                          ▼
                                               [Kharej: zb-<name> TUN (10.88.N.2)] ──▶ Xray / 3x-ui / Game Server
```

| Process | Systemd Unit | Role |
|---|---|---|
| `zeroban serve` | `zeroban.service` | Web panel, HTTPS API, control agent (reconciler, health, failover, alerts, metrics) |
| `zeroban engine <name>` | `zeroban-engine@<name>.service` | Isolated data plane for a single tunnel (TUN &harr; carrier) |
| `zeroban <cli>` | interactive | Pairing, status, logs, diagnostics, backup/restore, self-update |

---

## Quick Install (Linux amd64 / arm64)

### Online Install
```bash
curl -fsSL https://raw.githubusercontent.com/MmadF14/ZeroBan-Tunnels/main/deploy/install.sh | sudo bash
```

### Offline Install (from release bundle)
```bash
sudo bash install.sh --bundle zeroban-1.0.0-amd64.tar.gz --sums SHA256SUMS
```

### Carrier Comparison

| Carrier | Transport | Best For | Key Anti-DPI Features |
|---|---|---|---|
| `udp-aead` / `rudp-fec` / `kcp-fec` | UDP | Gaming, VoIP, low-latency | QUIC/DTLS/DNS framing, port hopping, Adaptive Reed-Solomon FEC |
| `tls-rev` | TCP (TLS 1.3) | General VPN (Xray / 3x-ui) | uTLS Chrome fingerprint, stream pool & rotation, decoy web proxy |
| `ws-cdn` / `nginx-ws-decoy` | WebSocket + TLS | CDN / Reverse proxy | HTTP Upgrade + SNI camouflage + decoy fallback |
| `ss-aead` | TCP | Active-probe networks | Pure-entropy Shadowsocks-AEAD chunk framing |
| `rathole` / `rathole-noise` | TCP / Noise | High-throughput multi-user | Pre-warmed multiplexed pool, sub-second heartbeats |
| `amneziawg` / `wireguard` / `gre` | Kernel L3/L2 | Direct datacenter links | Zero userspace copy, AmneziaWG junk/header obfuscation |

On first install, the installer automatically sets up systemd units, generates a random high port, random URL prefix, self-signed TLS certificate, and admin password, and prints them once.

---

## CLI Reference

```bash
zeroban serve                  # Run the web panel and control agent
zeroban engine <name>          # Run the data plane for one tunnel
zeroban pair <zb://...>        # Pair this Kharej server with a zb:// link
zeroban status                 # Show tunnels, enabled state, traffic, and service status
zeroban logs [tunnel] [-n 50]  # View recent journald logs for panel or a tunnel engine
zeroban restart [tunnel]       # Restart the panel or a specific tunnel engine service
zeroban diag                   # Run local diagnostics (tunnels, conntrack, firewall rules)
zeroban update [--version tag] # Atomically update binary from GitHub Releases (with rollback)
zeroban backup [file.tar.gz]   # Backup SQLite DB and TLS certificates
zeroban restore <file.tar.gz>  # Restore from a backup archive
zeroban password [newpass]     # Set or reset the panel admin password
zeroban version                # Print build version
```

---

## Building & Testing

Requires Go 1.24+ and Node.js 20+.

```bash
make build       # Build embedded React UI + static Linux binary
make test        # Run all Go unit tests
sudo make netns-test  # Run Linux network-namespace integration tests (requires root)
make lint        # go vet, gofmt, staticcheck, shellcheck, eslint, tsc
```

---

<div dir="rtl">

## راهنمای سریع فارسی

**ZeroBan-Tunnels** یک ابزار تانل تک‌باینری با زبان Go و پنل وب دوزبانه (فارسی RTL و انگلیسی) برای اتصال پایدار و ضد فیلترینگ سرور ایران به سرور خارج است.

### ویژگی‌های کلیدی
- **حفظ IP واقعی کاربر (Preserve-IP):** بدون نیاز به IP Spoofing و با استفاده از Policy Routing، سرویس‌های مقصد (مثل 3x-ui و محدودیت IP) آی‌پی واقعی کاربر را می‌بینند.
- **کریرهای مقاوم در برابر DPI:** شامل `udp-aead` (با پروفایل‌های QUIC/DTLS/DNS، پورت‌هاپینگ و FEC تطبیقی)، `tls-rev` (با uTLS و سایت فیک/Decoy)، `ws-cdn`، `ss-aead`، `rathole` و تانل‌های کرنل (`WireGuard`، `AmneziaWG`، `GRE` و ...).
- **مانیتورینگ ۴ لایه و خودترمیمی:** بررسی سلامت از سطح سرویس systemd تا پورت مقصد؛ در صورت اختلال یا افت کیفیت، سیستم به‌صورت خودکار روی پروتکل یا IP پشتیبان سوییچ می‌کند.
- **پنل امن و کامل:** احراز هویت دو مرحله‌ای تلگرام (2FA)، گواهی SSL خودکار (Let's Encrypt)، نمودار تاریخچه مصرف و پینگ، بنچمارک واقعی پروتکل‌ها، لاگ زنده و خروجی Prometheus (`/metrics`).

### نصب سریع روی سرور ایران و خارج
```bash
curl -fsSL https://raw.githubusercontent.com/MmadF14/ZeroBan-Tunnels/main/deploy/install.sh | sudo bash
```
پس از نصب، روی سرور **ایران** وارد پنل شوید، تانل جدید بسازید و لینک `zb://...` را در پنل سرور **خارج** (بخش Pair) وارد کنید.

</div>

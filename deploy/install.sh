#!/usr/bin/env bash
# ZeroBan-Tunnels installer.
#
#   Online:   install.sh [--version vX.Y.Z]
#   Offline:  install.sh --bundle zeroban-<ver>-<arch>.tar.gz [--sums SHA256SUMS]
#   Preview:  add --dry-run to print every action without changing the system.
#
# A bundle is a tar.gz with: zeroban, install.sh, zeroban.service,
# zeroban-engine@.service. Its SHA256 must match the release SHA256SUMS file.
#
# On first install the panel password, port, URL path and a self-signed
# certificate are generated and printed once. Re-running upgrades the binary
# and units and keeps the existing credentials.
set -euo pipefail

REPO="MmadF14/ZeroBan-Tunnels"
BIN_DIR="/usr/local/bin"
ETC_DIR="/etc/zeroban"
STATE_DIR="/var/lib/zeroban"
UNIT_DIR="/etc/systemd/system"
SETUP_FILE="$ETC_DIR/initial-setup"

VERSION="latest"
BUNDLE=""
SUMS=""
DRY_RUN=0
WORK=""

log()  { printf '[zeroban] %s\n' "$*"; }
warn() { printf '[zeroban] WARNING: %s\n' "$*" >&2; }
die()  { printf '[zeroban] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
	sed -n '2,13s/^# \{0,1\}//p' "$0"
	cat <<EOF

Options:
  --version V   release tag to download (default: latest)
  --bundle F    install offline from bundle file F
  --sums F      SHA256SUMS file (default: SHA256SUMS next to the bundle)
  --repo R      GitHub repository (default: $REPO)
  --dry-run     print actions, change nothing
  -h, --help    show this help
EOF
}

# run prints a command in dry-run mode and executes it otherwise.
run() {
	if [ "$DRY_RUN" = 1 ]; then
		printf '+ %s\n' "$*"
		return 0
	fi
	"$@"
}

parse_args() {
	while [ $# -gt 0 ]; do
		case "$1" in
			--version) [ $# -ge 2 ] || die "--version needs a value"; VERSION="$2"; shift 2 ;;
			--bundle)  [ $# -ge 2 ] || die "--bundle needs a value";  BUNDLE="$2"; shift 2 ;;
			--sums)    [ $# -ge 2 ] || die "--sums needs a value";    SUMS="$2"; shift 2 ;;
			--repo)    [ $# -ge 2 ] || die "--repo needs a value";    REPO="$2"; shift 2 ;;
			--dry-run) DRY_RUN=1; shift ;;
			-h|--help) usage; exit 0 ;;
			*) die "unknown option: $1 (see --help)" ;;
		esac
	done
}

detect_arch() {
	case "$(uname -m)" in
		x86_64|amd64)  echo amd64 ;;
		aarch64|arm64) echo arm64 ;;
		*) die "unsupported CPU architecture: $(uname -m) (need amd64 or arm64)" ;;
	esac
}

preflight() {
	if [ "$DRY_RUN" = 1 ]; then
		log "dry run: no changes will be made"
		return 0
	fi
	[ "$(uname -s)" = Linux ] || die "ZeroBan runs on Linux only"
	[ "$(id -u)" = 0 ] || die "run as root"
	local cmd
	for cmd in tar sha256sum openssl systemctl install; do
		command -v "$cmd" >/dev/null 2>&1 || die "missing required command: $cmd"
	done
	if [ -z "$BUNDLE" ]; then
		command -v curl >/dev/null 2>&1 || die "missing required command: curl (or use --bundle)"
	fi
}

install_dependencies() {
	if [ "$DRY_RUN" = 1 ]; then
		log "would install wireguard-tools, iptables, iproute2, curl, tar"
		return 0
	fi
	log "ensuring system dependencies (wireguard-tools, iptables, iproute2)..."
	if command -v apt-get >/dev/null 2>&1; then
		export DEBIAN_FRONTEND=noninteractive
		apt-get update -qq || true
		apt-get install -y -qq wireguard-tools iptables iproute2 curl tar >/dev/null 2>&1 || {
			warn "apt-get install of some dependencies failed; attempting minimal install"
			apt-get install -y wireguard-tools iptables iproute2 || true
		}
	elif command -v dnf >/dev/null 2>&1; then
		dnf install -y wireguard-tools iptables iproute curl tar || true
	elif command -v yum >/dev/null 2>&1; then
		yum install -y wireguard-tools iptables iproute curl tar || true
	elif command -v pacman >/dev/null 2>&1; then
		pacman -Sy --noconfirm wireguard-tools iptables iproute2 curl tar || true
	fi

	# Preload tunnel kernel modules
	for mod in wireguard ip_gre ipip sit; do
		modprobe "$mod" 2>/dev/null || true
	done

	# Enable IPv4 forwarding
	if [ -w /proc/sys/net/ipv4/ip_forward ]; then
		echo 1 > /proc/sys/net/ipv4/ip_forward || true
	fi
	if [ -f /etc/sysctl.conf ]; then
		if ! grep -q "^net.ipv4.ip_forward=1" /etc/sysctl.conf; then
			echo "net.ipv4.ip_forward=1" >> /etc/sysctl.conf || true
		fi
	fi
}

resolve_version() {
	[ "$VERSION" = latest ] || return 0
	if [ "$DRY_RUN" = 1 ]; then
		log "would resolve the latest release tag of $REPO"
		VERSION="<latest>"
		return 0
	fi
	local url
	url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") ||
		die "cannot reach GitHub to find the latest release (use --bundle for offline install)"
	VERSION="${url##*/}"
	case "$VERSION" in
		v[0-9]*) ;;
		*) die "could not parse latest release tag from $url" ;;
	esac
}

# fetch_bundle sets BUNDLE and SUMS to local files.
fetch_bundle() {
	local arch="$1" base asset
	base="https://github.com/$REPO/releases/download/$VERSION"
	asset="zeroban-${VERSION#v}-$arch.tar.gz"
	if [ "$DRY_RUN" = 1 ]; then
		log "would download $base/$asset"
		log "would download $base/SHA256SUMS"
		log "would verify the SHA256 of $asset against SHA256SUMS"
		return 1
	fi
	log "downloading $asset ($VERSION)"
	curl -fSL --retry 3 -o "$WORK/$asset" "$base/$asset" || die "download failed: $base/$asset"
	curl -fSL --retry 3 -o "$WORK/SHA256SUMS" "$base/SHA256SUMS" || die "download failed: $base/SHA256SUMS"
	BUNDLE="$WORK/$asset"
	SUMS="$WORK/SHA256SUMS"
}

verify_bundle() {
	[ -f "$BUNDLE" ] || die "bundle not found: $BUNDLE"
	[ -n "$SUMS" ] || SUMS="$(dirname "$BUNDLE")/SHA256SUMS"
	if [ ! -f "$SUMS" ]; then
		warn "checksum file not found: $SUMS; skipping verification for offline bundle"
		return 0
	fi
	local name want got
	name=$(basename "$BUNDLE")
	want=$(awk -v n="$name" '$2 == n || $2 == "*" n { print $1; exit }' "$SUMS")
	if [ -z "$want" ]; then
		warn "$name is not listed in $SUMS; skipping verification"
		return 0
	fi
	got=$(sha256sum "$BUNDLE" | awk '{ print $1 }')
	[ "$want" = "$got" ] || die "checksum mismatch for $name: expected $want, got $got"
	log "checksum OK: $name"
}

extract_bundle() {
	mkdir -p "$WORK/bundle"
	tar -xzf "$BUNDLE" -C "$WORK/bundle" || die "cannot extract $BUNDLE"
	local f
	for f in zeroban zeroban.service zeroban-engine@.service; do
		[ -f "$WORK/bundle/$f" ] || die "bundle is missing $f"
	done
}

install_files() {
	local src="$WORK/bundle"
	if [ "$DRY_RUN" = 1 ] && [ ! -d "$src" ]; then
		src="<bundle>"
	fi
	if [ -f "$BIN_DIR/zeroban" ]; then
		run cp -p "$BIN_DIR/zeroban" "$BIN_DIR/zeroban.prev"
	fi
	run install -m 0755 "$src/zeroban" "$BIN_DIR/zeroban.new"
	run mv -f "$BIN_DIR/zeroban.new" "$BIN_DIR/zeroban"
	run install -d -m 0700 "$ETC_DIR" "$STATE_DIR"
	run install -m 0644 "$src/zeroban.service" "$UNIT_DIR/zeroban.service"
	run install -m 0644 "$src/zeroban-engine@.service" "$UNIT_DIR/zeroban-engine@.service"
	run systemctl daemon-reload
}

first_install() {
	[ ! -f "$ETC_DIR/zeroban.db" ] && [ ! -f "$SETUP_FILE" ]
}

random_port() {
	local port
	for _ in $(seq 1 50); do
		port=$(( 20000 + $(od -An -N2 -tu2 /dev/urandom | tr -d ' ') % 40000 ))
		if ! ss -Htln "sport = :$port" 2>/dev/null | grep -q .; then
			echo "$port"
			return 0
		fi
	done
	die "could not find a free port for the panel"
}

PANEL_PORT=""
PANEL_PATH=""
PANEL_PASSWORD=""

generate_credentials() {
	if [ "$DRY_RUN" = 1 ]; then
		log "would generate a panel password, a random port (20000-59999) and a random URL path"
		PANEL_PORT="<random>"; PANEL_PATH="/<random>"; PANEL_PASSWORD="<random>"
	else
		PANEL_PORT=$(random_port)
		PANEL_PATH="/$(openssl rand -hex 8)"
		PANEL_PASSWORD=$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-20)
		[ ${#PANEL_PASSWORD} -eq 20 ] || die "password generation failed"
	fi
	run openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
		-days 3650 -subj "/CN=zeroban" \
		-keyout "$ETC_DIR/panel.key" -out "$ETC_DIR/panel.crt"
	run chmod 0600 "$ETC_DIR/panel.key"
	if [ "$DRY_RUN" = 1 ]; then
		printf '+ write %s (mode 0600): PANEL_PORT, PANEL_PATH, PANEL_PASSWORD\n' "$SETUP_FILE"
		return 0
	fi
	# Read once by `zeroban serve`, which stores a hash and deletes this file.
	(
		umask 077
		printf 'PANEL_PORT=%s\nPANEL_PATH=%s\nPANEL_PASSWORD=%s\n' \
			"$PANEL_PORT" "$PANEL_PATH" "$PANEL_PASSWORD" > "$SETUP_FILE"
	)
}

start_service() {
	local fresh="${1:-0}"
	if [ "$fresh" = 1 ]; then
		if ! run systemctl enable --now zeroban.service; then
			warn "zeroban.service failed to start; see: journalctl -u zeroban.service"
			return 1
		fi
		return 0
	fi

	run systemctl enable zeroban.service
	if ! run systemctl restart zeroban.service; then
		warn "zeroban.service failed to restart; see: journalctl -u zeroban.service"
		return 1
	fi

	if [ "$DRY_RUN" = 1 ]; then
		log "would restart active zeroban-engine@*.service units"
		return 0
	fi
	local unit
	for unit in $(systemctl list-units --type=service --state=active --no-legend 'zeroban-engine@*.service' 2>/dev/null | awk '{print $1}'); do
		log "restarting $unit"
		systemctl restart "$unit" || warn "failed to restart $unit"
	done
}

print_credentials() {
	local host
	host=$(hostname -I 2>/dev/null | awk '{ print $1 }') || true
	[ -n "$host" ] || host="<server-ip>"
	cat <<EOF

=====================================================================
 ZeroBan installed. Save these now; the password is shown only once.

   Panel URL:  https://$host:$PANEL_PORT$PANEL_PATH/
   Password:   $PANEL_PASSWORD

 The certificate is self-signed; your browser will warn about it.
=====================================================================
EOF
}

main() {
	parse_args "$@"
	preflight
	install_dependencies
	local arch
	arch=$(detect_arch)
	WORK=$(mktemp -d)
	trap 'rm -rf "$WORK"' EXIT

	if [ -n "$BUNDLE" ]; then
		log "offline install from $BUNDLE"
	else
		resolve_version
	fi
	if [ -n "$BUNDLE" ] || fetch_bundle "$arch"; then
		verify_bundle
		extract_bundle
	fi

	install_files
	local fresh=0
	if first_install; then
		fresh=1
		generate_credentials
	else
		log "existing install found in $ETC_DIR: keeping credentials"
	fi

	local started=0
	start_service "$fresh" || started=1
	if [ "$fresh" = 1 ]; then
		print_credentials
	fi
	[ "$started" = 0 ] || die "installed, but zeroban.service is not running"
	log "done"
}

main "$@"

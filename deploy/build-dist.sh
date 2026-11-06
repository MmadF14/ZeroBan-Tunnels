#!/usr/bin/env bash
# Build release artifacts into dist/:
#   zeroban-linux-<arch>             static binaries
#   zeroban-<ver>-<arch>.tar.gz      offline bundles (binary, install.sh, units)
#   SHA256SUMS                       checksums of all of the above
#
# Usage: deploy/build-dist.sh <version>   (e.g. v1.2.3; run from the repo root)
set -euo pipefail

VERSION="${1:?usage: $0 <version>}"
BUNDLE_VERSION="${VERSION#v}"
ARCHES="${ARCHES:-amd64 arm64}"
DIST="dist"
GO="${GO:-go}"

die() { printf 'build-dist: %s\n' "$*" >&2; exit 1; }

if [ ! -f go.mod ] || [ ! -d deploy ]; then
	die "run from the repository root"
fi

rm -rf "$DIST"
mkdir -p "$DIST"

for arch in $ARCHES; do
	bin="$DIST/zeroban-linux-$arch"
	CGO_ENABLED=0 GOOS=linux GOARCH="$arch" "$GO" build -trimpath \
		-ldflags "-s -w -X main.version=$VERSION" -o "$bin" ./cmd/zeroban

	stage="$DIST/stage-$arch"
	mkdir -p "$stage"
	cp "$bin" "$stage/zeroban"
	cp deploy/install.sh deploy/zeroban.service deploy/zeroban-engine@.service "$stage/"
	chmod 0755 "$stage/zeroban" "$stage/install.sh"
	bundle="zeroban-$BUNDLE_VERSION-$arch.tar.gz"
	(cd "$stage" && tar --owner=0 --group=0 -czf "../$bundle" zeroban install.sh \
		zeroban.service zeroban-engine@.service)
	rm -rf "$stage"
	printf 'built %s and %s\n' "$bin" "$DIST/$bundle"
done

(cd "$DIST" && sha256sum zeroban-* > SHA256SUMS)
printf 'wrote %s/SHA256SUMS\n' "$DIST"

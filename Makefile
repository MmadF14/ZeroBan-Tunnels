GO      ?= go
ARCH    ?= amd64
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
BIN     := bin/zeroban-linux-$(ARCH)
LDFLAGS := -s -w -X main.version=$(VERSION)

export CGO_ENABLED := 0

.PHONY: build frontend binary dist test netns-test lint clean

build: frontend binary

# The frontend is added in task 3.2; until web/package.json exists this is a no-op.
frontend:
	@if [ -f web/package.json ]; then \
		cd web && npm ci && npm run build; \
	else \
		echo "frontend: web/package.json not found, skipping"; \
	fi

binary:
	GOOS=linux GOARCH=$(ARCH) $(GO) build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) ./cmd/zeroban
	@echo "built $(BIN) ($(VERSION))"

# Release artifacts for amd64 + arm64: binaries, offline bundles, SHA256SUMS.
dist: frontend
	GO=$(GO) deploy/build-dist.sh $(VERSION)

test:
	$(GO) test ./...

# Needs root: creates network namespaces.
netns-test:
	$(GO) test -tags netns -count=1 -v ./test/netns/...

lint:
	$(GO) vet ./...
	@out=$$(gofmt -l .); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi
	staticcheck ./...
	shellcheck deploy/*.sh
	@if [ -f web/package.json ]; then cd web && npx eslint . && npx tsc --noEmit; fi

clean:
	rm -rf bin dist

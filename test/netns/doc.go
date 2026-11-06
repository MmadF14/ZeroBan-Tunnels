// Package netns holds integration tests that run the real data plane in Linux
// network namespaces. They need root and the "netns" build tag:
//
//	sudo -E go test -tags netns -count=1 ./test/netns/...
package netns

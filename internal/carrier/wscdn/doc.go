// Package wscdn implements a WebSocket carrier designed for CDN traversal
// (Cloudflare, Arvan, etc.) and reverse proxy compatibility.
//
// It supports RFC 6455 framing with TLS 1.3/WSS or plain WS (behind an ingress
// proxy), directional AEAD encryption with anti-replay protection,
// active probing resistance with configurable HTTP decoy fallbacks,
// and make-before-break keepalive pings.
package wscdn

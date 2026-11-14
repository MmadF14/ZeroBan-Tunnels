// Package ssaead implements an obfuscated TCP transport inspired by Shadowsocks
// AEAD and Gost anti-DPI tunneling.
//
// Every stream begins with a random salt followed by encrypted length-payload
// chunks. The wire traffic has maximal entropy and no recognizable handshake or
// protocol headers, resisting deep packet inspection (DPI) and active probing.
package ssaead

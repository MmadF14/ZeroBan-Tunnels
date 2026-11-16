// Package rathole implements a high-performance multiplexed NAT-traversal carrier
// inspired by Rathole and RatholeEngine.
//
// It maintains a pool of pre-warmed, authenticated TCP channels with sub-second
// heartbeat monitoring and instant failover. When an ISP middlebox or firewall
// resets an individual TCP stream, surviving channels in the pool continue
// transmitting IP packets without stalling or dropping the tunnel.
package rathole

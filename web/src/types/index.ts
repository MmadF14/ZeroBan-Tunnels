export type Role = 'iran' | 'kharej';
export type Method =
  | 'rathole-noise'
  | 'rathole-tcp'
  | 'rathole-tls'
  | 'rathole-ws'
  | 'backhaul'
  | 'nginx-ws-decoy'
  | 'packet'
  | 'backpack'
  | 'rudp-fec'
  | 'kcp-fec'
  | 'gost-quic'
  | 'gost-grpc'
  | 'udp-aead'
  | 'tls-rev'
  | 'ws-cdn'
  | 'ss-aead'
  | 'rathole'
  | '6to4'
  | '6to4-gre'
  | 'sit'
  | 'ipip'
  | 'gre'
  | 'ip6gre'
  | 'ipip6'
  | 'ip6ip6'
  | 'wireguard'
  | 'amneziawg'
  | 'xfrm-ipsec'
  | 'fou-gre'
  | 'gue-ipip'
  | 'ecmp-lanes'
  | 'eoip'
  | 'gretap'
  | 'ip6gretap'
  | 'vxlan';
export type Proto = 'tcp' | 'udp';
export type ForwardMode = 'preserve-ip' | 'snat';

export interface Tunnel {
  id: number;
  name: string;
  role: Role;
  method: Method;
  iran_addr: string;
  remote_ip?: string;
  port: number;
  secret: string;
  sni?: string;
  profile?: string;
  subnet: string;
  mtu: number;
  enabled: boolean;
  backup_method?: Method;
  backup_port?: number;
  active_mode?: string;
  active_addr?: string;
  decoy_addr?: string;
  awg_jc?: number;
  awg_jmin?: number;
  awg_jmax?: number;
  awg_s1?: number;
  awg_s2?: number;
  awg_h1?: number;
  awg_h2?: number;
  awg_h3?: number;
  awg_h4?: number;
  fec_enabled?: boolean;
  fec_data?: number;
  fec_parity?: number;
  fec_timeout_ms?: number;
  fec_adaptive?: boolean;
  entropy_mode?: string;
  auto_restart?: number;
  forward_ports?: string;
  rx_bytes?: number;
  tx_bytes?: number;
  created_at: string;
  updated_at: string;
}

export interface Forward {
  id: number;
  tunnel_id: number;
  proto: Proto;
  public_port: number;
  dest_port: number;
  target_addr?: string;
  target_port?: number;
  mode: ForwardMode;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface CheckPortResponse {
  available: boolean;
  in_use?: boolean;
  reason?: string;
  message?: string;
  port: number;
}

export interface TunnelHealth {
  tunnel_id: number;
  name: string;
  role: Role;
  enabled: boolean;
  l0: boolean; // process
  l1: boolean; // carrier
  l2: boolean; // tunnel IP + agent port
  l3: boolean; // forwarded service
  healthy: boolean;
}

export interface SystemEvent {
  id: number;
  tunnel_id?: number;
  at: string;
  level: 'info' | 'warn' | 'error';
  kind: string;
  message: string;
}

export interface PreviewResponse {
  action: string;
  description: string;
  changes: string[];
}

export interface ApplyResponse {
  success: boolean;
  message: string;
}

export interface VerifyResponse {
  passed: boolean;
  drift: boolean;
  details: string[];
}

export interface PMTUResult {
  target: string;
  mtu: number;
}

export interface TCPResult {
  target: string;
  success: boolean;
  latency: number;
  error?: string;
}

export interface TracerouteHop {
  ttl: number;
  host: string;
  latency: number;
  reached: boolean;
}

export interface ClockSkewResult {
  skew: number; // nanoseconds
  local_time: string;
  peer_time: string;
}

export interface BanReport {
  banned: boolean;
  reason?: string;
  matched_rules?: string[];
}

export interface ConntrackStats {
  count: number;
  max: number;
  usage_percent: number;
  per_forward?: Record<number, number>;
}

export interface SoakResult {
  id: number;
  method: Method;
  port: number;
  started_at: string;
  ended_at?: string;
  death_reason?: string;
  notes?: string;
  is_active?: boolean;
}

export interface StartSoakRequest {
  method: Method;
  target_host: string;
  port: number;
  duration_sec: number;
  probe_interval_sec?: number;
  notes?: string;
}

export interface LoginResponse {
  requires_2fa: boolean;
  challenge_id?: string;
  token?: string;
  username?: string;
}

export interface LogEntry {
  id?: number;
  time: string;
  level: string;
  message: string;
  attrs?: Record<string, any>;
}

export interface BenchmarkProtocolResult {
  method: string;
  direction: 'direct' | 'reverse';
  name: string;
  status: 'passed' | 'failed' | 'degraded' | 'blocked';
  latency_ms: number;
  jitter_ms: number;
  loss_percent: number;
  speed_mbps: number;
  grade: string;
  recommendation: string;
  detail?: string;
}

export interface BenchmarkReport {
  iran_addr: string;
  kharej_addr?: string;
  started_at: string;
  duration_ms: number;
  best_method: string;
  best_direction: string;
  results: BenchmarkProtocolResult[];
}


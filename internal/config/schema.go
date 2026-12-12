package config

// Migrations is the ordered list of schema migrations. Migration i (0-based)
// brings the database to schema version i+1, recorded in PRAGMA user_version.
// Never edit a released migration; append a new one instead.
var Migrations = []string{
	// 1: initial schema.
	`
CREATE TABLE settings (
	key        TEXT PRIMARY KEY,
	value      TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE tunnels (
	id         INTEGER PRIMARY KEY,
	name       TEXT NOT NULL UNIQUE,
	role       TEXT NOT NULL CHECK (role IN ('iran', 'kharej')),
	method     TEXT NOT NULL CHECK (method IN ('udp-aead', 'tls-rev', 'ws-cdn', 'ss-aead', 'rathole')),
	iran_addr  TEXT NOT NULL,
	port       INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
	secret     BLOB NOT NULL CHECK (length(secret) = 32),
	sni        TEXT NOT NULL DEFAULT '',
	profile    TEXT NOT NULL DEFAULT '',
	subnet     TEXT NOT NULL,
	mtu        INTEGER NOT NULL CHECK (mtu BETWEEN 576 AND 9000),
	enabled    INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE forwards (
	id          INTEGER PRIMARY KEY,
	tunnel_id   INTEGER NOT NULL REFERENCES tunnels(id) ON DELETE CASCADE,
	proto       TEXT NOT NULL CHECK (proto IN ('tcp', 'udp')),
	public_port INTEGER NOT NULL CHECK (public_port BETWEEN 1 AND 65535),
	dest_port   INTEGER NOT NULL CHECK (dest_port BETWEEN 1 AND 65535),
	mode        TEXT NOT NULL CHECK (mode IN ('preserve-ip', 'snat')),
	enabled     INTEGER NOT NULL DEFAULT 1,
	created_at  INTEGER NOT NULL,
	updated_at  INTEGER NOT NULL,
	UNIQUE (proto, public_port)
);
CREATE INDEX forwards_tunnel ON forwards(tunnel_id);

CREATE TABLE events (
	id        INTEGER PRIMARY KEY,
	tunnel_id INTEGER REFERENCES tunnels(id) ON DELETE SET NULL,
	at        INTEGER NOT NULL,
	level     TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
	kind      TEXT NOT NULL,
	message   TEXT NOT NULL
);
CREATE INDEX events_tunnel_at ON events(tunnel_id, at);
CREATE INDEX events_at ON events(at);

CREATE TABLE soak_results (
	id           INTEGER PRIMARY KEY,
	method       TEXT NOT NULL CHECK (method IN ('udp-aead', 'tls-rev', 'ws-cdn', 'ss-aead', 'rathole')),
	port         INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
	started_at   INTEGER NOT NULL,
	ended_at     INTEGER,
	death_reason TEXT NOT NULL DEFAULT '',
	notes        TEXT NOT NULL DEFAULT ''
);
CREATE INDEX soak_results_method ON soak_results(method, started_at);
`,
	// 2: failover backup method/port + spare addresses + active state
	`
ALTER TABLE tunnels ADD COLUMN backup_method TEXT NOT NULL DEFAULT '';
ALTER TABLE tunnels ADD COLUMN backup_port INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN spare_addrs TEXT NOT NULL DEFAULT '';
ALTER TABLE tunnels ADD COLUMN active_mode TEXT NOT NULL DEFAULT 'primary';
ALTER TABLE tunnels ADD COLUMN active_addr TEXT NOT NULL DEFAULT '';
`,
	// 3: multi-hop relay chaining (target_addr/target_port on forwards)
	`
ALTER TABLE forwards ADD COLUMN target_addr TEXT NOT NULL DEFAULT '';
ALTER TABLE forwards ADD COLUMN target_port INTEGER NOT NULL DEFAULT 0;
`,
	// 4: expand tunnel methods (remove method check constraints)
	`
PRAGMA defer_foreign_keys = ON;

CREATE TABLE tunnels_new (
	id            INTEGER PRIMARY KEY,
	name          TEXT NOT NULL UNIQUE,
	role          TEXT NOT NULL CHECK (role IN ('iran', 'kharej')),
	method        TEXT NOT NULL,
	iran_addr     TEXT NOT NULL,
	port          INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
	secret        BLOB NOT NULL,
	sni           TEXT NOT NULL DEFAULT '',
	profile       TEXT NOT NULL DEFAULT '',
	subnet        TEXT NOT NULL,
	mtu           INTEGER NOT NULL CHECK (mtu BETWEEN 576 AND 9000),
	enabled       INTEGER NOT NULL DEFAULT 1,
	created_at    INTEGER NOT NULL,
	updated_at    INTEGER NOT NULL,
	backup_method TEXT NOT NULL DEFAULT '',
	backup_port   INTEGER NOT NULL DEFAULT 0,
	spare_addrs   TEXT NOT NULL DEFAULT '',
	active_mode   TEXT NOT NULL DEFAULT 'primary',
	active_addr   TEXT NOT NULL DEFAULT ''
);

INSERT INTO tunnels_new SELECT id, name, role, method, iran_addr, port, secret, sni, profile, subnet, mtu, enabled, created_at, updated_at, backup_method, backup_port, spare_addrs, active_mode, active_addr FROM tunnels;

DROP TABLE tunnels;

ALTER TABLE tunnels_new RENAME TO tunnels;

CREATE TABLE soak_results_new (
	id           INTEGER PRIMARY KEY,
	method       TEXT NOT NULL,
	port         INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
	started_at   INTEGER NOT NULL,
	ended_at     INTEGER,
	death_reason TEXT NOT NULL DEFAULT '',
	notes        TEXT NOT NULL DEFAULT ''
);

INSERT INTO soak_results_new SELECT id, method, port, started_at, ended_at, death_reason, notes FROM soak_results;

DROP TABLE soak_results;

ALTER TABLE soak_results_new RENAME TO soak_results;

CREATE INDEX soak_results_method ON soak_results(method, started_at);
`,
	// 5: active probing defense & camouflage decoy address
	`
ALTER TABLE tunnels ADD COLUMN decoy_addr TEXT NOT NULL DEFAULT '';
`,
	// 6: AmneziaWG obfuscation parameters
	`
ALTER TABLE tunnels ADD COLUMN awg_jc INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_jmin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_jmax INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_s1 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_s2 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_h1 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_h2 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_h3 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN awg_h4 INTEGER NOT NULL DEFAULT 0;
`,
	// 7: FEC & Entropy Engine for gaming and packet loss recovery
	`
ALTER TABLE tunnels ADD COLUMN fec_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN fec_data INTEGER NOT NULL DEFAULT 10;
ALTER TABLE tunnels ADD COLUMN fec_parity INTEGER NOT NULL DEFAULT 3;
ALTER TABLE tunnels ADD COLUMN fec_timeout_ms INTEGER NOT NULL DEFAULT 10;
ALTER TABLE tunnels ADD COLUMN fec_adaptive INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tunnels ADD COLUMN entropy_mode TEXT NOT NULL DEFAULT '';
`,
	// 8: auto-restart interval (minutes) + cumulative traffic stats (rx_bytes, tx_bytes)
	`
ALTER TABLE tunnels ADD COLUMN auto_restart INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN rx_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN tx_bytes INTEGER NOT NULL DEFAULT 0;
`,
	// 9: persistent interface counter baseline (iface_index, iface_rx, iface_tx) so restarts never reset traffic
	`
ALTER TABLE tunnels ADD COLUMN iface_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN iface_rx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tunnels ADD COLUMN iface_tx INTEGER NOT NULL DEFAULT 0;
`,
	// 10: historical per-tunnel metrics (traffic, RTT, loss, uptime) for 24h/7d charts
	`
CREATE TABLE tunnel_metrics (
	id         INTEGER PRIMARY KEY,
	tunnel_id  INTEGER NOT NULL REFERENCES tunnels(id) ON DELETE CASCADE,
	at         INTEGER NOT NULL,
	rx_bytes   INTEGER NOT NULL DEFAULT 0,
	tx_bytes   INTEGER NOT NULL DEFAULT 0,
	rtt_ms     REAL NOT NULL DEFAULT 0,
	loss_pct   REAL NOT NULL DEFAULT 0,
	up         INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX tunnel_metrics_tid_at ON tunnel_metrics(tunnel_id, at);
`,
}

// SchemaVersion is the schema version this binary expects.
func SchemaVersion() int { return len(Migrations) }

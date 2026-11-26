CREATE TABLE IF NOT EXISTS app_users (
  id UUID PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY,
  device_code TEXT UNIQUE NOT NULL,
  name TEXT,
  site TEXT,
  status TEXT NOT NULL DEFAULT 'unknown',
  last_seen TIMESTAMPTZ,
  asps_version TEXT,
  agent_version TEXT,
  cpu_usage REAL,
  ram_total BIGINT,
  ram_used BIGINT,
  ram_free BIGINT,
  cpu_temperature REAL,
  disk_total BIGINT,
  disk_used BIGINT,
  disk_free BIGINT,
  disk_usage REAL,
  uptime_seconds BIGINT,
  sensor_count INTEGER,
  active_sensor_count INTEGER,
  faulty_sensor_count INTEGER,
  controller_count INTEGER,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  agent_token_hash TEXT,
  agent_token_revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
CREATE INDEX IF NOT EXISTS idx_devices_last_seen ON devices(last_seen);

CREATE TABLE IF NOT EXISTS device_metrics (
  id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  cpu_usage REAL,
  ram_total BIGINT,
  ram_used BIGINT,
  ram_free BIGINT,
  cpu_temperature REAL,
  disk_total BIGINT,
  disk_used BIGINT,
  disk_free BIGINT,
  disk_usage REAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_device_metrics_device_created ON device_metrics(device_id, created_at DESC);

CREATE TABLE IF NOT EXISTS device_events (
  id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  event_uid TEXT NOT NULL,
  event_sequence BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  message TEXT NOT NULL,
  payload JSONB,
  event_time TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(device_id, event_uid)
);
CREATE INDEX IF NOT EXISTS idx_device_events_device_sequence ON device_events(device_id, event_sequence);
CREATE INDEX IF NOT EXISTS idx_device_events_device_time ON device_events(device_id, event_time DESC);

CREATE TABLE IF NOT EXISTS device_errors (
  id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  error_uid TEXT NOT NULL,
  error_sequence BIGINT NOT NULL,
  error_type TEXT NOT NULL,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  payload JSONB,
  event_time TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(device_id, error_uid)
);
CREATE INDEX IF NOT EXISTS idx_device_errors_device_sequence ON device_errors(device_id, error_sequence);
CREATE INDEX IF NOT EXISTS idx_device_errors_device_time ON device_errors(device_id, event_time DESC);

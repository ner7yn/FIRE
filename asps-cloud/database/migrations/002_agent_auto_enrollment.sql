ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS enrollment_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS enrollment_requested_at TIMESTAMPTZ;

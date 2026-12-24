CREATE TABLE IF NOT EXISTS sync_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL, platform text NOT NULL,
 token_hash text UNIQUE NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz,
 revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS sync_devices_owner_idx ON sync_devices(owner_id);

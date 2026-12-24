ALTER TABLE connect_conversations
 ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'direct'
 CHECK (kind IN ('direct','group')),
 ADD COLUMN IF NOT EXISTS title text;
CREATE INDEX IF NOT EXISTS connect_conversations_kind_idx
 ON connect_conversations(kind,updated_at DESC);

CREATE TABLE IF NOT EXISTS connect_devices (
 device_id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 48),
 public_jwk jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 CONSTRAINT connect_devices_public_jwk_shape CHECK (
  public_jwk->>'kty'='EC' AND public_jwk->>'crv'='P-256'
  AND public_jwk ? 'x' AND public_jwk ? 'y' AND NOT (public_jwk ? 'd')
 )
);
CREATE INDEX IF NOT EXISTS connect_devices_user_active_idx
 ON connect_devices(user_id,created_at) WHERE revoked_at IS NULL;

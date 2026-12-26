CREATE TABLE IF NOT EXISTS admin_feature_toggles (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  enabled boolean NOT NULL DEFAULT false,
  tier text NOT NULL DEFAULT 'premium' CHECK (tier IN ('free','premium','enterprise')),
  description text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS file_integrity_findings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_id uuid,
  owner_id uuid,
  finding text NOT NULL,
  detail text NOT NULL DEFAULT '',
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS file_integrity_open ON file_integrity_findings(detected_at DESC) WHERE resolved_at IS NULL;
CREATE TABLE IF NOT EXISTS developer_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  key_hash text NOT NULL UNIQUE,
  key_prefix text NOT NULL,
  scopes text[] NOT NULL DEFAULT ARRAY['files:read']::text[],
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS developer_api_keys_owner ON developer_api_keys(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS third_party_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(length(provider) BETWEEN 2 AND 80),
  display_name text NOT NULL CHECK(length(display_name) BETWEEN 2 AND 100),
  status text NOT NULL DEFAULT 'disconnected' CHECK(status IN ('connected','disconnected','error')),
  scopes text[] NOT NULL DEFAULT '{}',
  secret_ciphertext text,
  connected_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,provider)
);
CREATE TABLE IF NOT EXISTS enterprise_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
  policy jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,name)
);

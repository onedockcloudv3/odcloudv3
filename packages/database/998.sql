CREATE TABLE IF NOT EXISTS convert_preferences (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 presets jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE IF NOT EXISTS convert_activity (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 source text NOT NULL, target text NOT NULL,
 input_bytes bigint NOT NULL, output_bytes bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX IF NOT EXISTS convert_activity_recent ON convert_activity(owner_id,created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS convert_monthly (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 month date NOT NULL,
 completed bigint NOT NULL DEFAULT 0, input_bytes bigint NOT NULL DEFAULT 0, output_bytes bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(owner_id,month)
);

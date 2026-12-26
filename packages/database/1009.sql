CREATE TABLE IF NOT EXISTS sign_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=300),
 message text NOT NULL DEFAULT '' CHECK(length(message)<=2000),
 signing_mode text NOT NULL DEFAULT 'parallel' CHECK(signing_mode IN ('parallel','sequential')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sign_templates_owner_updated ON sign_templates(owner_id,updated_at DESC);

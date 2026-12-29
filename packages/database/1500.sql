CREATE TABLE IF NOT EXISTS pulsedeck_subscriptions (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 status text NOT NULL CHECK (status IN ('trialing','active','canceled','expired')),
 source text NOT NULL CHECK (source IN ('trial','admin','stripe')),
 started_at timestamptz NOT NULL DEFAULT now(),
 ends_at timestamptz,
 granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (ends_at IS NULL OR ends_at > started_at)
);
CREATE INDEX IF NOT EXISTS pulsedeck_subscriptions_status_idx ON pulsedeck_subscriptions(status,ends_at);

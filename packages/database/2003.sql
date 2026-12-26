-- OneDock Life Complete subscription (all Life add-ons)
CREATE TABLE IF NOT EXISTS life_complete_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS life_complete_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_complete_subscriptions_owner_status ON life_complete_subscriptions(owner_id,status,valid_until);

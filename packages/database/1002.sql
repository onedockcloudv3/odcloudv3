CREATE TABLE IF NOT EXISTS pos_plus_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pos_plus_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text PRIMARY KEY,
 plan_key text NOT NULL CHECK(plan_key IN ('starter','professional','business')),
 billing_period text NOT NULL CHECK(billing_period IN ('monthly','annual')),
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pos_plus_subscriptions_owner_status
 ON pos_plus_subscriptions(owner_id,status,updated_at DESC);

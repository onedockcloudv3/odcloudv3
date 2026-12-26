CREATE TABLE IF NOT EXISTS drive_billing_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS drive_billing_subscriptions (
 stripe_id text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 plan_key text NOT NULL, status text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drive_billing_owner_idx ON drive_billing_subscriptions(owner_id);

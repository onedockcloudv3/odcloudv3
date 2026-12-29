CREATE TABLE IF NOT EXISTS pulsedeck_billing_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE pulsedeck_subscriptions ADD COLUMN IF NOT EXISTS stripe_subscription_id text UNIQUE;

CREATE TABLE vault_shield_customers(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,stripe_customer text UNIQUE NOT NULL);
CREATE TABLE vault_shield_subscriptions(owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,source_key text PRIMARY KEY,status text NOT NULL,valid_until timestamptz);
CREATE INDEX vault_shield_owner ON vault_shield_subscriptions(owner_id);

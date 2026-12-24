CREATE TABLE IF NOT EXISTS life_pets_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_pets_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_pets_subscriptions_owner ON life_pets_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_pets_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 encrypted_data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_pets_records_owner ON life_pets_records(owner_id,updated_at DESC);

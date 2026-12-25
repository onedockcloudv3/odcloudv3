CREATE TABLE IF NOT EXISTS life_estate_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_estate_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_estate_subscriptions_owner ON life_estate_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_motor_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_motor_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_motor_subscriptions_owner ON life_motor_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_finance_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_finance_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_finance_subscriptions_owner ON life_finance_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_travel_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_travel_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_travel_subscriptions_owner ON life_travel_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_heritage_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_heritage_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_heritage_subscriptions_owner ON life_heritage_subscriptions(owner_id,status,valid_until);
CREATE TABLE IF NOT EXISTS life_kitchen_customers (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 stripe_customer text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS life_kitchen_subscriptions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source_key text NOT NULL UNIQUE,
 status text NOT NULL,
 valid_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_kitchen_subscriptions_owner ON life_kitchen_subscriptions(owner_id,status,valid_until);

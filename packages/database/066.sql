CREATE TABLE IF NOT EXISTS central_subscription_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('family','business')), name text NOT NULL,
 seat_limit integer NOT NULL DEFAULT 1 CHECK(seat_limit BETWEEN 1 AND 1000),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','canceled')),
 stripe_subscription text UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS central_group_members (
 group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('member','admin')), joined_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(group_id,user_id)
);
CREATE TABLE IF NOT EXISTS central_group_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
 email text NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 UNIQUE(group_id,email)
);
CREATE TABLE IF NOT EXISTS central_gift_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchaser_id uuid REFERENCES users(id) ON DELETE SET NULL,
 recipient_id uuid REFERENCES users(id) ON DELETE SET NULL, recipient_email text NOT NULL,
 duration_months integer NOT NULL CHECK(duration_months IN (1,3,6,12)),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','paid','redeemed','refunded','expired')),
 stripe_payment text UNIQUE, redeemed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

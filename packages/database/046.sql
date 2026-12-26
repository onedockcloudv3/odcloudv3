CREATE TABLE photos_subscriptions (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 plan_id text NOT NULL DEFAULT 'standard' CHECK(plan_id IN ('standard','premium')),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','trialing','canceled','past_due','incomplete')),
 stripe_subscription text UNIQUE,
 updated_at timestamptz NOT NULL DEFAULT now()
);

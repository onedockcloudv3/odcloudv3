CREATE TABLE office_plans(id text PRIMARY KEY, monthly_pence integer NOT NULL CHECK(monthly_pence>=0));
INSERT INTO office_plans VALUES ('standard',0),('premium',399);
CREATE TABLE office_subscriptions(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, plan_id text NOT NULL REFERENCES office_plans(id), status text NOT NULL CHECK(status IN ('active','trialing','canceled','past_due','incomplete')), updated_at timestamptz NOT NULL DEFAULT now(), stripe_subscription text UNIQUE);

ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS monthly_minor integer CHECK(monthly_minor>=0);
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS annual_minor integer CHECK(annual_minor>=0);
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE central_subscription_plans ADD COLUMN IF NOT EXISTS draft boolean NOT NULL DEFAULT false;

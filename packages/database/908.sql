CREATE TABLE photos_billing_customers(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,stripe_customer text UNIQUE NOT NULL);
ALTER TABLE billing_stripe_events DROP CONSTRAINT billing_stripe_events_service_check;
ALTER TABLE billing_stripe_events ADD CHECK(service IN ('drive','office','photos'));
ALTER TABLE photos_subscriptions ADD COLUMN billing_period text CHECK(billing_period IN ('monthly','annual'));

CREATE TABLE IF NOT EXISTS central_stripe_events(event_id text PRIMARY KEY,received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS central_bundle_customers(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,stripe_customer text NOT NULL UNIQUE);

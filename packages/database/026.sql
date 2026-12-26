CREATE TABLE office_billing_customers(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, stripe_customer text UNIQUE NOT NULL);
CREATE TABLE office_checkout_sessions(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, stripe_session text UNIQUE NOT NULL, expires_at timestamptz NOT NULL);

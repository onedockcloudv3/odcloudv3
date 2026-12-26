CREATE TABLE IF NOT EXISTS life_integration_settings(
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 encrypted_data text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS life_bank_connections(
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 state_hash text,
 status text NOT NULL DEFAULT 'not_connected' CHECK(status IN ('not_connected','pending','connected','error')),
 encrypted_tokens text,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS life_bank_transactions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider_transaction_id text NOT NULL,
 encrypted_data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,provider_transaction_id)
);
CREATE INDEX IF NOT EXISTS life_bank_transactions_owner ON life_bank_transactions(owner_id,created_at DESC);

ALTER TABLE life_integration_settings ADD COLUMN IF NOT EXISTS last_report_at timestamptz;

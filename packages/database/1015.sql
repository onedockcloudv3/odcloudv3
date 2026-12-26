CREATE TABLE IF NOT EXISTS inbox_accounts(
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('google','microsoft')),
 status text NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','error')),
 encrypted_tokens text NOT NULL,
 last_sync_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,provider)
);
CREATE TABLE IF NOT EXISTS inbox_oauth_states(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('google','microsoft')),
 state_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inbox_oauth_expiry ON inbox_oauth_states(expires_at);
CREATE TABLE IF NOT EXISTS inbox_messages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('google','microsoft')),
 external_id text NOT NULL,
 encrypted_data text NOT NULL,
 category text NOT NULL DEFAULT 'inbox',
 notes text NOT NULL DEFAULT '',
 follow_up_at date,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,provider,external_id)
);
CREATE INDEX IF NOT EXISTS inbox_messages_owner_followup ON inbox_messages(owner_id,follow_up_at);

ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS follow_up_notified_at timestamptz;
CREATE TABLE IF NOT EXISTS inbox_followup_deliveries(
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 message_id uuid NOT NULL REFERENCES inbox_messages(id) ON DELETE CASCADE,
 due_date date NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,message_id,due_date)
);

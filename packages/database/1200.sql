CREATE TABLE IF NOT EXISTS connect_identities (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 public_jwk jsonb NOT NULL,
 key_version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS connect_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), direct_key text NOT NULL UNIQUE,
 created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS connect_conversation_members (
 conversation_id uuid NOT NULL REFERENCES connect_conversations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX IF NOT EXISTS connect_members_user_idx ON connect_conversation_members(user_id,conversation_id);
CREATE TABLE IF NOT EXISTS connect_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES connect_conversations(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 ciphertext text NOT NULL CHECK(length(ciphertext)<=200000), nonce text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connect_messages_conversation_idx ON connect_messages(conversation_id,created_at DESC);
CREATE TABLE IF NOT EXISTS connect_signals (
 id bigserial PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES connect_conversations(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('offer','answer','ice','hangup','decline')),
 payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connect_signals_recipient_idx ON connect_signals(recipient_id,id);
CREATE TABLE IF NOT EXISTS connect_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES connect_conversations(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_name text NOT NULL CHECK(length(file_name)<=180),
 mime_type text NOT NULL CHECK(length(mime_type)<=120),
 encrypted_data bytea NOT NULL, nonce text NOT NULL,
 byte_size bigint NOT NULL CHECK(byte_size BETWEEN 1 AND 8388608),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connect_files_conversation_idx ON connect_files(conversation_id,created_at DESC);

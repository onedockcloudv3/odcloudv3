CREATE TABLE chase_guest_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE chase_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  guest_session_id uuid REFERENCES chase_guest_sessions(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chase_conversation_identity CHECK (
    (owner_id IS NOT NULL AND guest_session_id IS NULL) OR
    (owner_id IS NULL AND guest_session_id IS NOT NULL)
  )
);

CREATE INDEX chase_conversations_owner_updated
  ON chase_conversations(owner_id, updated_at DESC) WHERE owner_id IS NOT NULL;
CREATE INDEX chase_conversations_guest_updated
  ON chase_conversations(guest_session_id, updated_at DESC) WHERE guest_session_id IS NOT NULL;

CREATE TABLE chase_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES chase_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX chase_messages_conversation_created
  ON chase_messages(conversation_id, created_at);

CREATE TABLE chase_usage (
  id bigserial PRIMARY KEY,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  guest_session_id uuid REFERENCES chase_guest_sessions(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES chase_conversations(id) ON DELETE SET NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX chase_usage_owner_created ON chase_usage(owner_id, created_at DESC);
CREATE INDEX chase_usage_guest_created ON chase_usage(guest_session_id, created_at DESC);

CREATE TABLE chase_preferences (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  voice_enabled boolean NOT NULL DEFAULT true,
  memory_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chase_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  memory_key text NOT NULL,
  memory_value text NOT NULL,
  consented_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id, memory_key)
);

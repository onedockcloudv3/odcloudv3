CREATE TABLE IF NOT EXISTS connect_meeting_rooms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 host_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 room_code text NOT NULL UNIQUE,
 password_hash text,
 scheduled_at timestamptz,
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','live','ended')),
 created_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz,
 ended_at timestamptz
);
CREATE TABLE IF NOT EXISTS connect_meeting_members (
 room_id uuid NOT NULL REFERENCES connect_meeting_rooms(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL DEFAULT 'participant' CHECK(role IN ('host','participant')),
 joined_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS connect_meeting_signals (
 id bigserial PRIMARY KEY,
 room_id uuid NOT NULL REFERENCES connect_meeting_rooms(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_id uuid REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('offer','answer','ice','chat','leave','mute','screen')),
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connect_meeting_signals_poll_idx ON connect_meeting_signals(room_id,id);
CREATE INDEX IF NOT EXISTS connect_meeting_members_presence_idx ON connect_meeting_members(room_id,last_seen_at);

-- Batch H: durable, private Music listening memories.
CREATE TABLE music_listening_history (
 id bigserial PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
 played_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX music_listening_history_owner_played_idx
 ON music_listening_history(owner_id, played_at DESC, id DESC);
CREATE INDEX music_listening_history_owner_file_played_idx
 ON music_listening_history(owner_id, file_id, played_at DESC);

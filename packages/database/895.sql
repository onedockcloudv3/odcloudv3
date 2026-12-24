CREATE TABLE IF NOT EXISTS music_daily_plays(owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,file_id uuid NOT NULL,day date NOT NULL,plays bigint NOT NULL DEFAULT 0,PRIMARY KEY(owner_id,file_id,day));
CREATE INDEX IF NOT EXISTS music_daily_plays_period ON music_daily_plays(owner_id,day);

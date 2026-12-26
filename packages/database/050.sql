CREATE TABLE IF NOT EXISTS radio_stations_user (owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, url text NOT NULL, station jsonb NOT NULL, favourite boolean NOT NULL DEFAULT false, last_played timestamptz, PRIMARY KEY(owner_id,url));
CREATE INDEX IF NOT EXISTS radio_stations_recent ON radio_stations_user(owner_id,last_played DESC);

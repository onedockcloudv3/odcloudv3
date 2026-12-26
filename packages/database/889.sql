CREATE TABLE IF NOT EXISTS account_appearance(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,preferences jsonb NOT NULL DEFAULT '{}'::jsonb);

-- Keep the account display name column aligned with the account signup flow.
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name text;

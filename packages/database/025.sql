ALTER TABLE office_presence ADD COLUMN IF NOT EXISTS position jsonb;
ALTER TABLE office_presence ADD COLUMN IF NOT EXISTS revision integer;

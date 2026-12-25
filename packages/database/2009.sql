ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS contact_name text;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS contact_email text;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS reference text;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS contact_method text;

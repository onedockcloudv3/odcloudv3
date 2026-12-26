ALTER TABLE life_documents ADD COLUMN IF NOT EXISTS expiry_date date;
CREATE INDEX IF NOT EXISTS life_documents_owner_expiry_idx ON life_documents(owner_id,expiry_date) WHERE expiry_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS life_estate_records(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 record_type text NOT NULL CHECK(record_type IN ('document','checklist','contact','legacy')),
 encrypted_data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_estate_records_owner_type_updated ON life_estate_records(owner_id,record_type,updated_at DESC);

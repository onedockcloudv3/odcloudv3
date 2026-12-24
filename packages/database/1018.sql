CREATE TABLE IF NOT EXISTS life_motor_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('vehicle','service','expense','document','reminder')),
 encrypted_data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_motor_records_owner_updated_idx ON life_motor_records(owner_id,updated_at DESC);

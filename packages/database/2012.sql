-- Repair the student verification schema if an earlier migration was recorded without its table.
CREATE TABLE IF NOT EXISTS student_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution_email text NOT NULL,
  email_verified_at timestamptz,
  student_id_object_key text NOT NULL,
  selfie_object_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  rejection_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (student_id_object_key <> selfie_object_key)
);
ALTER TABLE student_verifications
  ADD COLUMN IF NOT EXISTS application_details jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS student_verifications_status_submitted_idx
  ON student_verifications(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS student_verifications_owner_idx
  ON student_verifications(owner_id, submitted_at DESC);
INSERT INTO schema_migrations(version) VALUES ('2012') ON CONFLICT (version) DO NOTHING;

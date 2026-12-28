-- Private student-discount verification submissions.
CREATE TABLE student_verifications (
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
CREATE INDEX student_verifications_status_submitted_idx
  ON student_verifications(status, submitted_at DESC);
CREATE INDEX student_verifications_owner_idx
  ON student_verifications(owner_id, submitted_at DESC);

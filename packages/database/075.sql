ALTER TABLE users
  ADD COLUMN admin_read_only boolean NOT NULL DEFAULT false,
  ADD COLUMN admin_require_totp boolean NOT NULL DEFAULT false,
  ADD COLUMN admin_reset_required boolean NOT NULL DEFAULT false,
  ADD COLUMN admin_blocked_apps text[] NOT NULL DEFAULT '{}',
  ADD COLUMN admin_policy_revision integer NOT NULL DEFAULT 0;
CREATE TABLE admin_account_notes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL CHECK(length(note) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_account_notes_owner ON admin_account_notes(owner_id,id DESC);
CREATE TABLE admin_suspension_schedule (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  CHECK(starts_at IS NOT NULL OR ends_at IS NOT NULL),
  CHECK(ends_at > starts_at)
);
CREATE INDEX central_features_lookup ON central_plan_features(feature_key);
CREATE INDEX IF NOT EXISTS file_versions_owner_object_lookup ON file_versions(owner_id,object_id,created_at DESC);

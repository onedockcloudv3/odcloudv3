CREATE TABLE IF NOT EXISTS life_shares (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK(permission IN ('read','write')),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,member_id),
  CHECK(owner_id<>member_id)
);
CREATE INDEX IF NOT EXISTS life_shares_member_active_idx ON life_shares(member_id,owner_id) WHERE status='active';

ALTER TABLE central_group_invites ADD COLUMN IF NOT EXISTS delivered_at timestamptz, ADD COLUMN IF NOT EXISTS delivery_attempted_at timestamptz;

ALTER TABLE account_deletion_requests
  ADD COLUMN IF NOT EXISTS claimed_until timestamptz,
  ADD COLUMN IF NOT EXISTS claim_id uuid;
CREATE INDEX IF NOT EXISTS account_deletion_claimable
  ON account_deletion_requests(scheduled_for,claimed_until)
  WHERE status IN ('pending','processing');

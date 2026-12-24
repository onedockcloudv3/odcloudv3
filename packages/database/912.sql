CREATE TABLE IF NOT EXISTS account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  email_at_request text NOT NULL,
  cancel_token_hash text NOT NULL UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  scheduled_for timestamptz NOT NULL DEFAULT now() + interval '30 days',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_one_pending_per_owner
  ON account_deletion_requests(owner_id) WHERE status IN ('pending','processing');
CREATE INDEX IF NOT EXISTS account_deletion_due
  ON account_deletion_requests(scheduled_for) WHERE status IN ('pending','processing');

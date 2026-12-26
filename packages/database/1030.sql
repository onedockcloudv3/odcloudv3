CREATE TABLE IF NOT EXISTS office_invitations (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES office_documents(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('viewer','commenter','editor')),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','accepted','expired','failed','revoked')),
  delivery_error text,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  sent_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS office_invitations_document_idx ON office_invitations(document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS office_invitations_email_idx ON office_invitations(lower(email), status);
CREATE INDEX IF NOT EXISTS office_invitations_expiry_idx ON office_invitations(expires_at) WHERE status IN ('pending','sent');
CREATE UNIQUE INDEX IF NOT EXISTS office_invitations_active_unique ON office_invitations(document_id, lower(email)) WHERE status IN ('pending','sent');
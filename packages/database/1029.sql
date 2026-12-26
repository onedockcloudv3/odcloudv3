-- OneDock Business: client portals, shared Drive files and document workflows.
CREATE TABLE IF NOT EXISTS central_business_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  company text NOT NULL DEFAULT '' CHECK(length(company)<=160),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
  portal_token_hash char(64),
  portal_expires_at timestamptz,
  portal_revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(group_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS central_business_clients_email_unique
  ON central_business_clients(group_id,lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS central_business_clients_portal_token_unique
  ON central_business_clients(portal_token_hash) WHERE portal_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS central_business_clients_recent
  ON central_business_clients(group_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS central_business_workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES central_business_workspaces(id) ON DELETE SET NULL,
  client_id uuid,
  title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '' CHECK(length(description)<=5000),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','awaiting_signature','completed','archived')),
  due_at timestamptz,
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  sign_envelope_id uuid,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(group_id,client_id) REFERENCES central_business_clients(group_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS central_business_workflows_group_recent
  ON central_business_workflows(group_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS central_business_workflows_client
  ON central_business_workflows(client_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS central_business_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES central_subscription_groups(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES central_business_workspaces(id) ON DELETE SET NULL,
  file_owner_id uuid NOT NULL,
  file_id uuid NOT NULL,
  client_id uuid,
  added_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(file_owner_id,file_id) REFERENCES files(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY(group_id,client_id) REFERENCES central_business_clients(group_id,id) ON DELETE CASCADE,
  UNIQUE(group_id,file_owner_id,file_id,client_id)
);
CREATE INDEX IF NOT EXISTS central_business_files_group_recent
  ON central_business_files(group_id,created_at DESC);

CREATE TABLE IF NOT EXISTS central_business_portal_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES central_business_clients(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS central_business_portal_sessions_expiry
  ON central_business_portal_sessions(expires_at);

CREATE TABLE IF NOT EXISTS office_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS office_workspaces_owner_updated_idx
  ON office_workspaces(owner_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS office_workspace_members (
  workspace_id uuid NOT NULL REFERENCES office_workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('viewer','editor')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,user_id)
);
CREATE INDEX IF NOT EXISTS office_workspace_members_user_idx
  ON office_workspace_members(user_id,workspace_id);

CREATE TABLE IF NOT EXISTS office_workspace_documents (
  workspace_id uuid NOT NULL REFERENCES office_workspaces(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES office_documents(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,document_id)
);
CREATE INDEX IF NOT EXISTS office_workspace_documents_document_idx
  ON office_workspace_documents(document_id,workspace_id);

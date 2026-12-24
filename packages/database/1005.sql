-- OneDock Life: tasks and document classification.
ALTER TABLE life_documents
  ADD COLUMN category text NOT NULL DEFAULT 'personal'
  CHECK (category IN ('personal','property','financial','medical','vehicle','household','legal','education','work','other'));
CREATE INDEX life_documents_owner_category_idx ON life_documents(owner_id,category);
CREATE TABLE life_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  encrypted_data text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX life_tasks_owner_updated_idx ON life_tasks(owner_id,updated_at DESC);

-- OneDock Life Batch A: encrypted personal profile and Drive document links.
CREATE TABLE life_profiles (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  encrypted_data text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE life_documents (
  owner_id uuid NOT NULL,
  file_id uuid NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, file_id),
  FOREIGN KEY (owner_id, file_id) REFERENCES files(owner_id, id) ON DELETE CASCADE
);

CREATE INDEX life_documents_owner_created_idx
  ON life_documents(owner_id, created_at DESC);

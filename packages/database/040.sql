CREATE TABLE office_notebooks (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  revision integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);

CREATE INDEX office_notebooks_owner_title ON office_notebooks (owner_id, lower(title), id);

CREATE TABLE office_notes (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  notebook_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  content jsonb NOT NULL,
  file_ids uuid[] NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (owner_id, notebook_id) REFERENCES office_notebooks (owner_id, id)
);

CREATE INDEX office_notes_notebook_recent ON office_notes
  (owner_id, notebook_id, (deleted_at IS NOT NULL), updated_at DESC, id);

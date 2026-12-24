ALTER TABLE office_documents ADD COLUMN forms_response boolean NOT NULL DEFAULT false
  CHECK (NOT forms_response OR kind = 'sheets');

CREATE TABLE office_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  draft jsonb NOT NULL,
  draft_revision integer NOT NULL DEFAULT 1,
  published jsonb,
  version integer NOT NULL DEFAULT 0,
  accepting boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX office_forms_owner_updated ON office_forms(owner_id, updated_at DESC, id);

CREATE TABLE office_form_workbooks (
  form_id uuid NOT NULL REFERENCES office_forms(id) ON DELETE CASCADE,
  version integer NOT NULL,
  part integer NOT NULL,
  document_id uuid NOT NULL UNIQUE REFERENCES office_documents(id),
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count BETWEEN 0 AND 199),
  PRIMARY KEY (form_id, version, part)
);

CREATE TABLE office_form_submissions (
  form_id uuid NOT NULL REFERENCES office_forms(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  score integer,
  total integer,
  PRIMARY KEY (form_id, request_id)
);

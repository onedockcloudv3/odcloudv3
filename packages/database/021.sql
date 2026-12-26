CREATE TABLE office_members(document_id uuid NOT NULL REFERENCES office_documents(id) ON DELETE CASCADE,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,role text NOT NULL CHECK(role IN ('viewer','editor')),PRIMARY KEY(document_id,user_id));
CREATE INDEX office_members_user ON office_members(user_id);

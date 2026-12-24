-- OneDock Life: encrypted emergency information and household bills.
CREATE TABLE life_emergency (owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,encrypted_data text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE life_emergency_documents (owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,file_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,file_id),FOREIGN KEY(owner_id,file_id) REFERENCES files(owner_id,id) ON DELETE CASCADE);
CREATE TABLE life_bills (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,encrypted_data text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(owner_id,id));
CREATE INDEX life_bills_owner_updated_idx ON life_bills(owner_id,updated_at DESC);

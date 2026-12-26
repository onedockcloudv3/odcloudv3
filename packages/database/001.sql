CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE folders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id), parent_id uuid, name text NOT NULL CHECK(length(name)>0), UNIQUE(owner_id,id), FOREIGN KEY(owner_id,parent_id) REFERENCES folders(owner_id,id));
CREATE TABLE files(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id), folder_id uuid, name text NOT NULL, deleted_at timestamptz, UNIQUE(owner_id,id), FOREIGN KEY(owner_id,folder_id) REFERENCES folders(owner_id,id));
CREATE TABLE storage_objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id), provider text NOT NULL, object_key text NOT NULL, bytes bigint NOT NULL CHECK(bytes>=0), UNIQUE(provider,object_key), UNIQUE(owner_id,id));
CREATE TABLE file_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL, file_id uuid NOT NULL, object_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(owner_id,file_id) REFERENCES files(owner_id,id), FOREIGN KEY(owner_id,object_id) REFERENCES storage_objects(owner_id,id));
CREATE TABLE storage_quotas(owner_id uuid PRIMARY KEY REFERENCES users(id), limit_bytes bigint NOT NULL CHECK(limit_bytes>=0), used_bytes bigint NOT NULL DEFAULT 0 CHECK(used_bytes>=0));
CREATE TABLE feature_flags(key text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false);
CREATE TABLE audit_logs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES users(id), action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX files_owner_folder ON files(owner_id,folder_id);

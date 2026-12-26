ALTER TABLE file_versions ADD COLUMN content_sha256 text CHECK(content_sha256 ~ '^[0-9a-f]{64}$');
CREATE INDEX file_versions_content_hash ON file_versions(owner_id,content_sha256) WHERE content_sha256 IS NOT NULL;

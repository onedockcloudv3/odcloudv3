CREATE SEQUENCE file_version_sequence AS bigint;
ALTER TABLE file_versions
  ADD COLUMN revision bigint,
  ADD COLUMN request_id uuid,
  ADD COLUMN request_fingerprint text,
  ADD CONSTRAINT file_version_request_pair CHECK (
    (request_id IS NULL AND request_fingerprint IS NULL) OR
    (request_id IS NOT NULL AND request_fingerprint IS NOT NULL
      AND request_fingerprint ~ '^[0-9a-f]{64}$')
  );
ALTER SEQUENCE file_version_sequence OWNED BY file_versions.revision;
ALTER TABLE file_versions ALTER COLUMN revision SET DEFAULT nextval('file_version_sequence');

CREATE UNIQUE INDEX file_versions_request ON file_versions (owner_id, request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX file_versions_history ON file_versions
  (owner_id, file_id, revision DESC NULLS LAST, created_at DESC, id DESC);
DROP INDEX file_versions_latest;

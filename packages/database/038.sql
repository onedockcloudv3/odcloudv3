ALTER TABLE users ADD COLUMN suspended_at timestamptz;
ALTER TABLE storage_quotas ADD COLUMN override_limit_bytes bigint CHECK (override_limit_bytes >= 0);

CREATE TABLE account_feature_overrides (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key text NOT NULL,
  allowed boolean NOT NULL,
  PRIMARY KEY (owner_id, feature_key)
);

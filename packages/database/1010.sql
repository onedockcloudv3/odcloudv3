CREATE TABLE life_premium_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 feature text NOT NULL CHECK(feature IN ('assets','insurance','subscriptions','vehicles','finance','automation')),
 encrypted_data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,id)
);
CREATE INDEX life_premium_records_owner_feature_idx ON life_premium_records(owner_id,feature,updated_at DESC);

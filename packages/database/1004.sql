-- OneDock Life: encrypted renewals and important dates.
CREATE TABLE life_renewals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  encrypted_data text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX life_renewals_owner_updated_idx ON life_renewals(owner_id,updated_at DESC);
CREATE TABLE life_important_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  encrypted_data text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX life_important_dates_owner_updated_idx ON life_important_dates(owner_id,updated_at DESC);

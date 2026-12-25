-- OneDock Sign field placement
-- Supports signature, initials, date, text and checkbox fields with normalized positions.

CREATE TABLE IF NOT EXISTS sign_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  envelope_id uuid NOT NULL,
  recipient_id uuid,
  page integer NOT NULL CHECK (page >= 1),
  field_type text NOT NULL CHECK (field_type IN ('signature','initials','date','text','checkbox')),
  x numeric NOT NULL CHECK (x >= 0 AND x <= 1),
  y numeric NOT NULL CHECK (y >= 0 AND y <= 1),
  width numeric NOT NULL CHECK (width > 0 AND width <= 1),
  height numeric NOT NULL CHECK (height > 0 AND height <= 1),
  required boolean NOT NULL DEFAULT true,
  value text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sign_fields_envelope_idx ON sign_fields(owner_id, envelope_id);
CREATE INDEX IF NOT EXISTS sign_fields_recipient_idx ON sign_fields(recipient_id);

-- Ensure envelope ownership consistency via trigger or application logic.
COMMENT ON TABLE sign_fields IS 'Normalized field placements for OneDock Sign documents. Coordinates are 0-1 relative to page.';

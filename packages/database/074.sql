ALTER TABLE feature_flags ADD COLUMN disabled boolean NOT NULL DEFAULT false;
ALTER TABLE feature_flags ADD COLUMN maintenance_message text NOT NULL DEFAULT '';
CREATE TABLE frontend_navigation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0,
  items jsonb
);
INSERT INTO frontend_navigation DEFAULT VALUES;

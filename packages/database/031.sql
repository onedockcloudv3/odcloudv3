ALTER TABLE drive_backup_sets
  ADD COLUMN retention_days integer CHECK (retention_days IN (30, 90, 365));

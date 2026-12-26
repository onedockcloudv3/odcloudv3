ALTER TABLE photo_albums ADD COLUMN smart_rule jsonb CHECK(smart_rule IS NULL OR jsonb_typeof(smart_rule)='object');

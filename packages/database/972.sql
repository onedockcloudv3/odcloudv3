INSERT INTO feature_flags(key, enabled, disabled, maintenance_message)
VALUES ('maintenance:connect', true, true, 'OneDock Connect is turned off.')
ON CONFLICT (key) DO UPDATE
SET enabled = EXCLUDED.enabled,
    disabled = EXCLUDED.disabled,
    maintenance_message = EXCLUDED.maintenance_message;

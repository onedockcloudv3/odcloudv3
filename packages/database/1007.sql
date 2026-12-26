CREATE TABLE sign_invitation_deliveries (
 recipient_id uuid PRIMARY KEY REFERENCES sign_recipients(id) ON DELETE CASCADE,
 delivery_status text NOT NULL CHECK(delivery_status IN ('queued','sent','failed')),
 attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 sent_at timestamptz,
 last_error text CHECK(last_error IS NULL OR length(last_error)<=80),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sign_invitation_deliveries_status_updated ON sign_invitation_deliveries(delivery_status,updated_at);

-- Repair portable Windows installer metadata table if it is missing in an existing deployment.
CREATE TABLE IF NOT EXISTS windows_drive_portable_downloads (LIKE windows_drive_downloads INCLUDING ALL);

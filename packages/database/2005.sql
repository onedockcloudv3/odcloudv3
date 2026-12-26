-- OneDock Sign reminders and expiry tracking.
-- Sign is an optional module, so only alter its envelope table when installed.
DO $$
BEGIN
  IF to_regclass('public.sign_envelopes') IS NOT NULL THEN
    ALTER TABLE sign_envelopes
      ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS sign_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  envelope_id uuid NOT NULL,
  recipient_id uuid,
  kind text NOT NULL CHECK (kind IN ('reminder','expiry')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS sign_reminders_envelope_idx
  ON sign_reminders(owner_id, envelope_id, sent_at DESC);

COMMENT ON TABLE sign_reminders IS 'Delivery history for OneDock Sign reminder and expiry notifications.';

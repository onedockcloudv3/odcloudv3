CREATE TABLE billing_stripe_events (
  service text NOT NULL CHECK (service IN ('drive','office')),
  event_id text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (service,event_id)
);
DO $$
BEGIN
  IF to_regclass('office_stripe_events') IS NOT NULL THEN
    INSERT INTO billing_stripe_events(service,event_id,processed_at)
      SELECT 'office',event_id,processed_at FROM office_stripe_events;
  END IF;
END
$$;

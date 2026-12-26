CREATE TABLE email_unsubscriptions (
  recipient_hash text PRIMARY KEY,
  unsubscribed_at timestamptz NOT NULL DEFAULT now()
);

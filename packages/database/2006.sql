-- Unified user notifications for the OneDock Notification Centre.
-- Covers mentions, shares, Sign events, and system status.

CREATE TABLE IF NOT EXISTS user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('mention','share','sign','sync','announcement','system')),
  title text NOT NULL,
  body text,
  link text,
  source_id text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_notifications_user_idx ON user_notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_notifications_unread_idx ON user_notifications(user_id) WHERE read_at IS NULL;

COMMENT ON TABLE user_notifications IS 'Aggregated notifications for the OneDock Notification Centre.';

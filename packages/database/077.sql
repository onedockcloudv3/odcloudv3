CREATE TABLE admin_permissions (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  scopes text[] NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE site_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL,
  message text NOT NULL,
  link text NOT NULL DEFAULT '',
  audience text NOT NULL,
  send_email boolean NOT NULL DEFAULT false,
  show_banner boolean NOT NULL DEFAULT false,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  canceled_at timestamptz,
  CHECK(ends_at>starts_at)
);
CREATE TABLE site_notification_receipts (
  announcement_id uuid NOT NULL REFERENCES site_announcements(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at timestamptz,
  email_state text NOT NULL DEFAULT 'none',
  attempts integer NOT NULL DEFAULT 0,
  retry_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(announcement_id,owner_id)
);
CREATE INDEX site_inbox_owner ON site_notification_receipts(owner_id,read_at);
CREATE INDEX site_mail_queue ON site_notification_receipts(retry_at) WHERE email_state='pending';
CREATE TABLE admin_config_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL,
  description text NOT NULL
);
CREATE INDEX admin_versions_area ON admin_config_versions(area,id DESC);
CREATE TABLE site_usage_daily (
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app text NOT NULL,
  opens bigint NOT NULL DEFAULT 1,
  last_open timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(day,owner_id,app)
);
CREATE TABLE site_storage_daily(day date PRIMARY KEY, bytes bigint NOT NULL);
CREATE TABLE site_errors_daily (
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  category text NOT NULL,
  status integer NOT NULL,
  failures bigint NOT NULL DEFAULT 1,
  PRIMARY KEY(day,category,status)
);

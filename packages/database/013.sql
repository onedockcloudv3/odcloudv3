ALTER TABLE plans ADD COLUMN service_key text NOT NULL DEFAULT 'drive' REFERENCES feature_flags(key);
ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_pkey;
ALTER TABLE subscriptions ADD PRIMARY KEY (owner_id, plan_id);

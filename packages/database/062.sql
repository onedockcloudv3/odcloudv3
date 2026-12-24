CREATE TABLE IF NOT EXISTS central_trial_policy(id boolean PRIMARY KEY CHECK(id),enabled boolean NOT NULL DEFAULT false,days integer NOT NULL DEFAULT 14 CHECK(days BETWEEN 1 AND 30));
INSERT INTO central_trial_policy(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS central_trial_grants(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,started_at timestamptz NOT NULL DEFAULT now(),ends_at timestamptz NOT NULL,revoked_at timestamptz,CHECK(ends_at>started_at));

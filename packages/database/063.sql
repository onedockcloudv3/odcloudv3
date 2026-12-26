ALTER TABLE central_trial_policy ADD COLUMN IF NOT EXISTS self_service boolean NOT NULL DEFAULT false;
ALTER TABLE central_trial_policy ADD COLUMN IF NOT EXISTS stripe_conversion boolean NOT NULL DEFAULT false;
ALTER TABLE central_trial_grants ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;
ALTER TABLE central_trial_grants ADD COLUMN IF NOT EXISTS reminder_attempted_at timestamptz;
ALTER TABLE central_trial_grants ADD COLUMN IF NOT EXISTS activation_source text NOT NULL DEFAULT 'admin';

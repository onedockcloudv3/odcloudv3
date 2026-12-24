ALTER TABLE storage_quotas ADD COLUMN IF NOT EXISTS bonus_bytes bigint NOT NULL DEFAULT 0 CHECK(bonus_bytes>=0);

CREATE TABLE referral_codes(
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK(code ~ '^[A-F0-9]{10}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE referral_attributions(
  invitee_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  referrer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','rewarded','limit_reached')),
  created_at timestamptz NOT NULL DEFAULT now(),
  rewarded_at timestamptz,
  CHECK(invitee_id<>referrer_id)
);
CREATE INDEX referral_attributions_referrer_status_idx
  ON referral_attributions(referrer_id,status,created_at);
CREATE TABLE referral_reward_grants(
  attribution_id uuid NOT NULL REFERENCES referral_attributions(invitee_id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_bytes bigint NOT NULL CHECK(storage_bytes=10737418240),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(attribution_id,owner_id)
);
-- Move existing standard free accounts to the announced 20 GiB baseline.
UPDATE storage_quotas q SET limit_bytes=21474836480
WHERE q.limit_bytes=10737418240 AND q.override_limit_bytes IS NULL
  AND NOT EXISTS(SELECT 1 FROM subscriptions s WHERE s.owner_id=q.owner_id AND s.status IN ('active','trialing'))
  AND NOT EXISTS(SELECT 1 FROM central_bundle_subscriptions b WHERE b.owner_id=q.owner_id AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()))
  AND NOT EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.status='active' AND g.valid_until>now()
    AND (g.owner_id=q.owner_id OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=q.owner_id)));

-- Record the exact prepaid storage plan; existing Premium gifts retain their original entitlement.
ALTER TABLE central_gift_subscriptions
 ADD COLUMN plan_key text NOT NULL DEFAULT 'premium'
 CHECK (plan_key IN ('plus','premium500','premium','ultimate','ultimate3','ultimate5'));
CREATE INDEX central_gift_recipient_plan_idx ON central_gift_subscriptions(recipient_id,plan_key,status,access_until);

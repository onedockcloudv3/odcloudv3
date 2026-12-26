-- Align OneDock's account storage and monthly transfer allowances with the Free / Starter / Plus tiers.
-- Keep existing internal plan keys and Stripe price identifiers stable.
UPDATE central_subscription_plans
SET storage_bytes = 10737418240
WHERE service='drive' AND plan_key='free';

UPDATE central_subscription_plans
SET name='OneDock Starter', storage_bytes=107374182400, updated_at=now()
WHERE service='bundle' AND plan_key='plus';

UPDATE central_subscription_plans
SET name='OneDock Plus', storage_bytes=536870912000, updated_at=now()
WHERE service='bundle' AND plan_key='premium500';

-- Existing free accounts may already have a 5 GiB quota row. Raise the base
-- allocation to 10 GiB without changing any administrator-set overrides.
UPDATE storage_quotas
SET limit_bytes=GREATEST(limit_bytes,10737418240)
WHERE override_limit_bytes IS NULL;

-- Monthly transfer is a shared byte budget for uploads and downloads.
-- Its size follows each plan's storage allocation.
INSERT INTO central_plan_features(service,plan_key,feature_key,allowed,monthly_limit)
SELECT service,plan_key,'transfer.bytes',true,storage_bytes
FROM central_subscription_plans
WHERE (service='drive' AND plan_key='free')
   OR (service='bundle' AND plan_key IN ('plus','premium500','premium','ultimate','ultimate3','ultimate5'))
ON CONFLICT(service,plan_key,feature_key)
DO UPDATE SET allowed=EXCLUDED.allowed,monthly_limit=EXCLUDED.monthly_limit;

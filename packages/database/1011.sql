-- Include OneDock Life Premium in the paid Premium and Ultimate bundle tiers.
-- Keep the entitlement catalogue as the source of truth for application access.
INSERT INTO central_bundle_entitlements(plan_key, application)
SELECT p.plan_key, 'life'
FROM central_subscription_plans p
WHERE p.service='bundle'
  AND p.plan_key IN ('premium','ultimate','ultimate3','ultimate5')
  AND NOT EXISTS (
    SELECT 1
    FROM central_bundle_entitlements e
    WHERE e.plan_key=p.plan_key AND e.application='life'
  );

UPDATE storage_quotas q
SET limit_bytes = 10737418240
WHERE q.limit_bytes = 1073741824
  AND NOT EXISTS (
    SELECT 1 FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
    WHERE s.owner_id = q.owner_id
      AND p.service_key = 'drive'
      AND p.id <> 'free'
      AND s.status IN ('active', 'trialing', 'past_due')
  );

UPDATE plans
SET quota_bytes = 10737418240
WHERE id = 'free' AND service_key = 'drive' AND quota_bytes = 1073741824;

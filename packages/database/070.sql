INSERT INTO central_subscription_plans(service,plan_key,name,enabled,storage_bytes,currency,monthly_minor,annual_minor,draft) VALUES
('bundle','plus','Zunko Plus',false,107374182400,'USD',199,1999,true),
('bundle','premium500','Zunko Premium 500',false,536870912000,'USD',499,4999,true),
('bundle','ultimate3','Zunko Ultimate Plus',false,3221225472000,'USD',1999,19999,true),
('bundle','ultimate5','Zunko Ultimate Max',false,5368709120000,'USD',2999,29999,true)
ON CONFLICT(service,plan_key) DO NOTHING;
INSERT INTO central_bundle_entitlements(service,plan_key,application)
SELECT 'bundle',p.plan_key,e.application FROM central_subscription_plans p CROSS JOIN central_bundle_entitlements e WHERE p.service='bundle' AND p.plan_key IN ('plus','premium500','ultimate3','ultimate5') AND e.plan_key='premium' ON CONFLICT DO NOTHING;

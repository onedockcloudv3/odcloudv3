INSERT INTO central_subscription_plans(service,plan_key,name,storage_bytes,enabled) VALUES
 ('bundle','premium','OneDock Premium',1073741824000,false),
 ('bundle','ultimate','OneDock Ultimate',2147483648000,false)
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS central_bundle_entitlements(
 service text NOT NULL DEFAULT 'bundle' CHECK(service='bundle'),plan_key text NOT NULL,application text NOT NULL,
 PRIMARY KEY(plan_key,application),FOREIGN KEY(service,plan_key) REFERENCES central_subscription_plans(service,plan_key)
);
INSERT INTO central_bundle_entitlements(plan_key,application)
 SELECT p,a FROM unnest(ARRAY['premium','ultimate']) p CROSS JOIN unnest(ARRAY['office','photos','music','videos','backup','transfer','sync','vault','ai']) a ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS central_bundle_subscriptions(
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 service text NOT NULL DEFAULT 'bundle' CHECK(service='bundle'),plan_key text NOT NULL,
 status text NOT NULL CHECK(status IN ('active','trialing','past_due','canceled','unpaid','incomplete','incomplete_expired','paused')),
 source_key text NOT NULL UNIQUE,source text NOT NULL CHECK(source IN ('stripe','manual')),
 valid_until timestamptz,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,source_key),FOREIGN KEY(service,plan_key) REFERENCES central_subscription_plans(service,plan_key)
);
CREATE OR REPLACE FUNCTION central_bundle_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
 IF EXISTS(SELECT 1 FROM users WHERE id=OLD.owner_id) THEN PERFORM central_observe_subscription(OLD.owner_id,'bundle',OLD.source_key,OLD.plan_key,'removed',OLD.source); END IF;
 ELSE
 PERFORM central_observe_subscription(NEW.owner_id,'bundle',NEW.source_key,NEW.plan_key,NEW.status,NEW.source);
 END IF;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS central_bundle_lifecycle_trigger ON central_bundle_subscriptions;
CREATE TRIGGER central_bundle_lifecycle_trigger AFTER INSERT OR UPDATE OR DELETE ON central_bundle_subscriptions FOR EACH ROW EXECUTE FUNCTION central_bundle_lifecycle();

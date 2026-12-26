CREATE TABLE IF NOT EXISTS central_subscription_plans (
 service text NOT NULL, plan_key text NOT NULL, name text NOT NULL, enabled boolean NOT NULL DEFAULT true,
 storage_bytes bigint CHECK(storage_bytes>=0), PRIMARY KEY(service,plan_key)
);
INSERT INTO central_subscription_plans(service,plan_key,name,storage_bytes) VALUES
 ('drive','free','Free',NULL),('drive','plus','Plus',107374182400),('drive','premium','Premium',1073741824000),('drive','ultimate','Ultimate',2147483648000),
 ('office','standard','Standard',NULL),('office','premium','Premium',NULL),('photos','standard','Standard',NULL),('photos','premium','Premium',NULL)
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS central_subscription_state (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, service text NOT NULL, source_key text NOT NULL,
 plan_key text NOT NULL,status text NOT NULL,source text NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,service,source_key)
);
CREATE TABLE IF NOT EXISTS central_subscription_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 service text NOT NULL, source_key text NOT NULL, previous_plan text, previous_status text, plan_key text NOT NULL,status text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS central_subscription_events_owner ON central_subscription_events(owner_id,id DESC);
CREATE OR REPLACE FUNCTION central_observe_subscription(p_owner uuid,p_service text,p_key text,p_plan text,p_status text,p_source text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE prior central_subscription_state%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text||':'||p_service||':'||p_key,0));
 SELECT * INTO prior FROM central_subscription_state WHERE owner_id=p_owner AND service=p_service AND source_key=p_key;
 IF NOT FOUND OR prior.plan_key IS DISTINCT FROM p_plan OR prior.status IS DISTINCT FROM p_status THEN
 INSERT INTO central_subscription_events(owner_id,service,source_key,previous_plan,previous_status,plan_key,status)
 VALUES(p_owner,p_service,p_key,prior.plan_key,prior.status,p_plan,p_status);
 END IF;
 INSERT INTO central_subscription_state(owner_id,service,source_key,plan_key,status,source) VALUES(p_owner,p_service,p_key,p_plan,p_status,p_source)
 ON CONFLICT(owner_id,service,source_key) DO UPDATE SET plan_key=EXCLUDED.plan_key,status=EXCLUDED.status,source=EXCLUDED.source,observed_at=now();
END $$;
CREATE OR REPLACE FUNCTION central_subscription_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb; svc text; key_value text; source_value text;
BEGIN
 IF TG_OP='DELETE' THEN row_data=to_jsonb(OLD); ELSE row_data=to_jsonb(NEW); END IF;
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=(row_data->>'owner_id')::uuid) THEN RETURN NULL; END IF;
 svc=TG_ARGV[0];
 key_value=CASE WHEN svc='drive' THEN row_data->>'stripe_id' ELSE svc END;
 source_value=CASE WHEN svc='drive' OR row_data->>'stripe_subscription' IS NOT NULL THEN 'stripe' ELSE 'manual' END;
 PERFORM central_observe_subscription((row_data->>'owner_id')::uuid,svc,key_value,COALESCE(row_data->>'plan_key',row_data->>'plan_id'),CASE WHEN TG_OP='DELETE' THEN 'removed' ELSE row_data->>'status' END,source_value);
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS central_drive_lifecycle ON drive_billing_subscriptions;
CREATE TRIGGER central_drive_lifecycle AFTER INSERT OR UPDATE OR DELETE ON drive_billing_subscriptions FOR EACH ROW EXECUTE FUNCTION central_subscription_trigger('drive');
DROP TRIGGER IF EXISTS central_office_lifecycle ON office_subscriptions;
CREATE TRIGGER central_office_lifecycle AFTER INSERT OR UPDATE OR DELETE ON office_subscriptions FOR EACH ROW EXECUTE FUNCTION central_subscription_trigger('office');
DROP TRIGGER IF EXISTS central_photos_lifecycle ON photos_subscriptions;
CREATE TRIGGER central_photos_lifecycle AFTER INSERT OR UPDATE OR DELETE ON photos_subscriptions FOR EACH ROW EXECUTE FUNCTION central_subscription_trigger('photos');
SELECT central_observe_subscription(owner_id,'drive',stripe_id,plan_key,status,'stripe') FROM drive_billing_subscriptions;
SELECT central_observe_subscription(owner_id,'office','office',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END) FROM office_subscriptions;
SELECT central_observe_subscription(owner_id,'photos','photos',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END) FROM photos_subscriptions;

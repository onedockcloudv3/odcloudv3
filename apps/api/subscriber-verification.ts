import type {Pool} from "pg";
export async function verifySubscribers(pool:Pool){
 const db=await pool.connect();
 try{
 await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const {rows:checks}=await db.query(`
 WITH expected AS (
 SELECT owner_id,'drive' AS service,stripe_id AS source_key,plan_key,status,'stripe' AS source FROM drive_billing_subscriptions
 UNION ALL SELECT owner_id,'office','office',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END FROM office_subscriptions
 UNION ALL SELECT owner_id,'photos','photos',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END FROM photos_subscriptions
 UNION ALL SELECT owner_id,'bundle',source_key,plan_key,status,source FROM central_bundle_subscriptions
 ), issues AS (
 SELECT e.service,e.owner_id,CASE WHEN s.owner_id IS NULL THEN 'missing_state' ELSE 'state_mismatch' END AS issue FROM expected e LEFT JOIN central_subscription_state s USING(owner_id,service,source_key) WHERE s.owner_id IS NULL OR (s.plan_key,s.status,s.source) IS DISTINCT FROM (e.plan_key,e.status,e.source)
 UNION ALL SELECT s.service,s.owner_id,'orphan_state' FROM central_subscription_state s LEFT JOIN expected e USING(owner_id,service,source_key) WHERE e.owner_id IS NULL AND s.status<>'removed'
 UNION ALL SELECT e.service,e.owner_id,'missing_catalogue_plan' FROM expected e LEFT JOIN central_subscription_plans p USING(service,plan_key) WHERE p.plan_key IS NULL
 UNION ALL SELECT e.service,e.owner_id,'missing_lifecycle_event' FROM expected e WHERE NOT EXISTS(SELECT 1 FROM central_subscription_events h WHERE h.owner_id=e.owner_id AND h.service=e.service AND h.source_key=e.source_key AND h.plan_key=e.plan_key AND h.status=e.status)
 UNION ALL SELECT 'drive',e.owner_id,'base_quota_below_paid_plan' FROM expected e JOIN central_subscription_plans p USING(service,plan_key) LEFT JOIN storage_quotas q ON q.owner_id=e.owner_id WHERE e.service='drive' AND e.status IN ('active','trialing','past_due') AND p.storage_bytes>COALESCE(q.limit_bytes,0) AND q.override_limit_bytes IS NULL
 UNION ALL SELECT 'bundle',e.owner_id,'missing_bundle_entitlements' FROM expected e WHERE e.service='bundle' AND e.status IN ('active','trialing') AND NOT EXISTS(SELECT 1 FROM central_bundle_entitlements b WHERE b.plan_key=e.plan_key)
 )
 SELECT service,issue,count(*)::int AS count FROM issues GROUP BY service,issue ORDER BY service,issue
 `);
 const {rows:counts}=await db.query("SELECT 'drive' AS service,count(*)::int AS count FROM drive_billing_subscriptions UNION ALL SELECT 'office',count(*)::int FROM office_subscriptions UNION ALL SELECT 'photos',count(*)::int FROM photos_subscriptions UNION ALL SELECT 'bundle',count(*)::int FROM central_bundle_subscriptions UNION ALL SELECT 'legacy_drive',count(*)::int FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE p.service_key='drive' AND NOT EXISTS(SELECT 1 FROM drive_billing_subscriptions d WHERE d.owner_id=s.owner_id)");
 await db.query("COMMIT");return {verifiedAt:new Date().toISOString(),passed:checks.length===0,checks,counts,scope:"Local database consistency; Stripe and legacy quota reconciliation require separate verification."};
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
}

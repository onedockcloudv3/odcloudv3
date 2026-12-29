import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
type DB=Pool|PoolClient;
export type PremiumApplication="office"|"photos"|"music"|"videos"|"backup"|"transfer"|"sync"|"vault"|"ai";
export const bundleQuery=`SELECT DISTINCT e.application,b.plan_key FROM central_bundle_subscriptions b JOIN central_bundle_entitlements e ON e.plan_key=b.plan_key WHERE b.owner_id=$1 AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()) UNION SELECT e.application,'premium' AS plan_key FROM central_bundle_entitlements e WHERE e.plan_key='premium' AND EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.kind IN ('business','family') AND g.status='active' AND g.valid_until>now() AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit))) UNION SELECT e.application,'premium' AS plan_key FROM central_bundle_entitlements e WHERE e.plan_key='premium' AND EXISTS(SELECT 1 FROM central_trial_grants t WHERE t.owner_id=$1 AND t.revoked_at IS NULL AND t.ends_at>now())`;
export async function bundleEntitlements(db:DB,owner:string){
 const {rows}=await db.query<{application:string;plan_key:string}>(bundleQuery,[owner]);
 return rows.filter(r=>r.application!=="vault");
}
export function activePremium(plan:unknown,status:unknown){return plan==="premium"&&(status==="active"||status==="trialing");}
export async function applicationEntitlement(db:DB,owner:string,application:PremiumApplication){
 if(application==="vault"){const {rows}=await db.query("SELECT 1 FROM vault_shield_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND valid_until>now() LIMIT 1",[owner]);const premium=rows.length>0;return {application,premium,plan:premium?"shield":"standard",status:"active",source:premium?"standalone":"standard"};}
 const sql=application==="office"?"SELECT plan_id,status FROM office_subscriptions WHERE owner_id=$1":application==="photos"?"SELECT plan_id,status FROM photos_subscriptions WHERE owner_id=$1":null;
 const row=sql?(await db.query(sql,[owner])).rows[0]:undefined;
 const standalone=activePremium(row?.plan_id,row?.status);
 const bundle=(await bundleEntitlements(db,owner)).some(r=>r.application===application);
 const premium=standalone||bundle;
 return {application,premium,plan:premium?"premium":"standard",status:bundle?"active":row?.status??"active",source:standalone?"standalone":bundle?"bundle":"standard"};
}
export async function requirePremium(db:DB,owner:string,application:PremiumApplication){
 if(!(await applicationEntitlement(db,owner,application)).premium)throw new DriveError(403,"Premium "+application+" subscription required.");
}
export async function applicationEntitlements(db:DB,owner:string){
 const [office,photos]=await Promise.all([applicationEntitlement(db,owner,"office"),applicationEntitlement(db,owner,"photos")]);
 const bundles=await bundleEntitlements(db,owner);
 return {bundleApplications:[...new Set(bundles.map(b=>b.application))],office:{...office,features:{historyLimit:office.premium?100:10,changeTracking:office.premium,customStyles:office.premium,pivotSummaries:office.premium,accountPalettes:office.premium}},photos:{...photos,features:{basicEditing:true,albums:true,sharing:true,smartAlbums:true,advancedEditing:photos.premium,ai:photos.premium,bulkConversion:photos.premium,advancedSearch:photos.premium,storageOptimisation:photos.premium,premiumTemplates:photos.premium}}};
}

/** Pulsedeck recording follows the central OneDock bundle entitlement, including
 * a cancelled subscription only while its recorded paid-through date is valid. */
export async function pulsedeckRecordingEntitlement(db:DB,owner:string){
 const {rows}=await db.query<{plan_key:string;status:string;source:string}>(`
  SELECT DISTINCT b.plan_key,b.status,'subscription' AS source
  FROM central_bundle_subscriptions b
  JOIN central_bundle_entitlements e ON e.plan_key=b.plan_key AND e.application='music'
  WHERE b.owner_id=$1
    AND ((b.status IN ('active','trialing')) OR (b.status='canceled' AND b.valid_until IS NOT NULL))
    AND (b.valid_until IS NULL OR b.valid_until>now())
  UNION
  SELECT 'premium','active','group' WHERE EXISTS(
   SELECT 1 FROM central_subscription_groups g
   WHERE g.kind IN ('business','family') AND g.status='active' AND g.valid_until>now()
   AND (g.owner_id=$1 OR EXISTS(
    SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1
    AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id
      AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit)))
  UNION
  SELECT 'premium',s.status,'pulsedeck' FROM pulsedeck_subscriptions s WHERE s.owner_id=$1 AND s.status IN ('active','trialing') AND (s.ends_at IS NULL OR s.ends_at>now())
  UNION
  SELECT 'premium','trialing','trial' WHERE EXISTS(
   SELECT 1 FROM central_trial_grants t WHERE t.owner_id=$1 AND t.revoked_at IS NULL AND t.ends_at>now())
 `,[owner]);
 const entitled=rows.length>0;
 return {authenticated:true,plan:entitled?"premium":"free",entitlements:{pulsedeck_recording:entitled}};
}

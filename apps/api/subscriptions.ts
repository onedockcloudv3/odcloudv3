import {DriveError} from "./drive.ts";
import type {Pool,PoolClient} from "pg";
import {bundleEntitlements} from "./entitlements.ts";
import {drivePlans,stripeRequest} from "./billing.ts";
type DB=Pool|PoolClient;
export type SubscriptionRecord={service:string;plan:string;status:string;source:string};
export function resolveSubscriptions(records:SubscriptionRecord[]){
 const drive=records.filter(r=>r.service==="drive"&&["active","trialing","past_due"].includes(r.status));
 const tier=drivePlans.filter(p=>drive.some(r=>r.plan===p.id)).sort((a,b)=>b.bytes-a.bytes)[0]??drivePlans[0];
 const premium=(service:string)=>records.some(r=>r.service===service&&r.plan==="premium"&&["active","trialing"].includes(r.status));
 return {storagePlan:tier.id,officePremium:premium("office"),photosPremium:premium("photos"),subscriptions:records};
}
export async function centralSubscriptions(db:DB,owner:string){
 const {rows}=await db.query<SubscriptionRecord>(`
 SELECT 'drive' AS service,plan_key AS plan,status,'stripe' AS source FROM drive_billing_subscriptions WHERE owner_id=$1
 UNION ALL SELECT 'drive',s.plan_id,s.status,'legacy' FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.owner_id=$1 AND p.service_key='drive' AND NOT EXISTS(SELECT 1 FROM drive_billing_subscriptions WHERE owner_id=$1)
 UNION ALL SELECT 'bundle',plan_key,status,source FROM central_bundle_subscriptions WHERE owner_id=$1
 UNION ALL SELECT 'office',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END FROM office_subscriptions WHERE owner_id=$1
 UNION ALL SELECT 'photos',plan_id,status,CASE WHEN stripe_subscription IS NULL THEN 'manual' ELSE 'stripe' END FROM photos_subscriptions WHERE owner_id=$1
 `,[owner]);
 const resolved=resolveSubscriptions(rows);
 const bundles=await bundleEntitlements(db,owner);
 const {rows:membershipDates}=await db.query("SELECT plan_key AS plan,source,status,valid_until AS access_until FROM central_bundle_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now())",[owner]);
 const billingDates: {service:string;plan:string;renewalAt:number|null;accessUntil:number|null}[]=[];
 for(const service of ["bundle","drive"] as const){
 if(!rows.some(r=>r.service===service&&r.source==="stripe"&&["active","trialing","past_due"].includes(r.status)))continue;
 try{
 const table=service==="bundle"?"central_bundle_customers":"drive_billing_customers";
 const {rows:[customer]}=await db.query("SELECT stripe_customer FROM "+table+" WHERE owner_id=$1",[owner]);
 if(!customer)continue;
 const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer:customer.stripe_customer,status:"all",limit:"100"}));
 if(result.has_more)continue;
 for(const sub of result.data){
 if(sub.metadata?.platform!=="zunko"||sub.metadata?.owner_id!==owner||sub.metadata?.service!==service||!["active","trialing","past_due"].includes(sub.status))continue;
 const end=Number(sub.current_period_end??sub.items?.data?.[0]?.current_period_end)||null;
 billingDates.push({service,plan:rows.find(r=>r.service===service&&r.source==="stripe"&&r.status===sub.status)?.plan??service,renewalAt:sub.cancel_at_period_end||sub.cancel_at?null:end,accessUntil:Number(sub.cancel_at)||end});
 }
 }catch{/* Dates are optional when billing provider is unavailable. */}
 }
 return {...resolved,membershipDates,billingDates,officePremium:resolved.officePremium||bundles.some(b=>b.application==="office"),photosPremium:resolved.photosPremium||bundles.some(b=>b.application==="photos"),bundlePlans:[...new Set(bundles.map(b=>b.plan_key))],bundleApplications:[...new Set(bundles.map(b=>b.application))]};
}
export async function subscriptionSummary(db:DB){
 const {rows}=await db.query(`SELECT 'drive' AS service,plan_key AS plan,status,count(*)::int AS count FROM drive_billing_subscriptions GROUP BY plan_key,status
 UNION ALL SELECT 'office',plan_id,status,count(*)::int FROM office_subscriptions GROUP BY plan_id,status
 UNION ALL SELECT 'photos',plan_id,status,count(*)::int FROM photos_subscriptions GROUP BY plan_id,status UNION ALL SELECT 'bundle',plan_key,status,count(*)::int FROM central_bundle_subscriptions GROUP BY plan_key,status ORDER BY service,plan,status`);
 return {groups:rows};
}

export async function subscriptionCatalogue(db:DB){
 const {rows}=await db.query("SELECT service,plan_key,name,enabled,storage_bytes,description,currency,monthly_minor,annual_minor,revision,draft,updated_at FROM central_subscription_plans ORDER BY service,storage_bytes NULLS FIRST,plan_key");
 return {plans:rows};
}
export async function subscriptionLifecycle(db:DB,owner:string,before:string|null){
 const cursor=before&&/^[0-9]{1,18}$/.test(before)?before:null;
 const {rows}=await db.query("SELECT id::text,service,source_key,previous_plan,previous_status,plan_key,status,observed_at FROM central_subscription_events WHERE owner_id=$1 AND ($2::bigint IS NULL OR id<$2::bigint) ORDER BY id DESC LIMIT 51",[owner,cursor]);
 return {events:rows.slice(0,50),next:rows.length>50?rows[49].id:null};
}

export function validatePlanDraft(body:Record<string,unknown>){
 const service=String(body.service??""),key=String(body.planKey??""),name=String(body.name??"").trim(),description=String(body.description??"").trim(),currency=String(body.currency??"USD");
 if(!["drive","office","photos","bundle","music","videos","backup","transfer","sync","vault","ai"].includes(service)||!/^[a-z][a-z0-9_-]{0,39}$/.test(key)||!name||name.length>100||description.length>1000||!["USD","GBP","EUR"].includes(currency))throw new DriveError(400,"Invalid plan details.");
 const amount=(v:unknown,max:number)=>{if(v===null||v===undefined)return null;if(typeof v!=="number"||!Number.isSafeInteger(v)||v<0||v>max)throw new DriveError(400,"Invalid plan amount.");return v;};
 const gib=amount(body.storageGib,100000),monthly=amount(body.monthlyMinor,100000000),annual=amount(body.annualMinor,100000000);
 return {service,key,name,description,currency,bytes:gib===null?null:gib*1024**3,monthly,annual};
}
export async function savePlanDraft(db:PoolClient,body:Record<string,unknown>){
 const p=validatePlanDraft(body);
 const args=[p.service,p.key,p.name,p.description,p.currency,p.bytes,p.monthly,p.annual];
 if(body.revision===null){
 const result=await db.query("INSERT INTO central_subscription_plans(service,plan_key,name,description,currency,storage_bytes,monthly_minor,annual_minor,enabled,draft) VALUES($1,$2,$3,$4,$5,$6,$7,$8,false,true) ON CONFLICT DO NOTHING RETURNING revision",args);
 if(!result.rowCount)throw new DriveError(409,"Plan already exists.");
 }else{
 if(typeof body.revision!=="number"||!Number.isSafeInteger(body.revision)||body.revision<1)throw new DriveError(400,"Invalid revision.");
 const result=await db.query("UPDATE central_subscription_plans SET name=$3,description=$4,currency=CASE WHEN draft OR (service='bundle' AND NOT enabled) THEN $5 ELSE currency END,storage_bytes=CASE WHEN draft OR (service='bundle' AND NOT enabled) THEN $6 ELSE storage_bytes END,monthly_minor=CASE WHEN draft OR (service='bundle' AND NOT enabled) THEN $7 ELSE monthly_minor END,annual_minor=CASE WHEN draft OR (service='bundle' AND NOT enabled) THEN $8 ELSE annual_minor END,revision=revision+1,updated_at=now() WHERE service=$1 AND plan_key=$2 AND revision=$9 RETURNING revision",[...args,body.revision]);
 if(!result.rowCount)throw new DriveError(409,"Plan changed. Refresh and try again.");
 }
 return {ok:true,service:p.service,key:p.key};
}

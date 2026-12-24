import {configuredAccess,usageKey} from "./shared-access.ts";
import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
type DB=Pool|PoolClient;
export function resolveFeaturePolicy(rows:{allowed:boolean;monthly_limit:string|null}[]){
 if(!rows.length)return {allowed:true,limit:null};
 const grants=rows.filter(r=>r.allowed);
 return {allowed:grants.length>0,limit:grants.some(r=>r.monthly_limit===null)||!grants.length?null:Math.max(...grants.map(r=>Number(r.monthly_limit)))};
}
export async function consumeFeature(db:PoolClient,owner:string,feature:string,units=1){
 if(!Number.isSafeInteger(units)||units<=0)throw new DriveError(400,"Invalid usage amount.");
 await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
 const policy=await configuredAccess(db,owner,feature);
 const period=policy.period;
 if(!policy.allowed)throw new DriveError(403,"Feature unavailable on your plan.");
 const result=await db.query("INSERT INTO central_feature_usage(owner_id,feature_key,period,used) SELECT $1,$2,date_trunc($5,now() AT TIME ZONE 'UTC')::date,$3::bigint WHERE $4::bigint IS NULL OR $3::bigint<=$4::bigint ON CONFLICT(owner_id,feature_key,period) DO UPDATE SET used=central_feature_usage.used+EXCLUDED.used WHERE $4::bigint IS NULL OR central_feature_usage.used+EXCLUDED.used<=$4::bigint RETURNING used",[owner,usageKey(feature,period),units,policy.limit,period]);
 if(!result.rowCount)throw new DriveError(409,"Monthly feature allowance reached.");
 return {used:Number(result.rows[0].used),limit:policy.limit};
}
export async function featureUsage(db:DB,owner:string){
 const {rows}=await db.query("SELECT feature_key,period,used::text FROM central_feature_usage WHERE owner_id=$1 AND period=date_trunc(CASE WHEN feature_key LIKE '%:day' THEN 'day' WHEN feature_key LIKE '%:week' THEN 'week' ELSE 'month' END,now() AT TIME ZONE 'UTC')::date ORDER BY feature_key",[owner]);return {usage:rows};
}

export async function featureAnalytics(db:DB){
 const {rows}=await db.query("SELECT feature_key,period::text,sum(used)::text AS units,count(DISTINCT owner_id)::int AS customers FROM central_feature_usage WHERE period>=date_trunc('month',now() AT TIME ZONE 'UTC')::date-interval '5 months' GROUP BY feature_key,period ORDER BY period DESC,feature_key");
 return {months:6,features:rows};
}

export async function customerUsageHistory(db:DB,owner:string){const {rows}=await db.query("SELECT feature_key,period::text,used::text FROM central_feature_usage WHERE owner_id=$1 AND period>=CURRENT_DATE-interval '6 months' ORDER BY period DESC,feature_key LIMIT 2000",[owner]);return {history:rows};}

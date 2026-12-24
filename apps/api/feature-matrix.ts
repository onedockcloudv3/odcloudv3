import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {accessFeatures,accessPolicies} from "./shared-access.ts";

// Only offer allowances for operations with a server-side usage counter.
const unmetered=new Set(["backup.devices","photos.advancedEditing","photos.bulkConversion",
  "music.biographies","music.conversions","videos.conversions","ai.requests"]);
const features=accessFeatures.filter(key=>!unmetered.has(key));
const plans=`SELECT service,plan_key,name,revision,draft,storage_bytes FROM central_subscription_plans
 WHERE (service='drive' AND plan_key='free') OR (service='bundle' AND plan_key IN
 ('plus','premium500','premium','ultimate','ultimate3','ultimate5')) ORDER BY storage_bytes NULLS FIRST,plan_key`;

export async function readMatrix(db:Pool){
  const [tiers,cells,policies]=await Promise.all([db.query(plans),db.query(`SELECT service,plan_key,feature_key,allowed,monthly_limit::text
    FROM central_plan_features WHERE service='bundle' OR (service='drive' AND plan_key='free')`),accessPolicies(db)]);
  return {tiers:tiers.rows,cells:cells.rows,features:features.map(key=>({key,policy:policies[key]}))};
}

export async function saveMatrix(db:PoolClient,changes:unknown,actor:string){
  if(!Array.isArray(changes)||!changes.length||changes.length>features.length*7)
    throw new DriveError(400,"Choose at least one feature setting.");
  const {rows}=await db.query(plans+" FOR UPDATE");
  const seen=new Set<string>(),updated=new Set<string>();
  for(const change of changes){
    const {tier,feature,mode,limit,revision}=change??{};
    const plan=rows.find(row=>row.plan_key===tier);
    const key=tier+":"+feature;
    if(!plan||!features.includes(feature)||seen.has(key)||!["default","on","off","limited"].includes(mode)||
       (mode==="limited"&&(!Number.isSafeInteger(limit)||limit<1)))
      throw new DriveError(400,"Choose valid tiers, features and positive monthly limits.");
    if(plan.revision!==revision)throw new DriveError(409,"A plan has changed. Refresh the matrix to review its settings.");
    seen.add(key);
    updated.add(tier);
    const args=[plan.service,tier,feature];
    if(mode==="default"){
      await db.query("DELETE FROM central_plan_features WHERE service=$1 AND plan_key=$2 AND feature_key=$3",args);
    }else{
      await db.query(`INSERT INTO central_plan_features(service,plan_key,feature_key,allowed,monthly_limit)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(service,plan_key,feature_key) DO UPDATE
        SET allowed=EXCLUDED.allowed,monthly_limit=EXCLUDED.monthly_limit`,[...args,mode!=="off",mode==="limited"?limit:null]);
    }
    await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.matrix:"+tier+":"+feature+"="+(mode==="limited"?limit+"/month":mode)]);
  }
  for(const tier of updated)await db.query("UPDATE central_subscription_plans SET revision=revision+1,updated_at=now() WHERE service=$1 AND plan_key=$2",[tier==="free"?"drive":"bundle",tier]);
  return {ok:true};
}

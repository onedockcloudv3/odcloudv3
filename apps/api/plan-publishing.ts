import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {bundlePrice} from "./central-billing.ts";
import {stripeRequest} from "./billing.ts";
export const featureKeys=["office.changeTracking","office.customStyles","office.pivotSummaries","office.accountPalettes","photos.premiumTemplates","photos.advancedEditing","ai.requests","music.conversions","videos.conversions","backup.devices","transfer.bytes","sync.devices"] as const;
export async function configurePlanFeature(db:PoolClient,body:Record<string,unknown>){
 const service=String(body.service),key=String(body.planKey),feature=String(body.feature);
 if(!featureKeys.some(f=>f===feature)||typeof body.allowed!=="boolean"||!(body.limit===null||(typeof body.limit==="number"&&Number.isSafeInteger(body.limit)&&body.limit>=0)))throw new DriveError(400,"Invalid feature configuration.");
 const r=await db.query("UPDATE central_subscription_plans SET revision=revision+1 WHERE service=$1 AND plan_key=$2 AND draft AND revision=$3 RETURNING revision",[service,key,body.revision]);if(!r.rowCount)throw new DriveError(409,"Only current drafts can be configured.");
 await db.query("INSERT INTO central_plan_features(service,plan_key,feature_key,allowed,monthly_limit) VALUES($1,$2,$3,$4,$5) ON CONFLICT(service,plan_key,feature_key) DO UPDATE SET allowed=EXCLUDED.allowed,monthly_limit=EXCLUDED.monthly_limit",[service,key,feature,body.allowed,body.limit]);return {ok:true};
}
export async function publishPlan(db:PoolClient,body:Record<string,unknown>){
 const key=String(body.planKey);if(body.service!=="bundle"||!["plus","premium500","premium","ultimate","ultimate3","ultimate5"].includes(key)||body.confirm!==true)throw new DriveError(400,"Only supported bundle plans can be published.");
 const {rows:[p]}=await db.query("SELECT * FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1 AND revision=$2 AND NOT enabled FOR UPDATE",[key,body.revision]);if(!p)throw new DriveError(409,"Plan changed or already published.");
 if(!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET||!p.storage_bytes)throw new DriveError(409,"Billing configuration incomplete.");
 for(const period of ["monthly","annual"]){const price=bundlePrice(key,period),amount=p[period+"_minor"];if(!price||!amount)throw new DriveError(409,"Both recurring prices must be configured.");const actual=await stripeRequest("prices/"+price);if(!actual.active||actual.unit_amount!==amount||actual.currency!==p.currency.toLowerCase()||actual.recurring?.interval!==(period==="monthly"?"month":"year")||actual.recurring?.interval_count!==1)throw new DriveError(409,"Stripe price mismatch.");}
 await db.query("UPDATE central_subscription_plans SET enabled=true,draft=false,revision=revision+1,updated_at=now() WHERE service='bundle' AND plan_key=$1",[key]);return {ok:true};
}


// Release the four known revision-one plans requested for activation. Never
// auto-publish a later draft, a changed price, or a deliberately disabled plan.
const initialStoragePlans = [
  {key:"plus", monthly:199, annual:1999, bytes:107374182400},
  {key:"premium500", monthly:499, annual:4999, bytes:536870912000},
  {key:"ultimate3", monthly:1999, annual:19999, bytes:3221225472000},
  {key:"ultimate5", monthly:2999, annual:29999, bytes:5368709120000},
];
export async function publishInitialStoragePlans(pool:Pool) {
  for (const p of initialStoragePlans) {
    const db=await pool.connect();
    try {
      await db.query("BEGIN");
      const result=await db.query("SELECT 1 FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1 AND revision=1 AND draft AND NOT enabled AND currency='USD' AND monthly_minor=$2 AND annual_minor=$3 AND storage_bytes=$4 FOR UPDATE",[p.key,p.monthly,p.annual,p.bytes]);
      if(result.rowCount) {
        await publishPlan(db,{service:"bundle",planKey:p.key,revision:1,confirm:true});
        console.info("Published verified storage plan",p.key);
      }
      await db.query("COMMIT");
    }catch{
      await db.query("ROLLBACK");
      console.warn("Storage plan remains unpublished; Stripe price validation failed",p.key);
    }finally{db.release();}
  }
}

import type {Pool,PoolClient} from "pg";
import {stripeRequest,startSubscriptionCheckout,processSubscriptionWebhook} from "./billing.ts";
import {stripeConfig} from "./stripe-config.ts";
export function photosPlans(){
 return ["monthly","annual"].map(period=>({period,price:process.env["STRIPE_PRICE_PHOTOS_PREMIUM_"+period.toUpperCase()]??"",amount:Number(process.env["PHOTOS_PRICE_"+period.toUpperCase()+"_PENCE"]??(period==="monthly"?299:2999))}));
}
export function photosReady(){const secret=process.env.STRIPE_PHOTOS_WEBHOOK_SECRET??"";return process.env.PHOTOS_BILLING_READY==="true"&&!!stripeConfig()&&/^whsec_[A-Za-z0-9+\/=]+$/.test(secret)&&secret!==(process.env.STRIPE_OFFICE_WEBHOOK_SECRET||stripeConfig()?.webhook)&&secret!==process.env.STRIPE_DRIVE_WEBHOOK_SECRET;}
export async function photosBilling(pool:Pool,owner:string,origin:string,action:string,body:Record<string,unknown>){
 const {rows:[account]}=await pool.query("SELECT stripe_customer FROM photos_billing_customers WHERE owner_id=$1",[owner]);
 if(action==="history"){if(!account)return {invoices:[]};const result=await stripeRequest("invoices?"+new URLSearchParams({customer:account.stripe_customer,limit:"50"}));return {invoices:result.data.map((i:any)=>({id:i.id,created:i.created,status:i.status,amountPaid:i.amount_paid,currency:i.currency,pdf:i.invoice_pdf}))};}
 if(action==="portal"){if(!account)throw Error("No Photos billing account exists.");const session=await stripeRequest("billing_portal/sessions",{customer:account.stripe_customer,return_url:origin+"/photos"});return {url:session.url};}
 if(action!=="checkout"||!photosReady())throw Error("Photos checkout is not enabled.");
 const plan=photosPlans().find(p=>p.period===body.period);if(!plan||!/^price_[A-Za-z0-9]+$/.test(plan.price)||!Number.isSafeInteger(plan.amount)||plan.amount<=0)throw Error("Plan unavailable.");
 const price=await stripeRequest("prices/"+plan.price);if(!price.active||price.currency!=="gbp"||price.unit_amount!==plan.amount||price.recurring?.interval!==(plan.period==="monthly"?"month":"year")||price.recurring?.interval_count!==1)throw Error("Configured price mismatch.");
 const trial=Number(process.env.PHOTOS_TRIAL_DAYS??0);
 return startSubscriptionCheckout(pool,owner,"photos",plan.price,origin+"/photos",{promotions:process.env.PHOTOS_PROMOTIONS==="true",trialDays:Number.isInteger(trial)&&trial>=1&&trial<=30?trial:0});
}
export async function reconcile(db:PoolClient,customer:string){
 const {rows:[account]}=await db.query("SELECT owner_id FROM photos_billing_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;
 const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("Subscription pagination required.");
 const plans=photosPlans();const matches=result.data.filter((s:any)=>s.metadata?.platform==="zunko"&&s.metadata?.service==="photos"&&s.metadata?.owner_id===account.owner_id&&s.items?.data?.some((i:any)=>plans.some(p=>p.price&&p.price===i.price?.id)));
 const latest=matches.find((s:any)=>["active","trialing"].includes(s.status))??matches.sort((a:any,b:any)=>b.created-a.created)[0];if(!latest){await db.query("UPDATE photos_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND stripe_subscription IS NOT NULL",[account.owner_id]);return;}
 const period=plans.find(p=>latest.items.data.some((i:any)=>i.price?.id===p.price))?.period;
 const status=["active","trialing","past_due","incomplete"].includes(latest.status)?latest.status:"canceled";
 await db.query("INSERT INTO photos_subscriptions(owner_id,plan_id,status,stripe_subscription,billing_period) VALUES($1,'premium',$2,$3,$4) ON CONFLICT(owner_id) DO UPDATE SET plan_id='premium',status=excluded.status,stripe_subscription=excluded.stripe_subscription,billing_period=excluded.billing_period,updated_at=now()",[account.owner_id,status,latest.id,period]);
}
export function processPhotosWebhook(pool:Pool,raw:Buffer,signature:string){return processSubscriptionWebhook(pool,raw,signature,"photos",reconcile);}

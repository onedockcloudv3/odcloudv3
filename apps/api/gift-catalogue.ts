import type {Pool,PoolClient} from "pg";
import {stripeConfig} from "./stripe-config.ts";
import {DriveError} from "./drive.ts";

export const giftMonths=[1,3,6,12] as const;
export const giftPlanKeys=["plus","premium500","premium","ultimate","ultimate3","ultimate5"] as const;
type DB=Pick<Pool|PoolClient,"query">;
type Plan={plan_key:string;name:string;storage_bytes:string|number;currency:string;monthly_minor:number;annual_minor:number};
export function giftAmount(plan:Pick<Plan,"currency"|"monthly_minor"|"annual_minor">,months:number){
 const amount=months===12?plan.annual_minor:plan.monthly_minor*months;
 if(!giftMonths.some(n=>n===months)||plan.currency!=="USD"||!Number.isSafeInteger(amount)||amount<=0||amount>100000000)return null;
 return amount;
}
function billingReady(){return Boolean(stripeConfig()&&/^whsec_[A-Za-z0-9+\/=]+$/.test(process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??""));}
export function giftStorageLabel(key:string){return ({plus:"100 GB",premium500:"500 GB",premium:"1 TB",ultimate:"2 TB",ultimate3:"3 TB",ultimate5:"5 TB"} as Record<string,string>)[key]??"Premium";}
async function plans(db:DB){
 const {rows}=await db.query<Plan>("SELECT plan_key,name,storage_bytes,currency,monthly_minor,annual_minor FROM central_subscription_plans WHERE service='bundle' AND enabled AND NOT draft AND plan_key=ANY($1::text[]) ORDER BY storage_bytes",[giftPlanKeys]);return rows;
}
export async function giftCatalogue(db:DB){
 const ready=billingReady();
 return (await plans(db)).flatMap(p=>giftMonths.map(months=>{
  const amount=giftAmount(p,months);
  return {planKey:p.plan_key,name:p.name,storage:giftStorageLabel(p.plan_key),months,price:ready&&amount!==null?{amount,currency:"usd"}:null};
 }));
}
export async function giftQuote(db:DB,planKey:unknown,months:unknown){
 if(typeof planKey!=="string"||!giftPlanKeys.some(k=>k===planKey)||typeof months!=="number"||!giftMonths.some(n=>n===months))throw new DriveError(400,"Choose a valid gift plan and duration.");
 const plan=(await plans(db)).find(p=>p.plan_key===planKey);
 const amount=plan?giftAmount(plan,months):null;
 if(!plan||amount===null||!billingReady())throw new DriveError(409,"Gift plan is not available for checkout.");
 return {planKey,name:plan.name,storage:giftStorageLabel(plan.plan_key),months,amount,currency:"usd"};
}
export function giftCheckoutFields(p:{planKey:string;name:string;storage:string;months:number;amount:number;currency:string},id:string,origin:string):Record<string,string>{
 const duration=p.months===12?"12 months":p.months+(p.months===1?" month":" months");
 return {mode:"payment","line_items[0][price_data][currency]":p.currency,"line_items[0][price_data][unit_amount]":String(p.amount),"line_items[0][price_data][product_data][name]":"Zunko Gift — "+p.storage+" · "+duration,"line_items[0][price_data][product_data][description]":p.name+" prepaid membership. No automatic renewal.","line_items[0][quantity]":"1",success_url:origin+"/storage?gift=success#gift-premium",cancel_url:origin+"/storage?gift=cancelled#gift-premium","metadata[platform]":"zunko","metadata[service]":"gift","metadata[gift_id]":id,"metadata[plan_key]":p.planKey,"metadata[months]":String(p.months),"payment_intent_data[metadata][platform]":"zunko","payment_intent_data[metadata][service]":"gift","payment_intent_data[metadata][gift_id]":id};
}

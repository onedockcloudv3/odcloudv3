import type {Pool,PoolClient} from "pg";
import {stripeRequest} from "./billing.ts";
import {bundlePrice} from "./central-billing.ts";
import {DriveError} from "./drive.ts";
export async function promotionList(db:Pool){return {promotions:(await db.query("SELECT * FROM central_promotions ORDER BY created_at DESC LIMIT 100")).rows};}
export async function createPromotion(db:PoolClient,body:Record<string,unknown>){
 const code=String(body.code??"").trim().toUpperCase(),percent=body.percent,max=body.maxRedemptions,days=body.days;
 if(!/^[A-Z0-9_-]{3,32}$/.test(code)||typeof percent!=="number"||!Number.isInteger(percent)||percent<1||percent>100||typeof max!=="number"||!Number.isInteger(max)||max<1||max>100000||typeof days!=="number"||!Number.isInteger(days)||days<1||days>365)throw new DriveError(400,"Invalid promotion details.");
 await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["zunko-promo-"+code]);
 if((await db.query("SELECT 1 FROM central_promotions WHERE code=$1",[code])).rowCount)throw new DriveError(409,"Code already exists.");
 const products=new Set<string>();for(const plan of ["premium","ultimate"])for(const period of ["monthly","annual"]){const price=bundlePrice(plan,period);if(price){const p=await stripeRequest("prices/"+price);if(typeof p.product==="string")products.add(p.product);}}
 if(!products.size)throw new DriveError(409,"Configure bundle Stripe products first.");
 const fields:Record<string,string>={percent_off:String(percent),duration:"once",name:"OneDock "+code,"metadata[platform]":"zunko","metadata[service]":"bundle"};[...products].sort().forEach((p,i)=>fields["applies_to[products]["+i+"]"]=p);
 const coupon=await stripeRequest("coupons",fields,"zunko-coupon-"+code);
 const expires=Math.floor(Date.now()/86400000)*86400+days*86400;
 const promotion=await stripeRequest("promotion_codes",{coupon:coupon.id,code,max_redemptions:String(max),expires_at:String(expires),"metadata[platform]":"zunko","metadata[service]":"bundle"},"zunko-promotion-"+code);
 await db.query("INSERT INTO central_promotions(code,percent_off,max_redemptions,expires_at,stripe_coupon,stripe_promotion) VALUES($1,$2,$3,to_timestamp($4),$5,$6)",[code,percent,max,expires,coupon.id,promotion.id]);return {ok:true};
}
export async function disablePromotion(db:PoolClient,body:Record<string,unknown>){
 const {rows:[p]}=await db.query("SELECT * FROM central_promotions WHERE code=$1 FOR UPDATE",[String(body.code)]);if(!p)throw new DriveError(404,"Promotion not found.");
 await stripeRequest("promotion_codes/"+p.stripe_promotion,{active:"false"});await db.query("UPDATE central_promotions SET active=false WHERE code=$1",[p.code]);return {ok:true};
}
export async function subscriptionRevenue(pool:Pool){
 const {rows:customers}=await pool.query("SELECT stripe_customer FROM drive_billing_customers UNION SELECT stripe_customer FROM office_billing_customers UNION SELECT stripe_customer FROM photos_billing_customers UNION SELECT stripe_customer FROM central_bundle_customers");
 const ids=new Set(customers.map(c=>c.stripe_customer));const totals:Record<string,{paidMinor:number;invoices:number}>={};let cursor:string|undefined,partial=false;
 const since=Math.floor(Date.now()/1000)-30*86400;
 for(let page=0;page<10;page++){const q=new URLSearchParams({status:"paid",limit:"100","created[gte]":String(since)});if(cursor)q.set("starting_after",cursor);const result=await stripeRequest("invoices?"+q);for(const i of result.data){if(!ids.has(i.customer)||!i.subscription&&!i.parent?.subscription_details?.subscription)continue;const t=totals[i.currency]??={paidMinor:0,invoices:0};t.paidMinor+=Number(i.amount_paid);t.invoices++;}if(!result.has_more)break;cursor=result.data.at(-1)?.id;if(page===9||!cursor){partial=true;break;}}
 return {days:30,totals,partial,definition:"Gross paid subscription invoices created in the last 30 days; before refunds and fees."};
}

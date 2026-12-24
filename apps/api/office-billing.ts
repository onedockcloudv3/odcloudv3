import {createHmac,timingSafeEqual} from "node:crypto";
import {stripeConfig} from "./stripe-config.ts";
import type {Pool, PoolClient} from "pg";
import {stripeRequest, startSubscriptionCheckout, processSubscriptionWebhook} from "./billing.ts";
export function officeCheckoutConfigured(){return process.env.OFFICE_BILLING_READY==="true"&&!!(process.env.STRIPE_OFFICE_WEBHOOK_SECRET||process.env.STRIPE_WEBHOOK_SECRET)&&!!stripeConfig()&&/^price_[A-Za-z0-9]+$/.test(process.env.STRIPE_PRICE_OFFICE_PREMIUM_MONTHLY??"");}
export async function officeBilling(pool:Pool,owner:string,origin:string,action:string){
 if(action==="office/billing-history"){const {rows:[customer]}=await pool.query("SELECT stripe_customer FROM office_billing_customers WHERE owner_id=$1",[owner]);if(!customer)return {invoices:[]};const result=await stripeRequest("invoices?"+new URLSearchParams({customer:customer.stripe_customer,limit:"50"}));return {invoices:result.data.map((i:any)=>({id:i.id,created:i.created,status:i.status,amountPaid:i.amount_paid,currency:i.currency,pdf:i.invoice_pdf}))};}
 if(action==="office/billing-portal"){const {rows:[customer]}=await pool.query("SELECT stripe_customer FROM office_billing_customers WHERE owner_id=$1",[owner]);if(!customer)throw Error("No Office billing account exists.");const session=await stripeRequest("billing_portal/sessions",{customer:customer.stripe_customer,return_url:origin+"/office"});return {url:session.url};}
 if(!officeCheckoutConfigured())throw Error("Office paid checkout is not enabled.");
 return startSubscriptionCheckout(pool,owner,"office",process.env.STRIPE_PRICE_OFFICE_PREMIUM_MONTHLY!,origin+"/office");
}

export function verifyOfficeWebhook(raw:Buffer,header:string,secret:string,now=Date.now()){
 const parts=header.split(",").map(v=>v.split("="));const t=parts.find(v=>v[0]==="t")?.[1];if(!t||!/^\d+$/.test(t)||Math.abs(now/1000-Number(t))>300)return false;
 const expected=createHmac("sha256",secret).update(t+".").update(raw).digest();
 return parts.some(([k,v])=>k==="v1"&&/^[a-f0-9]{64}$/i.test(v??"")&&timingSafeEqual(expected,Buffer.from(v,"hex")));
}
export async function reconcileOfficeCustomer(db:PoolClient,customer:string){
 const {rows:[account]}=await db.query("SELECT owner_id FROM office_billing_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);
 if(!account)return;
 const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("Subscription reconciliation requires pagination.");
 const matches=result.data.filter((s:any)=>(!s.metadata?.platform||s.metadata.platform==="zunko")&&s.metadata?.service==="office"&&s.metadata?.owner_id===account.owner_id&&s.items?.data?.some((i:any)=>i.price?.id===process.env.STRIPE_PRICE_OFFICE_PREMIUM_MONTHLY));
 const paid=matches.find((s:any)=>["active","trialing"].includes(s.status));const latest=paid??matches.sort((a:any,b:any)=>b.created-a.created)[0];
 if(latest){const status=paid?paid.status:["past_due","incomplete"].includes(latest.status)?latest.status:"canceled";await db.query("INSERT INTO office_subscriptions(owner_id,plan_id,status,stripe_subscription) VALUES($1,'premium',$2,$3) ON CONFLICT(owner_id) DO UPDATE SET plan_id='premium',status=EXCLUDED.status,stripe_subscription=EXCLUDED.stripe_subscription,updated_at=now()",[account.owner_id,status,latest.id]);}else await db.query("UPDATE office_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND stripe_subscription IS NOT NULL",[account.owner_id]);
}

export function processOfficeWebhook(pool:Pool,raw:Buffer,signature:string){
 return processSubscriptionWebhook(pool,raw,signature,"office",reconcileOfficeCustomer);
}

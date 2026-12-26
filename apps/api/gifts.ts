import {brandedEmail,oneDockSender} from "./email.ts";
import type {Pool,PoolClient} from "pg";
import {checkMembershipQuote} from "./family.ts";
import {giftCheckoutFields,giftQuote,giftStorageLabel} from "./gift-catalogue.ts";
import {stripeRequest} from "./billing.ts";
import {stripeConfig} from "./stripe-config.ts";
import {DriveError} from "./drive.ts";
import {folderId} from "./drive.ts";
export async function giftCheckout(db:PoolClient,owner:string,origin:string,body:Record<string,unknown>){
 if(!stripeConfig()||!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET)throw new DriveError(409,"Gift payments unavailable.");
 const id=folderId(body.id,"gift");
 const {rows:[g]}=await db.query("SELECT * FROM central_gift_subscriptions WHERE id=$1 AND purchaser_id=$2 AND status='draft' FOR UPDATE",[id,owner]);
 if(!g)throw new DriveError(404,"Gift draft unavailable.");
 const p=await giftQuote(db,g.plan_key,g.duration_months);
 checkMembershipQuote(body,p);
 if(g.checkout_id){const s=await stripeRequest("checkout/sessions/"+g.checkout_id);if(s.status==="open"&&s.url&&Number(g.amount_minor)===p.amount&&g.currency===p.currency&&s.metadata?.plan_key===g.plan_key&&s.metadata?.months===String(g.duration_months))return {url:s.url};if(s.status==="open")await stripeRequest("checkout/sessions/"+g.checkout_id+"/expire",{});else if(s.status!=="expired")throw new DriveError(409,"Existing payment is pending. Refresh before retrying.");}
 const fields=giftCheckoutFields(p,id,origin);
 const s=await stripeRequest("checkout/sessions",fields,"zunko-gift-"+id+"-"+(g.checkout_id??"initial"));
 await db.query("UPDATE central_gift_subscriptions SET checkout_id=$2,amount_minor=$3,currency=$4 WHERE id=$1",[id,s.id,p.amount,p.currency]);return {url:s.url};
}
export async function cancelGiftDraft(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"gift");
 const {rows:[g]}=await db.query("SELECT id,checkout_id FROM central_gift_subscriptions WHERE id=$1 AND purchaser_id=$2 AND status='draft' FOR UPDATE",[id,owner]);
 if(!g)throw new DriveError(404,"Unpaid gift draft unavailable.");
 if(g.checkout_id){
  const s=await stripeRequest("checkout/sessions/"+g.checkout_id);
  if(s.status==="open"){const expired=await stripeRequest("checkout/sessions/"+g.checkout_id+"/expire",{});if(expired.status!=="expired")throw new DriveError(409,"Unable to confirm cancellation.");}
  else if(s.status!=="expired")throw new DriveError(409,"Payment may be pending or completed. Refresh before retrying.");
 }
 await db.query("UPDATE central_gift_subscriptions SET status='expired' WHERE id=$1 AND purchaser_id=$2 AND status='draft'",[id,owner]);return {ok:true};
}
export async function giftEvent(db:PoolClient,type:string,object:any){
 if(type==="charge.refunded"||type==="charge.dispute.created"){
 const payment=object.payment_intent;if(typeof payment!=="string")return;
 const {rows:[g]}=await db.query("UPDATE central_gift_subscriptions SET status='refunded' WHERE stripe_payment=$1 AND status IN ('paid','redeemed','expired') RETURNING id",[payment]);
 if(g)await db.query("UPDATE central_bundle_subscriptions SET status='canceled',updated_at=now() WHERE source_key=$1 AND source='manual'",["gift:"+g.id]);return;
 }
 if(object.metadata?.platform!=="zunko"||object.metadata?.service!=="gift")return;
 if(!["checkout.session.completed","checkout.session.async_payment_succeeded"].includes(type)||object.payment_status!=="paid"||object.mode!=="payment"||typeof object.payment_intent!=="string")return;
 const payment=await stripeRequest("payment_intents/"+object.payment_intent);
 if(payment.status!=="succeeded"||payment.metadata?.platform!=="zunko"||payment.metadata?.service!=="gift"||payment.metadata?.gift_id!==object.metadata.gift_id||payment.amount_received!==object.amount_total||payment.currency!==object.currency)return;
 const charges=await stripeRequest("charges?"+new URLSearchParams({payment_intent:object.payment_intent,limit:"10"}));
 if(charges.data.some((c:any)=>c.amount_refunded>0||c.disputed))return;
 await db.query("UPDATE central_gift_subscriptions SET status='paid',stripe_payment=$2,redeem_until=now()+interval '1 year' WHERE id::text=$1 AND checkout_id=$3 AND amount_minor=$4 AND currency=$5 AND plan_key=$6 AND duration_months::text=$7 AND status='draft'",[object.metadata.gift_id,object.payment_intent,object.id,object.amount_total,object.currency,object.metadata.plan_key,object.metadata.months]);
}
export async function redeemGift(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"gift");
 const {rows:[g]}=await db.query("SELECT g.* FROM central_gift_subscriptions g JOIN users u ON lower(u.email)=g.recipient_email WHERE g.id=$1 AND u.id=$2 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND g.status='paid' AND g.redeem_until>now() FOR UPDATE OF g",[id,owner]);
 if(!g)throw new DriveError(404,"Gift unavailable for this verified account.");
 await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
 const {rows:[grant]}=await db.query("UPDATE central_gift_subscriptions SET status='redeemed',recipient_id=$2,redeemed_at=now(),access_until=GREATEST(now(),COALESCE((SELECT max(valid_until) FROM central_bundle_subscriptions WHERE owner_id=$2 AND plan_key=$3 AND source_key LIKE 'gift:%' AND status='active'),now()))+make_interval(months=>duration_months) WHERE id=$1 RETURNING access_until",[id,owner,g.plan_key]);
 await db.query("INSERT INTO central_bundle_subscriptions(owner_id,plan_key,status,source_key,source,valid_until) VALUES($1,$2,'active',$3,'manual',$4)",[owner,g.plan_key,"gift:"+id,grant.access_until]);return {ok:true,endsAt:grant.access_until};
}
export async function receivedGifts(db:Pool,owner:string){
 const {rows}=await db.query("SELECT g.id,g.plan_key,g.duration_months,g.redeem_until,p.name AS plan_name,p.storage_bytes FROM central_gift_subscriptions g LEFT JOIN central_subscription_plans p ON p.service='bundle' AND p.plan_key=g.plan_key JOIN users u ON lower(u.email)=g.recipient_email WHERE u.id=$1 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND g.status='paid' AND g.redeem_until>now()",[owner]);return {gifts:rows};
}
export function startGiftMaintenance(pool:Pool,origin:string,key:Buffer){
 let running=false;const run=async()=>{if(running)return;running=true;try{
 await pool.query("UPDATE central_gift_subscriptions SET status='expired' WHERE (status='paid' AND redeem_until<=now()) OR (status='redeemed' AND access_until<=now())");
 await pool.query("UPDATE central_bundle_subscriptions SET status='canceled',updated_at=now() WHERE source_key LIKE 'gift:%' AND status='active' AND valid_until<=now()");
 if(!process.env.RESEND_API_KEY||!process.env.ACCOUNT_EMAIL_FROM)return;
 const {rows}=await pool.query("WITH due AS (SELECT id FROM central_gift_subscriptions WHERE status='paid' AND redeem_until>now() AND delivered_at IS NULL AND (delivery_attempted_at IS NULL OR delivery_attempted_at<now()-interval '1 hour') LIMIT 20 FOR UPDATE SKIP LOCKED) UPDATE central_gift_subscriptions g SET delivery_attempted_at=now() FROM due WHERE g.id=due.id RETURNING g.id,g.recipient_email,g.duration_months,g.plan_key");
 for(const g of rows){try{const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"zunko-gift-"+g.id},body:JSON.stringify({from:oneDockSender(process.env.ACCOUNT_EMAIL_FROM!),...brandedEmail(origin,key,g.recipient_email,
    "You received a OneDock gift",
    "You received "+g.duration_months+" month(s) of "+giftStorageLabel(g.plan_key)+" OneDock Premium storage. Sign in or register with this email to redeem. No automatic renewal.",
    "Redeem gift",origin+"/storage#gift-premium")}),signal:AbortSignal.timeout(8000)});if(r.ok)await pool.query("UPDATE central_gift_subscriptions SET delivered_at=now() WHERE id=$1",[g.id]);await r.body?.cancel();}catch{console.warn("Gift delivery failed");}}
 }catch{console.warn("Gift maintenance failed");}finally{running=false;}};void run();setInterval(()=>void run(),60000).unref();
}

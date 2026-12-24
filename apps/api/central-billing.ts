import {familyEvent} from "./family.ts";
import {businessEvent} from "./business.ts";
import {giftEvent} from "./gifts.ts";
import type {Pool,PoolClient} from "pg";
import {stripeConfig} from "./stripe-config.ts";
import {verifyStripeWebhook} from "./stripe-webhook.ts";
import {startSubscriptionCheckout,stripeRequest,stripePrice,drivePlans} from "./billing.ts";
import {reconcileDriveCustomer} from "./drive-billing-webhook.ts";
import {reconcileOfficeCustomer} from "./office-billing.ts";
import {reconcile as reconcilePhotosCustomer} from "./photos-billing.ts";
import {DriveError} from "./drive.ts";
import {storageUsage} from "./drive-files.ts";
const services=["drive","office","photos","bundle","vault_shield","life_pets","life_home","life_sign","life_complete"] as const;
type Service=typeof services[number];
const tables={drive:"drive_billing_customers",office:"office_billing_customers",photos:"photos_billing_customers",bundle:"central_bundle_customers",vault_shield:"vault_shield_customers",life_pets:"life_pets_customers",life_home:"life_home_customers",life_sign:"life_sign_customers",life_complete:"life_complete_customers"} as const;
export function bundlePrice(plan:string,period:string){
 if(!["plus","premium500","premium","ultimate","ultimate3","ultimate5"].includes(plan)||!["monthly","annual"].includes(period))return undefined;
 const value=process.env["STRIPE_PRICE_BUNDLE_"+plan.toUpperCase()+"_"+period.toUpperCase()];
 return /^price_[A-Za-z0-9]+$/.test(value??"")?value:undefined;
}
async function reconcileBundle(db:PoolClient,customer:string){
 const {rows:[account]}=await db.query("SELECT owner_id FROM central_bundle_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;
 const prices=new Map<string,string>();for(const plan of ["plus","premium500","premium","ultimate","ultimate3","ultimate5"])for(const period of ["monthly","annual"]){const price=bundlePrice(plan,period);if(price){if(prices.has(price))throw Error("Duplicate bundle price");prices.set(price,plan);}}
 const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("Bundle reconciliation requires pagination");
 const seen:string[]=[];
 for(const s of result.data){if(s.metadata?.platform!=="zunko"||s.metadata?.service!=="bundle"||s.metadata?.owner_id!==account.owner_id)continue;
 const plan=s.items?.data?.length===1?prices.get(s.items.data[0].price.id):undefined;
 if(!plan)throw Error("Unknown bundle subscription price");
 seen.push(s.id);
 await db.query("INSERT INTO central_bundle_subscriptions(owner_id,plan_key,status,source_key,source,valid_until) VALUES($1,$2,$3,$4,'stripe',to_timestamp($5::double precision)) ON CONFLICT(source_key) DO UPDATE SET plan_key=EXCLUDED.plan_key,status=EXCLUDED.status,valid_until=EXCLUDED.valid_until,updated_at=now() WHERE central_bundle_subscriptions.owner_id=EXCLUDED.owner_id AND central_bundle_subscriptions.source='stripe'",[account.owner_id,plan,s.status,s.id,Number(s.current_period_end??s.items?.data?.[0]?.current_period_end)||null]);
 }
 await db.query("UPDATE central_bundle_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND source='stripe' AND NOT(source_key=ANY($2::text[])) AND status<>'canceled'",[account.owner_id,seen]);
}
export async function processCentralWebhook(pool:Pool,raw:Buffer,signature:string){
 const config=stripeConfig(),secret=(process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim();if(!config||!/^whsec_[A-Za-z0-9+\/=]+$/.test(secret))return 503;
 let event:ReturnType<typeof verifyStripeWebhook>;try{event=verifyStripeWebhook(raw,signature,secret,config.mode);}catch{return 400;}
 const giftObject=event.data?.object as any;
 if(["business","family"].includes(giftObject?.metadata?.service)&&["checkout.session.completed","checkout.session.async_payment_succeeded","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"].includes(event.type)){const db=await pool.connect();try{await db.query("BEGIN");const inserted=await db.query("INSERT INTO central_stripe_events(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id",[event.id]);if(inserted.rowCount)await (giftObject.metadata.service==="family"?familyEvent:businessEvent)(db,giftObject);await db.query("COMMIT");return 200;}catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}}
 if(giftObject?.metadata?.service==="gift"||["charge.refunded","charge.dispute.created"].includes(event.type)){const db=await pool.connect();try{await db.query("BEGIN");const inserted=await db.query("INSERT INTO central_stripe_events(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id",[event.id]);if(inserted.rowCount)await giftEvent(db,event.type,giftObject);await db.query("COMMIT");return 200;}catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}}
 if(!["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","checkout.session.completed","checkout.session.async_payment_succeeded","invoice.paid","invoice.payment_failed"].includes(event.type))return 200;
 const object=event.data?.object as {customer?:unknown;metadata?:Record<string,string>}|undefined;
 if(object?.metadata?.platform&&object.metadata.platform!=="zunko")return 200;
 const customer=object?.customer;if(typeof customer!=="string"||!/^cus_[A-Za-z0-9]+$/.test(customer))return 200;
 const db=await pool.connect();try{await db.query("BEGIN");const inserted=await db.query("INSERT INTO central_stripe_events(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id",[event.id]);
 if(inserted.rowCount){if(!object?.metadata?.service||object.metadata.service==="business")await businessEvent(db,object);if(!object?.metadata?.service||object.metadata.service==="family")await familyEvent(db,object);for(const service of services){if(object?.metadata?.service&&object.metadata.service!==service)continue;const found=await db.query("SELECT 1 FROM "+tables[service]+" WHERE stripe_customer=$1",[customer]);if(!found.rowCount)continue;await ({drive:reconcileDriveCustomer,office:reconcileOfficeCustomer,photos:reconcilePhotosCustomer,bundle:reconcileBundle,vault_shield:reconcileVaultShield,life_pets:reconcileLifePets,life_home:reconcileLifeHome,life_sign:reconcileLifeSign,life_complete:reconcileLifeComplete}[service])(db,customer);}}
 await db.query("COMMIT");return 200;}catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
}
export async function changeSubscription(pool:Pool,owner:string,origin:string,body:Record<string,unknown>){
 const service=String(body.service) as Service;if(!services.includes(service))throw new DriveError(400,"Invalid subscription service.");
 const {rows:[account]}=await pool.query("SELECT stripe_customer FROM "+tables[service]+" WHERE owner_id=$1",[owner]);if(!account)throw new DriveError(404,"No billing account exists.");
 const action=String(body.operation);if(!["manage","change","cancel","preview"].includes(action))throw new DriveError(400,"Invalid subscription operation.");
 const fields:Record<string,string>={customer:account.stripe_customer,return_url:origin+"/account"};
 if(action!=="manage"){
 const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer:account.stripe_customer,status:"all",limit:"100"}));
 const candidates=result.data.filter((s:any)=>["active","trialing","past_due"].includes(s.status)&&s.metadata?.platform==="zunko"&&s.metadata?.service===service&&s.metadata?.owner_id===owner);
 if(result.has_more||candidates.length!==1)throw new DriveError(409,"Manage subscriptions through the billing portal.");
 const sub=candidates[0];if(action==="cancel"){fields["flow_data[type]"]="subscription_cancel";fields["flow_data[subscription_cancel][subscription]"]=sub.id;}
 else {const plan=String(body.plan),period=String(body.period);const price=service==="drive"?stripePrice(plan,period):service==="bundle"?bundlePrice(plan,period):undefined;
 if(!price||sub.items?.data?.length!==1)throw new DriveError(400,"Selected plan change is unavailable.");
 const monthly=period==="monthly";
 let amount:number|undefined,currency:string|undefined;
 if(service==="bundle"){const {rows:[p]}=await pool.query("SELECT currency,monthly_minor,annual_minor FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1 AND enabled AND NOT draft",[plan]);if(!p)throw new DriveError(409,"Bundle sales are disabled.");amount=monthly?p.monthly_minor:p.annual_minor;currency=p.currency;}
 else {const p=drivePlans.find(x=>x.id===plan);amount=monthly?p?.monthly:p?.annual;currency="USD";}
 const target=service==="bundle"?(await pool.query("SELECT storage_bytes FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1",[plan])).rows[0]?.storage_bytes:drivePlans.find(p=>p.id===plan)?.bytes;
 const usage=await storageUsage(pool,owner);
 if(target==null||!usage||BigInt(usage.used_bytes)>BigInt(target))throw new DriveError(409,"Your current storage usage exceeds the selected plan. Free up space before changing plans.");
 const actual=await stripeRequest("prices/"+price);
 if(!currency||!actual.active||actual.unit_amount!==amount||actual.currency!==currency.toLowerCase()||actual.recurring?.interval!==(monthly?"month":"year")||actual.recurring?.interval_count!==1)throw new DriveError(409,"Configured price does not match catalogue.");
 const item=sub.items.data[0];
 const currentPrice=item.price;
 const currentPlan=service==="bundle"?(await pool.query("SELECT plan_key,storage_bytes FROM central_subscription_plans WHERE service='bundle'")).rows.find(p=>["monthly","annual"].some(term=>bundlePrice(p.plan_key,term)===currentPrice.id)):drivePlans.find(p=>["monthly","annual"].some(term=>stripePrice(p.id,term)===currentPrice.id));
 const currentBytes=service==="bundle"?currentPlan?.storage_bytes:currentPlan?.bytes;
 if(currentBytes==null)throw new DriveError(409,"Current plan could not be verified.");
 const downgrade=BigInt(target)<BigInt(currentBytes);
 const end=Number(item.current_period_end??sub.current_period_end);
 if(action==="preview"){
 if(downgrade)return {downgrade:true,effectiveAt:end,amountDue:0,currency:actual.currency};
 const preview=await stripeRequest("invoices/create_preview",{customer:account.stripe_customer,subscription:sub.id,"subscription_details[items][0][id]":item.id,"subscription_details[items][0][price]":price,"subscription_details[items][0][quantity]":"1","subscription_details[proration_behavior]":"always_invoice"});
 return {downgrade:false,amountDue:preview.amount_due,currency:preview.currency};
 }
 if(downgrade){
 if(sub.schedule||sub.cancel_at_period_end||sub.status!=="active"||!Number.isFinite(end)||end<=Date.now()/1000)throw new DriveError(409,"Existing scheduled change or inactive subscription. Contact support.");
 const schedule=await stripeRequest("subscription_schedules",{from_subscription:sub.id},"zunko-schedule-"+sub.id+"-"+end);
 const start=Number(schedule.current_phase?.start_date);
 if(!Number.isFinite(start))throw new DriveError(409,"Unable to verify billing period.");
 await stripeRequest("subscription_schedules/"+schedule.id,{end_behavior:"release",proration_behavior:"none","phases[0][start_date]":String(start),"phases[0][end_date]":String(end),"phases[0][items][0][price]":currentPrice.id,"phases[0][items][0][quantity]":"1","phases[0][proration_behavior]":"none","phases[1][items][0][price]":price,"phases[1][items][0][quantity]":"1","phases[1][iterations]":"1","phases[1][proration_behavior]":"none"},"zunko-downgrade-"+schedule.id+"-"+price);
 return {url:origin+"/storage?billing=scheduled"};
 }
 if(sub.items.data[0].price?.id===price){const session=await stripeRequest("billing_portal/sessions",fields);return {url:session.url};}
 fields["flow_data[type]"]="subscription_update_confirm";fields["flow_data[subscription_update_confirm][subscription]"]=sub.id;fields["flow_data[subscription_update_confirm][items][0][id]"]=sub.items.data[0].id;fields["flow_data[subscription_update_confirm][items][0][price]"]=price;fields["flow_data[subscription_update_confirm][items][0][quantity]"]="1";
 }
 }
 const session=await stripeRequest("billing_portal/sessions",fields);return {url:session.url};
}

export async function bundleCatalogue(pool:Pool){
 const {rows}=await pool.query("SELECT p.plan_key,p.name,p.description,p.currency,p.monthly_minor,p.annual_minor,p.storage_bytes,ARRAY(SELECT application FROM central_bundle_entitlements e WHERE e.plan_key=p.plan_key ORDER BY application) AS applications FROM central_subscription_plans p WHERE p.service='bundle' AND p.enabled AND NOT p.draft ORDER BY p.storage_bytes");
 const ready=!!stripeConfig()&&/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim());
 return {plans:rows.map(p=>({...p,monthlyAvailable:ready&&!!bundlePrice(p.plan_key,"monthly")&&p.monthly_minor!=null,annualAvailable:ready&&!!bundlePrice(p.plan_key,"annual")&&p.annual_minor!=null}))};
}
export async function bundleCheckout(pool:Pool,owner:string,origin:string,body:Record<string,unknown>){
 const plan=String(body.plan),period=String(body.period),price=bundlePrice(plan,period);
 if(!stripeConfig()||!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET||!price)throw new DriveError(409,"Bundle checkout unavailable.");
 const {rows:[p]}=await pool.query("SELECT currency,monthly_minor,annual_minor FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1 AND enabled AND NOT draft",[plan]);
 const amount=period==="monthly"?p?.monthly_minor:p?.annual_minor;
 if(!p||amount==null||amount<=0||body.amount!==amount||body.currency!==p.currency||body.acceptRenewal!==true)throw new DriveError(409,"Confirm the current price and renewal terms.");
 const actual=await stripeRequest("prices/"+price);
 if(!actual.active||actual.unit_amount!==amount||actual.currency!==p.currency.toLowerCase()||actual.recurring?.interval!==(period==="monthly"?"month":"year")||actual.recurring?.interval_count!==1)throw new DriveError(409,"Configured price does not match catalogue.");
 const discount=body.discount===true;
 if(discount){
  if(plan!=="plus"||period!=="monthly"||body.review!==true)throw new DriveError(400,"The launch offer is only available on the 100 GB monthly plan.");
  const used=await pool.query("SELECT 1 FROM central_bundle_subscriptions WHERE owner_id=$1 AND source='stripe' LIMIT 1",[owner]);
  if(used.rowCount)throw new DriveError(409,"The OneDock launch offer is only available to first-time paid members.");
 }
 const promotions=await pool.query("SELECT 1 FROM central_promotions WHERE active AND expires_at>now() LIMIT 1");
 return startSubscriptionCheckout(pool,owner,"bundle",price,origin+(body.review===true?"/storage/checkout":"/account"),{promotions:!!promotions.rowCount,...(body.review===true?{review:{plan,period,discount}}:{})});
}


function stripePriceId(value:string|undefined){return (value??"").trim().replace(/^["']|["']$/g,"");}
export function lifeBillingIssue(priceEnv:string){
  if(process.env.STRIPE_BILLING_READY!=="true")return "STRIPE_BILLING_READY must be true.";
  const price=stripePriceId(process.env[priceEnv]);
  if(!price)return priceEnv+" is empty. Paste the Stripe price ID, starting with price_.";
  if(price.startsWith("prod_"))return priceEnv+" is a product ID. Paste the price ID, starting with price_.";
  if(!/^price_[A-Za-z0-9]+$/.test(price))return priceEnv+" must be a Stripe price ID such as price_123.";
  const central=(process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim();
  if(!/^whsec_[A-Za-z0-9+\/=]+$/.test(central))return "STRIPE_CENTRAL_WEBHOOK_SECRET is missing or invalid.";
  try{stripeConfig();}catch(e){return e instanceof Error?e.message:"Stripe is not configured.";}
  return "";
}
export function petsPrice(){const id=stripePriceId(process.env.STRIPE_PRICE_LIFE_PETS_MONTHLY);return /^price_[A-Za-z0-9]+$/.test(id)?id:undefined;}
export function petsBillingReady(){if(process.env.STRIPE_BILLING_READY!=="true"||!petsPrice()||!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))return false;try{return Boolean(stripeConfig());}catch{return false;}}
async function reconcileLifePets(db:PoolClient,customer:string){const {rows:[account]}=await db.query("SELECT owner_id FROM life_pets_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;const price=petsPrice();if(!price)throw Error("OneDock Pets price is not configured.");const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("OneDock Pets reconciliation requires pagination");const seen:string[]=[];for(const sub of result.data){if(sub.metadata?.platform!=="zunko"||sub.metadata?.service!=="life_pets"||sub.metadata?.owner_id!==account.owner_id)continue;if(sub.items?.data?.length!==1||sub.items.data[0].price.id!==price)throw Error("Unknown OneDock Pets price");seen.push(sub.id);await db.query("INSERT INTO life_pets_subscriptions(owner_id,source_key,status,valid_until) VALUES($1,$2,$3,to_timestamp($4::double precision)) ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status,valid_until=EXCLUDED.valid_until,updated_at=now() WHERE life_pets_subscriptions.owner_id=EXCLUDED.owner_id",[account.owner_id,sub.id,sub.status,Number(sub.current_period_end??sub.items.data[0].current_period_end)||null]);}await db.query("UPDATE life_pets_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND NOT(source_key=ANY($2::text[])) AND status<>'canceled'",[account.owner_id,seen]);}
export async function petsCheckout(pool:Pool,owner:string,origin:string){const price=petsPrice();if(!price)throw new DriveError(503,"STRIPE_PRICE_LIFE_PETS_MONTHLY is missing or not a Stripe price.");if(process.env.STRIPE_BILLING_READY!=="true")throw new DriveError(503,"STRIPE_BILLING_READY must be true.");if(!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))throw new DriveError(503,"STRIPE_CENTRAL_WEBHOOK_SECRET is missing or invalid.");try{stripeConfig();}catch(e){throw new DriveError(503,e instanceof Error?e.message:"Stripe is not configured.");}const actual=await stripeRequest("prices/"+price);if(!actual.active||actual.currency!=="usd"||actual.unit_amount!==199||actual.recurring?.interval!=="month"||actual.recurring?.interval_count!==1)throw new DriveError(409,"OneDock Pets Stripe price must be $1.99 USD per month.");return startSubscriptionCheckout(pool,owner,"life_pets",price,origin+"/life/pets",{trialDays:3});}
export function homePrice(){const id=stripePriceId(process.env.STRIPE_PRICE_LIFE_HOME_MONTHLY);return /^price_[A-Za-z0-9]+$/.test(id)?id:undefined;}
export function homeBillingReady(){if(process.env.STRIPE_BILLING_READY!=="true"||!homePrice()||!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))return false;try{return Boolean(stripeConfig());}catch{return false;}}
async function reconcileLifeHome(db:PoolClient,customer:string){const {rows:[account]}=await db.query("SELECT owner_id FROM life_home_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;const price=homePrice();if(!price)throw Error("OneDock Home price is not configured.");const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("OneDock Home reconciliation requires pagination");const seen:string[]=[];for(const sub of result.data){if(sub.metadata?.platform!=="zunko"||sub.metadata?.service!=="life_home"||sub.metadata?.owner_id!==account.owner_id)continue;if(sub.items?.data?.length!==1||sub.items.data[0].price.id!==price)throw Error("Unknown OneDock Home price");seen.push(sub.id);await db.query("INSERT INTO life_home_subscriptions(owner_id,source_key,status,valid_until) VALUES($1,$2,$3,to_timestamp($4::double precision)) ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status,valid_until=EXCLUDED.valid_until,updated_at=now() WHERE life_home_subscriptions.owner_id=EXCLUDED.owner_id",[account.owner_id,sub.id,sub.status,Number(sub.current_period_end??sub.items.data[0].current_period_end)||null]);}await db.query("UPDATE life_home_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND NOT(source_key=ANY($2::text[])) AND status<>'canceled'",[account.owner_id,seen]);}
export async function homeCheckout(pool:Pool,owner:string,origin:string){const price=homePrice();if(!price)throw new DriveError(503,"OneDock Home price ID is missing or not a Stripe price.");if(process.env.STRIPE_BILLING_READY!=="true")throw new DriveError(503,"STRIPE_BILLING_READY must be true.");if(!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))throw new DriveError(503,"STRIPE_CENTRAL_WEBHOOK_SECRET is missing or invalid.");try{stripeConfig();}catch(e){throw new DriveError(503,e instanceof Error?e.message:"Stripe is not configured.");}const actual=await stripeRequest("prices/"+price);if(!actual.active||actual.currency!=="usd"||actual.unit_amount!==199||actual.recurring?.interval!=="month"||actual.recurring?.interval_count!==1)throw new DriveError(409,"OneDock Home Stripe price must be $1.99 USD per month.");return startSubscriptionCheckout(pool,owner,"life_home",price,origin+"/life/home",{trialDays:3});}
export function signPrice(){const id=stripePriceId(process.env.STRIPE_PRICE_LIFE_SIGN_MONTHLY);return /^price_[A-Za-z0-9]+$/.test(id)?id:undefined;}
export function signBillingReady(){if(process.env.STRIPE_BILLING_READY!=="true"||!signPrice()||!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))return false;try{return Boolean(stripeConfig());}catch{return false;}}
async function reconcileLifeSign(db:PoolClient,customer:string){const {rows:[account]}=await db.query("SELECT owner_id FROM life_sign_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;const price=signPrice();if(!price)throw Error("OneDock Sign price is not configured.");const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("OneDock Sign reconciliation requires pagination");const seen:string[]=[];for(const sub of result.data){if(sub.metadata?.platform!=="zunko"||sub.metadata?.service!=="life_sign"||sub.metadata?.owner_id!==account.owner_id)continue;if(sub.items?.data?.length!==1||sub.items.data[0]?.price?.id!==price)throw Error("Unknown OneDock Sign price");seen.push(sub.id);await db.query("INSERT INTO life_sign_subscriptions(owner_id,source_key,status,valid_until) VALUES($1,$2,$3,to_timestamp($4::double precision)) ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status,valid_until=EXCLUDED.valid_until,updated_at=now() WHERE life_sign_subscriptions.owner_id=EXCLUDED.owner_id",[account.owner_id,sub.id,sub.status,Number(sub.current_period_end??sub.items.data[0].current_period_end)||null]);}await db.query("UPDATE life_sign_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND NOT(source_key=ANY($2::text[])) AND status<>'canceled'",[account.owner_id,seen]);}
export async function signCheckout(pool:Pool,owner:string,origin:string){const price=signPrice();if(!price)throw new DriveError(503,"STRIPE_PRICE_LIFE_SIGN_MONTHLY is missing or not a Stripe price.");if(process.env.STRIPE_BILLING_READY!=="true")throw new DriveError(503,"STRIPE_BILLING_READY must be true.");if(!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))throw new DriveError(503,"STRIPE_CENTRAL_WEBHOOK_SECRET is missing or invalid.");try{stripeConfig();}catch(e){throw new DriveError(503,e instanceof Error?e.message:"Stripe is not configured.");}const actual=await stripeRequest("prices/"+price);if(!actual.active||actual.currency!=="usd"||actual.unit_amount!==399||actual.recurring?.interval!=="month"||actual.recurring?.interval_count!==1)throw new DriveError(409,"OneDock Sign Stripe price must be $3.99 USD per month.");return startSubscriptionCheckout(pool,owner,"life_sign",price,origin+"/sign",{trialDays:3});}
export async function signBillingStatus(pool:Pool,owner:string){const {rows:[sub]}=await pool.query("SELECT status,valid_until FROM life_sign_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[owner]);return {available:signBillingReady(),active:!!sub,status:sub?.status??"inactive",validUntil:sub?.valid_until??null,priceUsd:3.99,trialDays:3};}
export function shieldPrice(period:string){if(!["monthly","annual"].includes(period))return undefined;const id=process.env["STRIPE_PRICE_VAULT_SHIELD_"+period.toUpperCase()];return /^price_[A-Za-z0-9]+$/.test(id??"")?id:undefined;}
export function shieldBillingReady(){if(process.env.STRIPE_BILLING_READY!=="true"||!shieldPrice("monthly")||!shieldPrice("annual")||!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))return false;try{return Boolean(stripeConfig());}catch{return false;}}
async function reconcileVaultShield(db:PoolClient,customer:string){const {rows:[account]}=await db.query("SELECT owner_id FROM vault_shield_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("Vault Shield reconciliation requires pagination");const seen:string[]=[];for(const sub of result.data){if(sub.metadata?.platform!=="zunko"||sub.metadata?.service!=="vault_shield"||sub.metadata?.owner_id!==account.owner_id)continue;if(sub.items?.data?.length!==1||!["monthly","annual"].some(p=>shieldPrice(p)===sub.items.data[0].price.id))throw Error("Unknown Vault Shield price");seen.push(sub.id);await db.query("INSERT INTO vault_shield_subscriptions(owner_id,source_key,status,valid_until) VALUES($1,$2,$3,to_timestamp($4::double precision)) ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status,valid_until=EXCLUDED.valid_until WHERE vault_shield_subscriptions.owner_id=EXCLUDED.owner_id",[account.owner_id,sub.id,sub.status,Number(sub.current_period_end??sub.items.data[0].current_period_end)||null]);}await db.query("UPDATE vault_shield_subscriptions SET status='canceled' WHERE owner_id=$1 AND NOT(source_key=ANY($2::text[]))",[account.owner_id,seen]);}
export async function shieldCheckout(pool:Pool,owner:string,origin:string,period:string){const price=shieldPrice(period);if(!price||!shieldBillingReady())throw new DriveError(503,"Vault Shield checkout is not fully configured. Please contact support.");const actual=await stripeRequest("prices/"+price);if(!actual.active||actual.currency!=="usd"||actual.unit_amount!==(period==="monthly"?199:1999)||actual.recurring?.interval!==(period==="monthly"?"month":"year")||actual.recurring?.interval_count!==1)throw new DriveError(409,"Vault Shield price mismatch.");return startSubscriptionCheckout(pool,owner,"vault_shield",price,origin+"/storage");}

export function lifeCompletePrice(period:string){if(!["monthly","annual"].includes(period))return undefined;const id=process.env["STRIPE_PRICE_LIFE_COMPLETE_"+period.toUpperCase()];return /^price_[A-Za-z0-9]+$/.test(id??"")?id:undefined;}
export function lifeCompleteBillingReady(){if(process.env.STRIPE_BILLING_READY!=="true"||!lifeCompletePrice("monthly")||!lifeCompletePrice("annual")||!/^whsec_[A-Za-z0-9+\/=]+$/.test((process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"").trim()))return false;try{return Boolean(stripeConfig());}catch{return false;}}
async function reconcileLifeComplete(db:PoolClient,customer:string){const {rows:[account]}=await db.query("SELECT owner_id FROM life_complete_customers WHERE stripe_customer=$1 FOR UPDATE",[customer]);if(!account)return;const result=await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));if(result.has_more)throw Error("Life Complete reconciliation requires pagination");const seen:string[]=[];for(const sub of result.data){if(sub.metadata?.platform!=="zunko"||sub.metadata?.service!=="life_complete"||sub.metadata?.owner_id!==account.owner_id)continue;if(sub.items?.data?.length!==1||!["monthly","annual"].some(p=>lifeCompletePrice(p)===sub.items.data[0].price.id))throw Error("Unknown Life Complete price");seen.push(sub.id);await db.query("INSERT INTO life_complete_subscriptions(owner_id,source_key,status,valid_until) VALUES($1,$2,$3,to_timestamp($4::double precision)) ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status,valid_until=EXCLUDED.valid_until,updated_at=now() WHERE life_complete_subscriptions.owner_id=EXCLUDED.owner_id",[account.owner_id,sub.id,sub.status,Number(sub.current_period_end??sub.items.data[0].current_period_end)||null]);}await db.query("UPDATE life_complete_subscriptions SET status='canceled',updated_at=now() WHERE owner_id=$1 AND NOT(source_key=ANY($2::text[])) AND status<>'canceled'",[account.owner_id,seen]);}
export async function lifeCompleteStatus(pool:Pool,owner:string){const {rows:[row]}=await pool.query("SELECT status FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[owner]);return {active:!!row,status:row?.status??null,available:lifeCompleteBillingReady(),periods:lifeCompleteBillingReady()?["monthly","annual"]:[]};}
export async function lifeCompleteCheckout(pool:Pool,owner:string,origin:string,period:string){const price=lifeCompletePrice(period);if(!price||!lifeCompleteBillingReady())throw new DriveError(503,"Life Complete checkout is not fully configured yet.");const actual=await stripeRequest("prices/"+price);const expected=period==="monthly"?999:9999;if(!actual.active||actual.currency!=="usd"||actual.unit_amount!==expected||actual.recurring?.interval!==(period==="monthly"?"month":"year")||actual.recurring?.interval_count!==1)throw new DriveError(409,"Life Complete Stripe price must be $9.99 USD per month or $99.99 USD per year.");return startSubscriptionCheckout(pool,owner,"life_complete",price,origin+"/addons",{});}

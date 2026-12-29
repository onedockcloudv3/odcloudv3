import type {Pool, PoolClient} from "pg";
import {defaultDriveQuotaBytes, storageUsage} from "./drive-files.ts";
import {stripeConfig} from "./stripe-config.ts";
import {verifyStripeWebhook} from "./stripe-webhook.ts";

const driveCurrency = "usd";

export const drivePlans = [
  {id:"free", name:"Free", bytes:defaultDriveQuotaBytes, monthly:0, annual:0},
  {id:"plus", name:"Plus", bytes:107374182400, monthly:299, annual:2990},
  {id:"premium", name:"Premium", bytes:1073741824000, monthly:799, annual:7990},
  {id:"ultimate", name:"Ultimate", bytes:2147483648000, monthly:1299, annual:12990},
] as const;

function driveWebhookSecret(officeSecret: string) {
  const dedicated = process.env.STRIPE_DRIVE_WEBHOOK_SECRET ?? "";
  if (dedicated && dedicated !== officeSecret && /^whsec_[A-Za-z0-9+\/=]+$/.test(dedicated)) return dedicated;
  const shared = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  return /^whsec_[A-Za-z0-9+\/=]+$/.test(shared) ? shared : "";
}

function billingConfigured() {
  if (process.env.STRIPE_BILLING_READY !== "true") return false;
  const config = stripeConfig();
  return Boolean(config && driveWebhookSecret(process.env.STRIPE_OFFICE_WEBHOOK_SECRET || config.webhook));
}

export async function billingOverview(pool: Pool, owner: string) {
  const quota = await storageUsage(pool, owner);
  const {rows:subscriptions} = await pool.query<{plan_id:string;status:string}>(`
    SELECT plan_key AS plan_id, status FROM drive_billing_subscriptions
    WHERE owner_id = $1 AND status NOT IN ('canceled', 'incomplete_expired')
    UNION ALL
    SELECT s.plan_id, s.status FROM subscriptions s JOIN plans p ON p.id = s.plan_id
    WHERE s.owner_id = $1 AND p.service_key = 'drive'
      AND s.status NOT IN ('canceled', 'incomplete_expired')
      AND NOT EXISTS (SELECT 1 FROM drive_billing_subscriptions WHERE owner_id = $1)`, [owner]);
  const checkoutEnabled = billingConfigured();
  const plans = drivePlans.map(plan => ({...plan, periods: checkoutEnabled ? ["monthly","annual"].filter(period => stripePrice(plan.id,period)) : []}));
  return {plans, currency:driveCurrency.toUpperCase(), checkoutEnabled, subscriptions, storage:{limitBytes:Number(quota.limit_bytes), usedBytes:Number(quota.used_bytes)}};
}

export const studentDrivePlans = [
  {id:"student500", name:"500 GB Student", bytes:536870912000, monthly:399},
  {id:"student1tb", name:"1 TB Student", bytes:1099511627776, monthly:799},
  {id:"student2tb", name:"2 TB Student", bytes:2199023255552, monthly:1299},
] as const;
export function studentDrivePrice(plan:string) {
  if (!studentDrivePlans.some(item => item.id === plan)) return undefined;
  const suffix = plan === "student500" ? "500GB" : plan === "student1tb" ? "1TB" : "2TB";
  const id = process.env["STRIPE_PRICE_STUDENT_"+suffix+"_MONTHLY"];
  return /^price_[A-Za-z0-9]+$/.test(id ?? "") ? id : undefined;
}
export function stripePrice(plan:string, period:string) {
  if (!["plus","premium","ultimate"].includes(plan) || !["monthly","annual"].includes(period)) return undefined;
  const id = process.env["STRIPE_PRICE_"+plan.toUpperCase()+"_"+period.toUpperCase()];
  return /^price_[A-Za-z0-9]+$/.test(id ?? "") ? id : undefined;
}

export async function stripeRequest(path:string, fields?:Record<string,string>, idempotencyKey?:string) {
  const config = stripeConfig();
  if (!config) throw new Error("Stripe billing is unavailable.");
  const response = await fetch("https://api.stripe.com/v1/"+path, {
    method:fields?"POST":"GET",
    headers:{Authorization:"Bearer "+config.secret,
      ...(fields?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
      ...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{})},
    body:fields?new URLSearchParams(fields):undefined,signal:AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Billing provider request failed.");
  return await response.json();
}

export async function billingPortal(pool:Pool,owner:string,origin:string) {
  const {rows:[customer]}=await pool.query<{stripe_customer:string}>("SELECT stripe_customer FROM drive_billing_customers WHERE owner_id=$1",[owner]);
  if(!customer)throw new Error("No billing account exists.");
  const session=await stripeRequest("billing_portal/sessions",{customer:customer.stripe_customer,return_url:origin+"/account"});
  return {url:session.url};
}

export async function billingHistory(pool:Pool,owner:string) {
  const {rows:[customer]}=await pool.query<{stripe_customer:string}>("SELECT stripe_customer FROM drive_billing_customers WHERE owner_id=$1",[owner]);
  if(!customer)return {invoices:[]};
  const result=await stripeRequest("invoices?"+new URLSearchParams({customer:customer.stripe_customer,limit:"50"}));
  return {invoices:result.data.map((invoice:{id:string;created:number;status:string;amount_paid:number;currency:string;invoice_pdf:string|null})=>({id:invoice.id,created:invoice.created,status:invoice.status,amountPaid:invoice.amount_paid,currency:invoice.currency,pdf:invoice.invoice_pdf}))};
}

export async function startSubscriptionCheckout(pool:Pool, owner:string, service:"drive"|"office"|"photos"|"bundle"|"vault_shield"|"life_pets"|"life_home"|"life_sign"|"life_complete"|"life_estate"|"life_motor"|"life_finance"|"life_travel"|"life_heritage"|"life_kitchen"|"pos_plus"|"pulsedeck", price:string, returnUrl:string, options:{promotions?:boolean;trialDays?:number;review?:{plan:string;period:string;discount:boolean}}={}) {
  const customerTables = {drive:"drive_billing_customers",office:"office_billing_customers",photos:"photos_billing_customers",bundle:"central_bundle_customers",vault_shield:"vault_shield_customers",life_pets:"life_pets_customers",life_home:"life_home_customers",life_sign:"life_sign_customers",life_complete:"life_complete_customers",life_estate:"life_estate_customers",life_motor:"life_motor_customers",life_finance:"life_finance_customers",life_travel:"life_travel_customers",life_heritage:"life_heritage_customers",life_kitchen:"life_kitchen_customers",pos_plus:"pos_plus_customers",pulsedeck:"pulsedeck_billing_customers"} as const;
  const table = customerTables[service];
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
    let {rows:[account]} = await db.query<{stripe_customer:string}>(`SELECT stripe_customer FROM ${table} WHERE owner_id=$1`,[owner]);
    if (!account) {
      const created = await stripeRequest("customers", {
        "metadata[owner_id]":owner,"metadata[service]":service,"metadata[platform]":"zunko",
      }, `zunko-${service}-customer-${owner}`);
      account = {stripe_customer:created.id};
      await db.query(`INSERT INTO ${table}(owner_id,stripe_customer) VALUES($1,$2)`,[owner,created.id]);
    }
    const customer = account.stripe_customer;
    const previous = await stripeRequest("checkout/sessions?"+new URLSearchParams({customer,limit:"1"}));
    const sessions = await stripeRequest("checkout/sessions?"+new URLSearchParams({customer,status:"open",limit:"100"}));
    if (sessions.has_more || sessions.data.length > 1) throw new Error("Multiple open checkout sessions; please contact support.");
    const open = sessions.data[0];
    if (open?.url) {
      if (options.review) {
        const same = open.metadata?.review_price === price && open.metadata?.review_discount === String(options.review.discount);
        if (same) { await db.query("COMMIT"); return {url:open.url}; }
        await stripeRequest("checkout/sessions/"+open.id+"/expire", {});
      } else if(service==="bundle"||service==="vault_shield") {
        // A user returning from Stripe's cancel URL can still have an open
        // Checkout Session. Expire it before creating a fresh attempt.
        await stripeRequest("checkout/sessions/"+open.id+"/expire", {});
      } else {
        await db.query("COMMIT");
        return {url:open.url};
      }
    }
    const subscriptions = await stripeRequest("subscriptions?"+new URLSearchParams({customer,status:"all",limit:"100"}));
    if (subscriptions.has_more || subscriptions.data.some((s:{status:string})=>!["canceled","incomplete_expired"].includes(s.status))) {
      throw new Error("Manage your existing subscription through the billing portal.");
    }
    if((["bundle","life_pets","life_home","life_sign","life_estate","life_motor","life_finance","life_travel","life_heritage","life_kitchen","pos_plus","pulsedeck"].includes(service))&&options.trialDays&&subscriptions.data.length)throw new Error("A Stripe trial has already been used.");
    const review = options.review;
    const coupon = review?.discount ? (service==="bundle"&&review.plan==="plus"&&review.period==="monthly" ? await checkoutLaunchCoupon() : await checkoutSavingCoupon()) : undefined;
    const reviewUrl = review ? returnUrl + "?" + new URLSearchParams({service,plan:review.plan,period:review.period}) : returnUrl;
    const separator = review ? "&" : "?";
    const session = await stripeRequest("checkout/sessions", {
      customer,mode:"subscription",...(["bundle","life_pets","life_home","life_sign","life_estate","life_motor","life_finance","life_travel","life_heritage","life_kitchen","pos_plus","pulsedeck"].includes(service)?{payment_method_collection:"always"}:{}),...(coupon?{"discounts[0][coupon]":coupon}:options.promotions?{allow_promotion_codes:"true"}:{}),...(options.trialDays&&subscriptions.data.length===0?{"subscription_data[trial_period_days]":String(options.trialDays)}:{}),"line_items[0][price]":price,"line_items[0][quantity]":"1",
      "metadata[platform]":service==="pulsedeck"?"onedock":"zunko","metadata[service]":service,
      ...(review?{"metadata[review_price]":price,"metadata[review_discount]":String(review.discount)}:{}),
      "subscription_data[metadata][platform]":service==="pulsedeck"?"onedock":"zunko","subscription_data[metadata][service]":service,
      "subscription_data[metadata][owner_id]":owner,
      success_url:reviewUrl+separator+"billing=success",cancel_url:reviewUrl+separator+"billing=cancelled"+(review?.discount?"&discount=used":""),
    }, `zunko-${service}-checkout-${customer}-${previous.data[0]?.id ?? "initial"}${review?"-"+price+"-"+String(review.discount):""}`);
    await db.query("COMMIT");
    return {url:session.url};
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

// Server-owned first-month launch coupon: the client cannot set the percentage or coupon ID.
export async function checkoutLaunchCoupon() {
  const id = "zunko_launch_50_first_month_v1";
  let coupon;
  try { coupon = await stripeRequest("coupons/"+id); }
  catch {
    try { coupon = await stripeRequest("coupons", {id,name:"OneDock 100 GB launch offer",percent_off:"50",duration:"once"}, "zunko-launch-50-first-month-v1"); }
    catch { coupon = await stripeRequest("coupons/"+id); }
  }
  if (coupon.id !== id || coupon.valid !== true || coupon.percent_off !== 50 || coupon.duration !== "once") throw new Error("OneDock launch offer is unavailable.");
  return id;
}

// Server-owned coupon: the client cannot set the percentage or coupon ID.
export async function checkoutSavingCoupon() {
  const id = "zunko_checkout_save10_v1";
  let coupon;
  try { coupon = await stripeRequest("coupons/"+id); }
  catch {
    try { coupon = await stripeRequest("coupons", {id,name:"OneDock checkout saving",percent_off:"10",duration:"once"}, "zunko-checkout-saving-v1"); }
    catch { coupon = await stripeRequest("coupons/"+id); }
  }
  if (coupon.id !== id || coupon.valid !== true || coupon.percent_off !== 10 || coupon.duration !== "once") throw new Error("Checkout saving is unavailable.");
  return id;
}

export async function startCheckout(pool:Pool,owner:string,origin:string,plan:string,period:string,body?:Record<string,unknown>) {
  if (!billingConfigured()) throw new Error("Paid checkout is not enabled.");
  const selected = drivePlans.find(tier => tier.id === plan);
  const price = stripePrice(plan,period);
  if (!price || !selected) throw new Error("This plan is not available for checkout.");
  const stripePlan = await stripeRequest("prices/" + price);
  const monthly = period === "monthly";
  if (!stripePlan.active || stripePlan.currency !== driveCurrency ||
      stripePlan.unit_amount !== (monthly ? selected.monthly : selected.annual) ||
      stripePlan.recurring?.interval !== (monthly ? "month" : "year") ||
      stripePlan.recurring?.interval_count !== 1) {
    throw new Error("Configured Stripe price does not match this Drive plan.");
  }
  if (body?.review === true) {
    if (body.amount !== (monthly ? selected.monthly : selected.annual) || body.currency !== driveCurrency.toUpperCase() || body.acceptRenewal !== true) throw new Error("Confirm the current price and renewal terms.");
    return startSubscriptionCheckout(pool,owner,"drive",price,origin+"/storage/checkout",{review:{plan,period,discount:body.discount===true}});
  }
  return startSubscriptionCheckout(pool,owner,"drive",price,origin+"/account");
}


export async function startStudentCheckout(pool:Pool,owner:string,origin:string,plan:string) {
  if (!billingConfigured()) throw new Error("Paid checkout is not enabled.");
  const selected = studentDrivePlans.find(item => item.id === plan);
  const price = studentDrivePrice(plan);
  if (!selected || !price) throw new Error("This student plan is not configured for checkout.");
  const {rows:[verification]} = await pool.query(
    "SELECT status FROM student_verifications WHERE owner_id=$1 ORDER BY submitted_at DESC LIMIT 1", [owner]);
  if (verification?.status !== "approved") throw new Error("Student verification approval is required before purchasing a discounted plan.");
  const stripePlan = await stripeRequest("prices/"+price);
  if (!stripePlan.active || stripePlan.currency !== driveCurrency || stripePlan.unit_amount !== selected.monthly ||
      stripePlan.recurring?.interval !== "month" || stripePlan.recurring?.interval_count !== 1) {
    throw new Error("Configured Stripe student price does not match this offer.");
  }
  return startSubscriptionCheckout(pool,owner,"drive",price,origin+"/student/portal",{
    review:{plan,period:"monthly",discount:false},
  });
}
export async function processSubscriptionWebhook(pool:Pool,raw:Buffer,signature:string,service:"drive"|"office"|"photos",reconcile:(db:PoolClient,customer:string)=>Promise<void>) {
  const config = stripeConfig();
  if (!config) return 503;
  const officeSecret = process.env.STRIPE_OFFICE_WEBHOOK_SECRET || config.webhook;
  const secret = service === "office" ? officeSecret : service==="photos"?((process.env.STRIPE_PHOTOS_WEBHOOK_SECRET!==officeSecret&&process.env.STRIPE_PHOTOS_WEBHOOK_SECRET!==process.env.STRIPE_DRIVE_WEBHOOK_SECRET)?process.env.STRIPE_PHOTOS_WEBHOOK_SECRET??"":""):driveWebhookSecret(officeSecret);
  if (!/^whsec_[A-Za-z0-9+\/=]+$/.test(secret)) return 503;
  let event:ReturnType<typeof verifyStripeWebhook>;
  try { event = verifyStripeWebhook(raw,signature,secret,config.mode); } catch { return 400; }
  if (!["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","checkout.session.completed","checkout.session.async_payment_succeeded","invoice.paid","invoice.payment_failed"].includes(event.type)) return 200;
  const object = event.data?.object as {customer?:unknown;metadata?:Record<string,string>}|undefined;
  if (object?.metadata?.platform && object.metadata.platform !== "zunko") return 200;
  if (object?.metadata?.service && object.metadata.service !== service) return 200;
  const customer = object?.customer;
  if (typeof customer !== "string" || !/^cus_[A-Za-z0-9]+$/.test(customer)) return 200;
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const inserted = await db.query("INSERT INTO billing_stripe_events(service,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id",[service,event.id]);
    if (inserted.rowCount) await reconcile(db,customer);
    await db.query("COMMIT");
    return 200;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

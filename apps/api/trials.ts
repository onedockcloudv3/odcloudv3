import {brandedEmail,oneDockSender} from "./email.ts";
import {bundlePrice} from "./central-billing.ts";
import {startSubscriptionCheckout,stripeRequest} from "./billing.ts";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
export async function trialStatus(pool:Pool,owner:string){
 const {rows:[row]}=await pool.query("SELECT p.enabled,p.self_service,p.days,p.stripe_conversion,g.started_at,g.ends_at,g.revoked_at FROM central_trial_policy p LEFT JOIN central_trial_grants g ON g.owner_id=$1 WHERE p.id=true",[owner]);return row;
}
export async function activateTrial(pool:Pool,owner:string){
 const r=await pool.query("INSERT INTO central_trial_grants(owner_id,ends_at,activation_source) SELECT u.id,now()+make_interval(days=>p.days),'self' FROM users u CROSS JOIN central_trial_policy p WHERE u.id=$1 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND p.id=true AND p.enabled AND p.self_service AND NOT EXISTS(SELECT 1 FROM central_bundle_subscriptions b WHERE b.owner_id=u.id AND b.status IN ('active','trialing','past_due')) ON CONFLICT DO NOTHING RETURNING ends_at",[owner]);
 if(!r.rowCount)throw new DriveError(409,"Trial unavailable or already used.");return {ok:true,endsAt:r.rows[0].ends_at};
}
export async function trialAnalytics(pool:Pool){
 const {rows:[row]}=await pool.query("SELECT count(*)::int AS trials,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM central_subscription_events e WHERE e.owner_id=g.owner_id AND e.service='bundle' AND e.status='active' AND e.observed_at>=g.started_at))::int AS converted FROM central_trial_grants g");return {...row,conversionRate:row.trials?row.converted/row.trials:0};
}
export async function sendTrialReminders(pool:Pool,origin:string,key:Buffer){
 if(!process.env.RESEND_API_KEY||!process.env.ACCOUNT_EMAIL_FROM)return;
 const {rows}=await pool.query("WITH due AS (SELECT g.owner_id FROM central_trial_grants g JOIN users u ON u.id=g.owner_id WHERE g.revoked_at IS NULL AND g.reminder_sent_at IS NULL AND NOT EXISTS (SELECT 1 FROM email_unsubscriptions opt WHERE opt.recipient_hash=encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex')) AND g.ends_at>now() AND g.ends_at<=now()+interval '3 days' AND (g.reminder_attempted_at IS NULL OR g.reminder_attempted_at<now()-interval '1 hour') AND u.suspended_at IS NULL AND u.verified_at IS NOT NULL ORDER BY g.ends_at LIMIT 20 FOR UPDATE OF g SKIP LOCKED) UPDATE central_trial_grants g SET reminder_attempted_at=now() FROM due,users u WHERE g.owner_id=due.owner_id AND u.id=g.owner_id RETURNING g.owner_id,g.ends_at,u.email");
 for(const row of rows){try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"zunko-trial-expiry-"+row.owner_id},body:JSON.stringify({from:oneDockSender(process.env.ACCOUNT_EMAIL_FROM!),...brandedEmail(origin,key,row.email,
    "Your OneDock Premium trial ends soon",
    "Your free trial ends on "+new Date(row.ends_at).toISOString().slice(0,10)+". You will not be charged automatically.",
    "Review options",origin+"/account")}),signal:AbortSignal.timeout(8000)});if(response.ok)await pool.query("UPDATE central_trial_grants SET reminder_sent_at=now() WHERE owner_id=$1",[row.owner_id]);await response.body?.cancel();}catch{console.warn("Trial reminder delivery failed");}}
}
export function startTrialReminders(pool:Pool,origin:string,key:Buffer){let running=false;const run=async()=>{if(running)return;running=true;try{await sendTrialReminders(pool,origin,key);}catch{console.warn("Trial reminder job failed");}finally{running=false;}};void run();setInterval(()=>void run(),3600000).unref();}

export async function stripeTrialCheckout(pool:Pool,owner:string,origin:string,body:Record<string,unknown>){
 const policy=await trialStatus(pool,owner);
 if(!policy?.enabled||!policy.stripe_conversion||policy.started_at||body.acceptRenewal!==true)throw new DriveError(409,"Automatic renewal trial unavailable or consent missing.");
 const period=String(body.period),price=bundlePrice("premium",period);
 const {rows:[plan]}=await pool.query("SELECT currency,monthly_minor,annual_minor FROM central_subscription_plans WHERE service='bundle' AND plan_key='premium' AND enabled AND NOT draft");
 if(!price||!plan)throw new DriveError(409,"Bundle checkout unavailable.");
 const actual=await stripeRequest("prices/"+price),amount=period==="monthly"?plan.monthly_minor:plan.annual_minor;
 if(!actual.active||amount==null||actual.unit_amount!==amount||actual.currency!==plan.currency.toLowerCase()||actual.recurring?.interval!==(period==="monthly"?"month":"year")||actual.recurring?.interval_count!==1||body.amount!==amount||body.currency!==plan.currency)throw new DriveError(409,"Price changed or is not configured.");
 return startSubscriptionCheckout(pool,owner,"bundle",price,origin+"/account",{trialDays:policy.days});
}

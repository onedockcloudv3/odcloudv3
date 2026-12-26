import type {Pool} from "pg";
import {randomBytes,createHash,randomUUID} from "node:crypto";
import {stripeRequest} from "./billing.ts";
import type {FileStorage} from "./drive-files.ts";

const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
export const newDeletionToken=()=>randomBytes(32).toString("base64url");
export const isDeletionToken=(value:unknown):value is string=>typeof value==="string"&&/^[A-Za-z0-9_-]{43}$/.test(value);
export const deletionTokenHash=(value:string)=>digest(value);
const activeSubscriptionStatuses=new Set(["active","trialing","past_due","unpaid","paused"]);
const CLAIM_LEASE_MS=5*60_000;

export async function requestAccountDeletion(pool:Pool,owner:string,email:string,tokenHash:string){
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const user=await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
  if(!user.rowCount)throw Object.assign(new Error("Account not found."),{status:404});
  const existing=await db.query("SELECT id FROM account_deletion_requests WHERE owner_id=$1 AND status IN ('pending','processing')",[owner]);
  if(existing.rowCount)throw Object.assign(new Error("An account deletion request is already active."),{status:409});
  await db.query("INSERT INTO account_deletion_requests(owner_id,email_at_request,cancel_token_hash) VALUES($1,$2,$3)",[owner,email,tokenHash]);
  await db.query("UPDATE users SET suspended_at=now() WHERE id=$1",[owner]);
  await db.query("DELETE FROM sessions WHERE owner_id=$1",[owner]);
  await db.query("DELETE FROM account_tokens WHERE owner_id=$1",[owner]);
  await db.query("DELETE FROM pending_email_changes WHERE owner_id=$1",[owner]);
  await db.query("UPDATE sync_devices SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL",[owner]);
  await db.query("COMMIT");
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}

export async function cancelAccountDeletion(pool:Pool,tokenHash:string){
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const result=await db.query("UPDATE account_deletion_requests SET status='cancelled',cancelled_at=now(),cancel_token_hash='cancelled:'||id::text,claimed_until=NULL,claim_id=NULL WHERE cancel_token_hash=$1 AND status='pending' AND scheduled_for>now() RETURNING owner_id",[tokenHash]);
  if(!result.rowCount)throw Object.assign(new Error("This cancellation link is invalid, expired or already used."),{status:400});
  const restored=await db.query("UPDATE users SET suspended_at=NULL WHERE id=$1 RETURNING id",[result.rows[0].owner_id]);
  if(!restored.rowCount)throw Object.assign(new Error("The account can no longer be restored."),{status:410});
  await db.query("COMMIT");
  return {ok:true};
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}

async function stopRenewals(pool:Pool,owner:string){
 const tables=["drive_billing_customers","photos_billing_customers","central_bundle_customers","vault_shield_customers","office_billing_customers"];
 const customers=new Set<string>();
 for(const table of tables){
  const result=await pool.query("SELECT stripe_customer FROM "+table+" WHERE owner_id=$1 AND stripe_customer IS NOT NULL",[owner]);
  for(const row of result.rows)customers.add(row.stripe_customer);
 }
 const subscriptions=new Set<string>();
 for(const customer of customers){
  let page:string|undefined;
  do{
   const params=new URLSearchParams({customer,status:"all",limit:"100"});
   if(page)params.set("starting_after",page);
   const result=await stripeRequest("subscriptions?"+params);
   for(const sub of result.data??[]){
    if(activeSubscriptionStatuses.has(sub.status)&&!sub.cancel_at_period_end){
     await stripeRequest("subscriptions/"+encodeURIComponent(sub.id),{cancel_at_period_end:"true"},"onedock-account-delete-"+sub.id);
    }
    subscriptions.add(sub.id);
   }
   page=result.has_more?result.data?.at(-1)?.id:undefined;
   if(result.has_more&&!page)throw new Error("Stripe subscription pagination was incomplete.");
  }while(page);
 }
 const office=await pool.query("SELECT stripe_subscription FROM office_subscriptions WHERE owner_id=$1 AND stripe_subscription IS NOT NULL",[owner]);
 for(const row of office.rows){
  if(!subscriptions.has(row.stripe_subscription)){
   const sub=await stripeRequest("subscriptions/"+encodeURIComponent(row.stripe_subscription));
   if(activeSubscriptionStatuses.has(sub.status)&&!sub.cancel_at_period_end)
    await stripeRequest("subscriptions/"+encodeURIComponent(row.stripe_subscription),{cancel_at_period_end:"true"},"onedock-account-delete-"+row.stripe_subscription);
  }
 }
}

async function claimDeletion(pool:Pool,itemId:string){
 const claimId=randomUUID();
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const claimed=await db.query(`UPDATE account_deletion_requests SET status='processing',attempts=attempts+1,last_error=NULL,
    claim_id=$2,claimed_until=now()+($3::bigint*interval '1 millisecond')
    WHERE id=$1 AND scheduled_for<=now() AND
      (status='pending' OR (status='processing' AND (claimed_until IS NULL OR claimed_until<=now())))
    RETURNING id,owner_id`,[itemId,claimId,CLAIM_LEASE_MS]);
  await db.query("COMMIT");
  return claimed.rows[0]?{...claimed.rows[0],claim_id:claimId}:null;
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}

export async function processAccountDeletionQueue(pool:Pool,storage?:Pick<FileStorage,"remove">){
 const {rows}=await pool.query("SELECT id FROM account_deletion_requests WHERE scheduled_for<=now() AND (status='pending' OR (status='processing' AND (claimed_until IS NULL OR claimed_until<=now()))) ORDER BY scheduled_for LIMIT 5");
 for(const item of rows){
  const claim=await claimDeletion(pool,item.id);
  if(!claim)continue;
  try{
   await stopRenewals(pool,claim.owner_id);
   const tx=await pool.connect();
   try{
    await tx.query("BEGIN");
    const current=await tx.query("SELECT id FROM account_deletion_requests WHERE id=$1 AND status='processing' AND claim_id=$2 AND claimed_until>now() AND scheduled_for<=now() FOR UPDATE",[item.id,claim.claim_id]);
    if(!current.rowCount){await tx.query("ROLLBACK");continue;}
    await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[claim.owner_id]);
    await tx.query(`INSERT INTO pending_r2_deletions(object_key)
      SELECT object_key FROM storage_objects WHERE owner_id=$1 AND provider='r2'
      ON CONFLICT DO NOTHING`,[claim.owner_id]);
    await tx.query("DELETE FROM users WHERE id=$1",[claim.owner_id]);
    await tx.query("UPDATE account_deletion_requests SET status='completed',completed_at=now(),owner_id='00000000-0000-0000-0000-000000000000',email_at_request='deleted',cancel_token_hash='completed:'||id::text,claimed_until=NULL,claim_id=NULL WHERE id=$1 AND claim_id=$2",[item.id,claim.claim_id]);
    await tx.query("COMMIT");
   }catch(error){await tx.query("ROLLBACK");throw error;}finally{tx.release();}
   if(storage){
    const {rows:keys}=await pool.query("SELECT object_key FROM pending_r2_deletions WHERE next_attempt<=now() ORDER BY next_attempt LIMIT 20");
    for(const key of keys){try{await storage.remove(key.object_key);await pool.query("DELETE FROM pending_r2_deletions WHERE object_key=$1",[key.object_key]);}catch{/* queued storage deletion is retried by regular maintenance */}}
   }
  }catch(error){
   await pool.query("UPDATE account_deletion_requests SET status='pending',last_error=$3,claimed_until=NULL,claim_id=NULL WHERE id=$1 AND claim_id=$2",[item.id,claim.claim_id,String(error).slice(0,500)]).catch(()=>{});
   console.error("OneDock account deletion will be retried after a service error.");
  }
 }
}

export function startAccountDeletionMaintenance(pool:Pool,storage?:Pick<FileStorage,"remove">){
 let running=false;
 const run=async()=>{if(running)return;running=true;try{await processAccountDeletionQueue(pool,storage);}catch{console.error("OneDock account deletion maintenance failed.");}finally{running=false;setTimeout(run,60_000).unref();}};
 void run();
}

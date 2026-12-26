import {randomBytes} from "node:crypto";
import type {Pool, PoolClient} from "pg";

const REWARD_BYTES = 10 * 1024 ** 3;
const FREE_BYTES = 20 * 1024 ** 3;
const MAX_REFERRALS = 5;

function makeCode(){return randomBytes(6).toString("hex").slice(0,10).toUpperCase();}

export async function recordReferralAttribution(db:PoolClient,inviteeId:string,rawCode:string){
  const code=rawCode.trim().toUpperCase();
  if(!/^[A-F0-9]{10}$/.test(code))return false;
  const {rows:[referrer]}=await db.query<{owner_id:string}>(`
    SELECT c.owner_id FROM referral_codes c JOIN users u ON u.id=c.owner_id
    WHERE c.code=$1 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL`,[code]);
  if(!referrer||referrer.owner_id===inviteeId)return false;
  await db.query(`
    INSERT INTO referral_attributions(invitee_id,referrer_id,status)
    VALUES($1,$2,'pending') ON CONFLICT(invitee_id) DO NOTHING`,[inviteeId,referrer.owner_id]);
  return true;
}

async function ensureCode(db:PoolClient,ownerId:string){
  const existing=await db.query<{code:string}>("SELECT code FROM referral_codes WHERE owner_id=$1",[ownerId]);
  if(existing.rows[0])return existing.rows[0].code;
  for(let attempt=0;attempt<5;attempt++){
    const code=makeCode();
    try{
      const created=await db.query<{code:string}>(`
        INSERT INTO referral_codes(owner_id,code) VALUES($1,$2)
        ON CONFLICT DO NOTHING RETURNING code`,[ownerId,code]);
      if(created.rows[0])return created.rows[0].code;
      const raced=await db.query<{code:string}>("SELECT code FROM referral_codes WHERE owner_id=$1",[ownerId]);
      if(raced.rows[0])return raced.rows[0].code;
    }catch(error){
      if(!(typeof error==="object"&&error!==null&&"code" in error&&(error as {code?:string}).code==="23505"))throw error;
    }
  }
  throw new Error("Could not create a unique referral code.");
}

export async function referralOverview(pool:Pool,ownerId:string,origin:string){
  const db=await pool.connect();
  try{
    await db.query("BEGIN");
    const code=await ensureCode(db,ownerId);
    const {rows:[stats]}=await db.query(`
      SELECT count(*) FILTER(WHERE status='rewarded')::int AS successful,
             count(*) FILTER(WHERE status='pending')::int AS pending
      FROM referral_attributions WHERE referrer_id=$1`,[ownerId]);
    await db.query("COMMIT");
    const successful=Number(stats?.successful??0);
    return {code,link:origin+"/account?mode=register&ref="+encodeURIComponent(code),
      successful,pending:Number(stats?.pending??0),limit:MAX_REFERRALS,
      remaining:Math.max(0,MAX_REFERRALS-successful),rewardBytes:REWARD_BYTES};
  }catch(error){await db.query("ROLLBACK");throw error;}
  finally{db.release();}
}

/** Awards both 10 GiB bonuses exactly once after the invitee verifies and completes a real upload. */
export async function qualifyReferral(db:PoolClient,inviteeId:string){
  const {rows:[attribution]}=await db.query<{invitee_id:string;referrer_id:string}>(`
    SELECT a.invitee_id,a.referrer_id FROM referral_attributions a
    JOIN users invited ON invited.id=a.invitee_id
    WHERE a.invitee_id=$1 AND a.status='pending' AND invited.verified_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM storage_objects o WHERE o.owner_id=a.invitee_id)
    FOR UPDATE OF a`,[inviteeId]);
  if(!attribution)return {awarded:false};
  // Lock both accounts in a deterministic order so simultaneous referrals cannot
  // exceed the five-successful-referral cap or deadlock while granting quota.
  await db.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
    [[attribution.referrer_id,attribution.invitee_id]]);
  const {rows:[count]}=await db.query<{successful:number}>(`
    SELECT count(*)::int AS successful FROM referral_attributions
    WHERE referrer_id=$1 AND status='rewarded'`,[attribution.referrer_id]);
  if(Number(count.successful)>=MAX_REFERRALS){
    await db.query("UPDATE referral_attributions SET status='limit_reached' WHERE invitee_id=$1 AND status='pending'",[inviteeId]);
    return {awarded:false,reason:"referral_limit"};
  }
  for(const ownerId of [attribution.referrer_id,attribution.invitee_id]){
    const grant=await db.query(`
      INSERT INTO referral_reward_grants(attribution_id,owner_id,storage_bytes)
      VALUES($1,$2,$3) ON CONFLICT(attribution_id,owner_id) DO NOTHING RETURNING owner_id`,
    [inviteeId,ownerId,REWARD_BYTES]);
    if(!grant.rowCount)continue;
    await db.query(`
      INSERT INTO storage_quotas(owner_id,limit_bytes,used_bytes,bonus_bytes)
      SELECT $1,$2,
        COALESCE((SELECT sum(bytes) FROM storage_objects WHERE owner_id=$1),0)
        + COALESCE((SELECT sum(bytes) FROM music_artwork_objects WHERE owner_id=$1),0),
        $3
      ON CONFLICT(owner_id) DO UPDATE SET
        bonus_bytes=storage_quotas.bonus_bytes+$3`,
    [ownerId,FREE_BYTES,REWARD_BYTES]);
  }
  await db.query("UPDATE referral_attributions SET status='rewarded',rewarded_at=now() WHERE invitee_id=$1 AND status='pending'",[inviteeId]);
  return {awarded:true,rewardBytes:REWARD_BYTES};
}

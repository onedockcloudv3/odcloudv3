import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";

export const controllableApps=["drive","photos","office","music","musicRadio","flow","videos","transfer","backup","sync","vault","convert","tools","downloads","business","family"];

export function future(value:unknown){
  if(value==null)return null;
  if(typeof value!=="string"||!Number.isFinite(Date.parse(value))||Date.parse(value)<=Date.now())
    throw new DriveError(400,"Choose a future date and time.");
  return new Date(value);
}

export async function accountExtras(pool:Pool,id:string){
  const [security,notes,storage]=await Promise.all([
    pool.query(`SELECT u.admin_read_only,u.admin_require_totp,u.admin_reset_required,u.admin_blocked_apps,u.admin_policy_revision,
      u.totp_secret IS NOT NULL AS enrolled,s.starts_at,s.ends_at
      FROM users u LEFT JOIN admin_suspension_schedule s ON s.owner_id=u.id WHERE u.id=$1`,[id]),
    pool.query(`SELECT n.note,n.created_at,u.email AS author FROM admin_account_notes n LEFT JOIN users u ON u.id=n.actor_id
      WHERE n.owner_id=$1 ORDER BY n.id DESC LIMIT 50`,[id]),
    pool.query(`SELECT CASE WHEN f.name ~* '\\.(mp3|flac|wav|aac|m4a|ogg|opus)$' THEN 'Music'
      WHEN f.name ~* '\\.(jpg|jpeg|png|webp|gif|heic|avif)$' THEN 'Photos'
      WHEN f.name ~* '\\.(mp4|mov|webm|avi|mkv)$' THEN 'Videos'
      WHEN f.name ~* '\\.(docx?|pptx?|xlsx?|pdf|odt|ods|odp)$' THEN 'Documents'
      ELSE 'Other' END AS category,sum(o.bytes)::text AS bytes
      FROM storage_objects o LEFT JOIN LATERAL
        (SELECT f.name FROM file_versions v JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id
         WHERE v.owner_id=o.owner_id AND v.object_id=o.id ORDER BY v.created_at DESC LIMIT 1) f ON true
      WHERE o.owner_id=$1 GROUP BY 1 ORDER BY sum(o.bytes) DESC`,[id])
  ]);
  return {security:security.rows[0],notes:notes.rows,storage:storage.rows};
}

export async function revokeAccess(db:PoolClient,id:string){
  await db.query("DELETE FROM sessions WHERE owner_id=$1",[id]);
  await db.query("DELETE FROM account_tokens WHERE owner_id=$1",[id]);
  await db.query("DELETE FROM pending_email_changes WHERE owner_id=$1",[id]);
  await db.query("UPDATE sync_devices SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL",[id]);
  await db.query("UPDATE companion_tokens SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL",[id]);
}

export async function editPolicy(db:PoolClient,id:string,body:Record<string,unknown>){
  const {readOnly,requireTotp,blocked,revision}=body;
  if(typeof readOnly!=="boolean"||typeof requireTotp!=="boolean"||!Array.isArray(blocked)||
    !blocked.every(key=>controllableApps.includes(key))||!Number.isSafeInteger(revision))
    throw new DriveError(400,"Invalid account controls.");
  const result=await db.query(`UPDATE users SET admin_read_only=$2,admin_require_totp=$3,admin_blocked_apps=$4,
    admin_policy_revision=admin_policy_revision+1 WHERE id=$1 AND admin_policy_revision=$5`,[id,readOnly,requireTotp,[...new Set(blocked)],revision]);
  if(!result.rowCount)throw new DriveError(409,"Account controls changed. Refresh and try again.");
  if(requireTotp)await db.query("DELETE FROM sessions WHERE owner_id=$1",[id]);
  if(requireTotp||readOnly||blocked.some(key=>["drive","sync","backup"].includes(key)))
    await db.query("UPDATE sync_devices SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL",[id]);
}

type Policy={owner_id?:string;admin_read_only:boolean;admin_require_totp:boolean;admin_blocked_apps:string[];enrolled:boolean};
export async function sessionPolicy(pool:Pool,hash:string):Promise<Policy|undefined>{
  if(!hash)return;
  const {rows}=await pool.query<Policy>(`SELECT s.owner_id,admin_read_only,admin_require_totp,admin_blocked_apps,totp_secret IS NOT NULL AS enrolled
    FROM users u JOIN sessions s ON s.owner_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.suspended_at IS NULL`,[hash]);
  return rows[0];
}
export function enforceAccount(policy:Policy|undefined,action:string,method:string|undefined,apps:string[]){
  if(!policy)return;
  if(action==="totp/disable"&&policy.admin_require_totp)throw new DriveError(403,"An authenticator is required for this account.");
  if(["session","login","logout","forgot","reset","verify","totp/start","totp/confirm","totp/disable","sync-disconnect"].includes(action))return;
  if(policy.admin_require_totp&&!policy.enrolled)throw new DriveError(403,"Set up an authenticator in Account before continuing.");
  if(apps.some(app=>policy.admin_blocked_apps.includes(app)))throw new DriveError(403,"This application is suspended for your account.");
  if(policy.admin_read_only&&method!=="GET"&&method!=="HEAD"&&!["change-password","sync-revoke","notification-read"].includes(action))
    throw new DriveError(403,"Your account is read-only.");
}

export async function runSchedules(pool:Pool,isAdmin:(email:string)=>boolean){
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    const {rows}=await db.query(`SELECT u.id,u.email,s.actor_id,s.starts_at,s.ends_at,s.ends_at<=now() AS expired
      FROM users u JOIN admin_suspension_schedule s ON s.owner_id=u.id
      WHERE s.starts_at<=now() OR s.ends_at<=now() ORDER BY u.id LIMIT 100 FOR UPDATE OF u,s SKIP LOCKED`);
    for(const row of rows){
      const start=!!row.starts_at;
      if(!isAdmin(row.email)&&!(start&&row.expired)){
        await db.query("UPDATE users SET suspended_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1",[row.id,start]);
        if(start)await revokeAccess(db,row.id);
        await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[row.actor_id,"admin."+(start?"suspend":"reactivate")+":"+row.id+":scheduled"]);
      }
      if(start&&row.ends_at&&!row.expired&&!isAdmin(row.email))
        await db.query("UPDATE admin_suspension_schedule SET starts_at=NULL WHERE owner_id=$1",[row.id]);
      else await db.query("DELETE FROM admin_suspension_schedule WHERE owner_id=$1",[row.id]);
    }
    await db.query("COMMIT");
  }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}

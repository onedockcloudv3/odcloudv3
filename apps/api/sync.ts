import type {Pool} from "pg";
import {storageUsage} from "./drive-files.ts";
import {token,digest} from "./account-crypto.ts";
import {DriveError,folderId} from "./drive.ts";
export async function manageDevice(pool:Pool,owner:string,action:string,body:Record<string,unknown>){
 if(action==="sync-devices"){
 const {rows}=await pool.query("SELECT id,name,platform,created_at,last_seen_at,revoked_at FROM sync_devices WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100",[owner]);
 return {devices:rows};
 }
 if(action==="sync-revoke"){
 await pool.query("UPDATE sync_devices SET revoked_at=now() WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL",[owner,folderId(body.id)]);
 return {ok:true};
 }
 const name=typeof body.name==="string"?body.name.trim():"";
 const platform=String(body.platform);
 if(!name || name.length>80 || !["windows","macos","linux"].includes(platform))throw new DriveError(400,"Invalid device details.");
 const secret=token();
 const db=await pool.connect();
 try{
 await db.query("BEGIN");
 const {rows:[account]}=await db.query<{suspended_at:Date|null}>("SELECT suspended_at FROM users WHERE id=$1 FOR UPDATE",[owner]);
 if(!account||account.suspended_at)throw new DriveError(403,"Device registration is unavailable for this account.");
 const {rows:[count]}=await db.query("SELECT count(*)::int AS n FROM sync_devices WHERE owner_id=$1 AND revoked_at IS NULL",[owner]);
 if(count.n>=20)throw new DriveError(409,"Maximum 20 connected devices.");
 const {rows:[device]}=await db.query("INSERT INTO sync_devices(owner_id,name,platform,token_hash) VALUES($1,$2,$3,$4) RETURNING id,name,platform",[owner,name,platform,digest(secret)]);
 await db.query("COMMIT");
 return {device,token:secret};
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}
export async function authenticatedDevice(pool:Pick<Pool,'query'>,authorization:string|undefined){
 const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization||"");
 if(!match)throw new DriveError(401,"Device authentication required.");
 const {rows:[device]}=await pool.query<{id:string;owner_id:string;name:string}>("UPDATE sync_devices SET last_seen_at=now() WHERE token_hash=$1 AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM users WHERE users.id=sync_devices.owner_id AND suspended_at IS NULL AND NOT admin_read_only AND NOT admin_reset_required AND NOT (admin_require_totp AND totp_secret IS NULL) AND NOT (admin_blocked_apps && ARRAY['sync','drive','backup'])) RETURNING id,owner_id,name",[digest(match[1])]);
 if(!device)throw new DriveError(401,"Device revoked or invalid.");
 return device;
}
export async function deviceOwner(pool:Pool,authorization:string|undefined){
 return (await authenticatedDevice(pool,authorization)).owner_id;
}
export async function syncManifest(pool:Pool,authorization:string|undefined){
 const owner=await deviceOwner(pool,authorization);
 const {rows:folders}=await pool.query("SELECT id,name,parent_id FROM folders WHERE owner_id=$1 ORDER BY id LIMIT 10001",[owner]);
 const {rows:files}=await pool.query(`SELECT f.id,f.name,f.folder_id,v.id AS version_id,v.created_at,o.bytes FROM files f JOIN LATERAL (SELECT id,created_at,object_id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=f.owner_id WHERE f.owner_id=$1 AND f.deleted_at IS NULL ORDER BY f.id LIMIT 10001`,[owner]);
 if(files.length>10000 || folders.length>10000)throw new DriveError(409,"Manifest exceeds current device limit.");
 const usage=await storageUsage(pool,owner);
 return {folders,files,storage:{usedBytes:Number(usage.used_bytes),limitBytes:Number(usage.limit_bytes)}};
}

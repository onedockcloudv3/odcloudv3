import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";

type Actor={id:string;email:string;verified_at?:Date|null;suspended_at?:Date|null};
export const scopes={
  content:{label:"Content editor",views:["homepage","dashboard","branding","navigation","ad-rail"],actions:["presentation","navigation","ad-rail"]},
  communications:{label:"Communications",views:["announcements"],actions:["announce","cancel-announcement"]},
  news:{label:"News editor",views:["news"],actions:["news-save","news-delete"]},
  reports:{label:"Analyst",views:["analytics","registrations","subscription-revenue"],actions:[]},
  operations:{label:"Application operator",views:["overview","services"],actions:["service"]},
  audit:{label:"Audit viewer",views:["audit"],actions:[]},
  student_verification:{label:"Student verification reviewer",views:["student-verifications"],actions:["student-verification-review"]},
  student_verification:{label:"Student verification reviewer",views:["student-verifications"],actions:["student-verification-review"]}
};
type Scope=keyof typeof scopes;
export function ownerEmail(email:string){
  return (process.env.ONEDOCK_ADMIN_EMAILS??process.env.ZUNKO_ADMIN_EMAILS??"").split(",").map(v=>v.trim().toLowerCase()).includes(email.toLowerCase())&&!!email;
}
export function permissionsFor(actor:Actor,grants:Scope[]){
  const eligible=!!actor.verified_at&&!actor.suspended_at;
  const owner=eligible&&ownerEmail(actor.email);
  const roles=eligible?grants.filter(key=>Object.hasOwn(scopes,key)):[];
  return {owner,roles,views:[...new Set(roles.flatMap(role=>scopes[role].views))],
    actions:[...new Set(roles.flatMap(role=>scopes[role].actions))]};
}
export async function permissions(db:Pool|PoolClient,actor:Actor){
  if(ownerEmail(actor.email))return permissionsFor(actor,[]);
  const {rows}=await db.query("SELECT scopes FROM admin_permissions WHERE user_id=$1",[actor.id]);
  return permissionsFor(actor,rows[0]?.scopes??[]);
}
export function authorize(grant:ReturnType<typeof permissionsFor>,key:unknown,write=false){
  if(grant.owner)return;
  if(typeof key!=="string"||!(write?grant.actions:grant.views).includes(key))
    throw new DriveError(403,"Administrator permission required.");
}
export async function listPermissions(pool:Pool){
  const {rows}=await pool.query(`SELECT u.email,u.verified_at,u.suspended_at,p.scopes,p.revision,p.updated_at
    FROM admin_permissions p JOIN users u ON u.id=p.user_id ORDER BY lower(u.email)`);
  return {grants:rows,scopes,owners:(process.env.ONEDOCK_ADMIN_EMAILS??process.env.ZUNKO_ADMIN_EMAILS??"").split(",").map(e=>e.trim()).filter(Boolean)};
}
export async function assignPermissions(db:PoolClient,actor:Actor,body:Record<string,unknown>){
  if(!permissionsFor(actor,[]).owner)throw new DriveError(403,"Only an owner can change permissions.");
  const email=String(body.email??"").trim().toLowerCase();
  if(!email||!Array.isArray(body.scopes)||!body.scopes.every(k=>typeof k==="string"&&Object.hasOwn(scopes,k)))
    throw new DriveError(400,"Choose an account and valid roles.");
  const {rows:[user]}=await db.query("SELECT id,verified_at,suspended_at FROM users WHERE lower(email)=$1 FOR UPDATE",[email]);
  if(!user)throw new DriveError(404,"Account not found.");
  if(user.id===actor.id||ownerEmail(email))throw new DriveError(409,"Owner permissions are managed through deployment settings.");
  const current=(await db.query("SELECT revision FROM admin_permissions WHERE user_id=$1",[user.id])).rows[0];
  if((current?.revision??null)!==body.revision)throw new DriveError(409,"Permissions changed. Refresh and use the existing entry.");
  const roles=[...new Set(body.scopes)];
  if(roles.length){
    if(!user.verified_at||user.suspended_at)throw new DriveError(409,"Choose a verified, active account.");
    await db.query(`INSERT INTO admin_permissions(user_id,scopes) VALUES($1,$2) ON CONFLICT(user_id)
      DO UPDATE SET scopes=EXCLUDED.scopes,revision=gen_random_uuid(),updated_at=now()`,[user.id,roles]);
  }else await db.query("DELETE FROM admin_permissions WHERE user_id=$1",[user.id]);
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor.id,"admin.permissions:"+user.id+":"+(roles.join(",")||"revoked")]);
  return {ok:true};
}

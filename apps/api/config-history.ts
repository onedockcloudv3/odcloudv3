import type {Pool,PoolClient} from "pg";
import {DriveError,drivePage} from "./drive.ts";
import {isArea} from "./presentation.ts";
import {validateNavigation} from "./navigation.ts";

type DB=Pool|PoolClient;
type Body=Record<string,unknown>;
const matrixWhere="service='bundle' OR (service='drive' AND plan_key='free')";
function tracked(body:Body){
  switch(body.action){
    case "presentation":return isArea(body.area)?body.area:null;
    case "feature-access-save":case "feature-access-bulk":return "feature-access";
    case "subscription-feature-save":return body.service==="bundle"?"matrix":null;
    case "service":return typeof body.service==="string"?"service:"+body.service:null;
    case "matrix":case "navigation":case "trial-policy":case "music-settings":return body.action;
    default:return null;
  }
}
function slots(area:string){return area==="branding"?["logo","favicon"]:area==="homepage"?["hero"]:[];}
async function snapshot(db:DB,area:string){
  if(isArea(area)){
    const {rows:[page]}=await db.query("SELECT settings FROM site_presentation WHERE area=$1",[area]);
    const images=await db.query("SELECT slot,encode(image,'base64') AS data FROM site_images WHERE slot=ANY($1) ORDER BY slot",[slots(area)]);
    return {settings:page.settings,images:images.rows};
  }
  if(area==="navigation")return (await db.query("SELECT items FROM frontend_navigation WHERE singleton")).rows[0];
  if(area==="trial-policy")return (await db.query("SELECT enabled,days,self_service,stripe_conversion FROM central_trial_policy WHERE id")).rows[0];
  if(area==="music-settings")return (await db.query("SELECT scheduled,uploads FROM music_maintenance_settings WHERE id")).rows[0];
  if(area==="feature-access")return (await db.query("SELECT key FROM feature_flags WHERE key LIKE 'access:%' AND enabled ORDER BY key")).rows;
  if(area==="matrix")return (await db.query("SELECT * FROM central_plan_features WHERE "+matrixWhere+" ORDER BY service,plan_key,feature_key")).rows;
  if(area.startsWith("service:"))return (await db.query("SELECT enabled,disabled,maintenance_message FROM feature_flags WHERE key=$1",["maintenance:"+area.slice(8)])).rows[0]??{enabled:false,disabled:false,maintenance_message:""};
  throw new DriveError(400,"Unknown configuration.");
}
async function store(db:PoolClient,area:string,actor:string|null,description:string){
  const value=await snapshot(db,area);
  await db.query(`INSERT INTO admin_config_versions(area,actor_id,snapshot,description) VALUES($1,$2,$3,$4)`,[area,actor,JSON.stringify(value),description]);
}
async function lock(db:PoolClient,area:string){
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["admin-config:"+area]);
}
export async function withHistory<T>(db:PoolClient,actor:string,body:Body,write:()=>Promise<T>){
  const area=tracked(body);
  if(!area)return write();
  await lock(db,area);
  const head=await db.query("SELECT id::text AS id FROM admin_config_versions WHERE area=$1 ORDER BY admin_config_versions.id DESC LIMIT 1",[area]);
  if(!head.rows.length)await store(db,area,null,"Before first change");
  const result=await write();
  await store(db,area,actor,String(body.action));
  return result;
}
export async function configHistory(pool:Pool,q:URLSearchParams){
  const page=drivePage(q),area=q.get("area")??"";
  const {rows}=await pool.query(`SELECT v.id::text AS id,v.area,v.description,v.saved_at,u.email AS actor,
      (SELECT max(id)::text FROM admin_config_versions WHERE area=v.area) AS head
    FROM admin_config_versions v LEFT JOIN users u ON u.id=v.actor_id
    WHERE ($1='' OR v.area=$1) ORDER BY v.id DESC LIMIT 26 OFFSET $2`,[area,(page-1)*25]);
  const areas=(await pool.query("SELECT DISTINCT area FROM admin_config_versions ORDER BY area")).rows.map(row=>row.area);
  return {items:rows.slice(0,25),areas,hasMore:rows.length>25,page};
}
function versionId(value:unknown){
  if(typeof value!=="string"||!/^\d{1,18}$/.test(value))throw new DriveError(400,"Choose a configuration version.");
  return value;
}
export async function compareVersion(pool:Pool,q:URLSearchParams){
  const {rows:[pair]}=await pool.query(`SELECT v.area,v.id::text AS id,c.id::text AS head,v.snapshot AS selected,c.snapshot AS current
    FROM admin_config_versions v CROSS JOIN LATERAL (SELECT * FROM admin_config_versions WHERE area=v.area ORDER BY id DESC LIMIT 1) c
    WHERE v.id=$1`,[versionId(q.get("id"))]);
  if(!pair)throw new DriveError(404,"Version not found.");
  for(const obj of [pair.current,pair.selected]){
    if(obj.images)for(const entry of obj.images)entry.data="Stored image · "+entry.data.length+" encoded characters";
  }
  return pair;
}
export async function restoreVersion(db:PoolClient,actor:string,body:Body){
  const {rows:[row]}=await db.query("SELECT id::text AS id,area,snapshot FROM admin_config_versions WHERE id=$1",[versionId(body.id)]);
  if(!row)throw new DriveError(404,"Version not found.");
  const {area,snapshot:s}=row;
  await lock(db,area);
  const {rows:[latest]}=await db.query("SELECT id::text AS id FROM admin_config_versions WHERE area=$1 ORDER BY admin_config_versions.id DESC LIMIT 1",[area]);
  if(latest.id!==versionId(body.head)||latest.id===row.id)throw new DriveError(409,"Review the latest version before restoring.");
  if(isArea(area)){
    await db.query("UPDATE site_presentation SET settings=$1,revision=revision+1 WHERE area=$2",[s.settings,area]);
    await db.query("DELETE FROM site_images WHERE slot=ANY($1)",[slots(area)]);
    for(const image of s.images)await db.query("INSERT INTO site_images(slot,image) VALUES($1,decode($2,'base64'))",[image.slot,image.data]);
  }else if(area==="navigation"){
    await db.query("UPDATE frontend_navigation SET items=$1,revision=revision+1 WHERE singleton",[s.items?JSON.stringify(validateNavigation(s.items)):null]);
  }else if(area==="matrix"){
    await db.query("UPDATE central_subscription_plans SET revision=revision+1,updated_at=now() WHERE "+matrixWhere);
    await db.query("DELETE FROM central_plan_features WHERE "+matrixWhere);
    await db.query("INSERT INTO central_plan_features SELECT * FROM jsonb_populate_recordset(NULL::central_plan_features,$1)",[JSON.stringify(s)]);
  }else if(area==="feature-access"){
    await db.query("DELETE FROM feature_flags WHERE key LIKE 'access:%'");
    await db.query("INSERT INTO feature_flags(key,enabled) SELECT key,true FROM jsonb_to_recordset($1) AS x(key text)",[JSON.stringify(s)]);
  }else if(area==="trial-policy"){
    await db.query("UPDATE central_trial_policy SET enabled=$1,days=$2,self_service=$3,stripe_conversion=$4 WHERE id",[s.enabled,s.days,s.self_service,s.stripe_conversion]);
  }else if(area==="music-settings"){
    await db.query("UPDATE music_maintenance_settings SET scheduled=$1,uploads=$2 WHERE id",[s.scheduled,s.uploads]);
  }else if(area.startsWith("service:")){
    await db.query("UPDATE feature_flags SET enabled=$2,disabled=$3,maintenance_message=$4 WHERE key=$1",["maintenance:"+area.slice(8),s.enabled,s.disabled,s.maintenance_message]);
  }else throw new DriveError(400,"Unsupported configuration.");
  await store(db,area,actor,"Restored version "+row.id);
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.restore:"+area+":"+row.id]);
  return {ok:true};
}

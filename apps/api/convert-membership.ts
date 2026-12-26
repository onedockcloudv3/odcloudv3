import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {bundleEntitlements} from "./entitlements.ts";
type DB=Pool|PoolClient;
const MiB=1024**2;
const knownFormats=new Set("png jpg webp bmp gif heic tiff avif ico txt md html docx pptx odt rtf pdf pdf-split mp3 wav flac aac ogg m4a opus mp4 mov webm mkv avi mpeg 3gp zip tar tgz gz 7z rar extract".split(" "));
const videoSources=new Set(["mp4","mov","webm","mkv","avi","mpeg","3gp"]);
const largeImages=new Set(["png","jpg","webp","bmp"]);
export function convertLimits(premium:boolean){return {batch:premium?25:10,total: (premium?200:100)*MiB,file:50*MiB,largeImage: (premium?100:50)*MiB,presets:premium?20:0};}
export async function convertStatus(db:DB,owner?:string,storage=false){
 const flags=(await db.query("SELECT key FROM feature_flags WHERE enabled AND key=ANY($1::text[])",[["maintenance:convert","maintenance:convertPremium","maintenance:drive"]])).rows;
 const paused=(k:string)=>flags.some(f=>f.key==="maintenance:"+k);
 // Existing active bundles, family/business members and active trials inherit Convert Premium.
 const premium=!!owner&&!paused("convertPremium")&&((await bundleEntitlements(db,owner)).length>0||!!(await db.query("SELECT 1 FROM central_bundle_subscriptions WHERE owner_id=$1 AND plan_key IN ('plus','premium500','premium','ultimate','ultimate3','ultimate5') AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[owner])).rowCount);
 return {signedIn:!!owner,accountId:owner??null,premium,enabled:!paused("convert"),drive:!!owner&&storage&&!paused("drive")&&!paused("convert"),limits:convertLimits(premium)};
}
const presetFields=new Set("format-source format-target image-quality image-width image-height image-aspect image-flatten image-background batch-format doc-rotation doc-dpi doc-compression doc-ocr audio-format audio-bitrate audio-sample-rate audio-channels audio-normalize audio-strip video-format video-bitrate video-resolution video-fps video-mute video-strip archive-format archive-level archive-create-format".split(" "));
export function cleanPreset(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))throw new DriveError(400,"Invalid preset.");
 const result:Record<string,string|boolean>={};
 for(const [key,v] of Object.entries(value)){
  if(!presetFields.has(key)||!(typeof v==="boolean"||typeof v==="string"&&v.length<=32))throw new DriveError(400,"Invalid preset setting.");
  result[key]=v;
 }
 return result;
}
export function validateActivity(body:Record<string,unknown>,premium:boolean){
 const {id,source,target,input,output}=body;
 if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||typeof source!=="string"||typeof target!=="string"||!knownFormats.has(source)||!knownFormats.has(target)||typeof input!=="number"||!Number.isSafeInteger(input)||input<1||input>(premium&&largeImages.has(source)?100:50)*MiB||typeof output!=="number"||!Number.isSafeInteger(output)||output<1||output>50*MiB)throw new DriveError(400,"Invalid conversion activity.");
 if(!premium&&videoSources.has(source))throw new DriveError(403,"Video conversion requires Convert Premium.");
 return {id,source,target,input,output};
}
export async function convertAccount(db:DB,owner:string){
 const [prefs,history,usage]=await Promise.all([
  db.query("SELECT presets FROM convert_preferences WHERE owner_id=$1",[owner]),
  db.query("SELECT source,target,input_bytes::float8 AS input,output_bytes::float8 AS output,extract(epoch FROM created_at)*1000 AS time FROM convert_activity WHERE owner_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100",[owner]),
  db.query("SELECT completed::float8 AS completed,input_bytes::float8 AS input,output_bytes::float8 AS output FROM convert_monthly WHERE owner_id=$1 AND month=date_trunc('month',now() AT TIME ZONE 'UTC')::date",[owner])
 ]);
 return {presets:prefs.rows[0]?.presets??{},history:history.rows.map(r=>({...r,time:Number(r.time)})),usage:usage.rows[0]??{completed:0,input:0,output:0}};
}
export async function convertWrite(db:PoolClient,owner:string,body:Record<string,unknown>,premium:boolean){
 await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
 if(body.operation==="record"){
  const a=validateActivity(body,premium);
  const inserted=await db.query("INSERT INTO convert_activity(owner_id,id,source,target,input_bytes,output_bytes) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",[owner,a.id,a.source,a.target,a.input,a.output]);
  if(inserted.rowCount){
   await db.query("INSERT INTO convert_monthly(owner_id,month,completed,input_bytes,output_bytes) VALUES($1,date_trunc('month',now() AT TIME ZONE 'UTC')::date,1,$2,$3) ON CONFLICT(owner_id,month) DO UPDATE SET completed=convert_monthly.completed+1,input_bytes=convert_monthly.input_bytes+EXCLUDED.input_bytes,output_bytes=convert_monthly.output_bytes+EXCLUDED.output_bytes",[owner,a.input,a.output]);
   await db.query("DELETE FROM convert_activity WHERE owner_id=$1 AND id NOT IN (SELECT id FROM convert_activity WHERE owner_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100)",[owner]);
   await db.query("DELETE FROM convert_monthly WHERE owner_id=$1 AND month < date_trunc('month',now() AT TIME ZONE 'UTC')::date - interval '12 months'",[owner]);
  }
 }else if(body.operation==="clear"){await db.query("DELETE FROM convert_activity WHERE owner_id=$1",[owner]);}
 else if(body.operation==="preset-save"||body.operation==="preset-delete"){
  if(typeof body.name!=="string"||!body.name.trim()||body.name.trim().length>40||["__proto__","constructor","prototype"].includes(body.name.trim()))throw new DriveError(400,"Enter a preset name (1–40 characters).");
  const name=body.name.trim(),prefs=(await db.query("SELECT presets FROM convert_preferences WHERE owner_id=$1",[owner])).rows[0]?.presets??{};
  if(body.operation==="preset-save"){if(!premium)throw new DriveError(403,"Convert Premium required.");if(!Object.hasOwn(prefs,name)&&Object.keys(prefs).length>=20)throw new DriveError(409,"Preset limit reached.");prefs[name]=cleanPreset(body.settings);}
  else delete prefs[name];
  await db.query("INSERT INTO convert_preferences(owner_id,presets) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO UPDATE SET presets=EXCLUDED.presets",[owner,JSON.stringify(prefs)]);
 }else throw new DriveError(400,"Unsupported conversion operation.");
 return convertAccount(db,owner);
}
export async function convertAdmin(db:DB){
 const [usage,flags]=await Promise.all([db.query("SELECT count(*)::int AS accounts,COALESCE(sum(completed),0)::text AS completed,COALESCE(sum(input_bytes),0)::text AS input,COALESCE(sum(output_bytes),0)::text AS output FROM convert_monthly WHERE month=date_trunc('month',now() AT TIME ZONE 'UTC')::date"),db.query("SELECT key FROM feature_flags WHERE enabled AND key IN ('maintenance:convert','maintenance:convertPremium')")]);
 return {usage:usage.rows[0],paused:flags.rows.some(r=>r.key==="maintenance:convert"),premiumPaused:flags.rows.some(r=>r.key==="maintenance:convertPremium")};
}

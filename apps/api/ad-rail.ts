import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";

// Vertical advertising space in the left side area. Everything here is controlled from the admin console.
export const adAudiences=["all","signed-out","signed-in"] as const;
export const adWidths=[160,200,300] as const;
export const adPages=["all","home","drive","music","photos","videos","radio","office","life","family","business","vault","transfer"] as const;
export type AdRail={revision:number;enabled:boolean;audience:typeof adAudiences[number];width:typeof adWidths[number];
  link:string;alt:string;label:string;pages:string[];hasImage:boolean};
export const emptyAdRail:AdRail={revision:0,enabled:false,audience:"all",width:200,link:"",alt:"",label:"Advertisement",pages:["all"],hasImage:false};
const maxImageBytes=2*1024*1024;
export function adImage(value:unknown){
  const invalid=()=>new DriveError(400,"Choose a PNG, JPEG, WebP or GIF image up to 400 KiB.");
  const match=typeof value==="string"?/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value):null;
  if(!match)throw invalid();
  const bytes=Buffer.from(match[2],"base64");
  if(bytes.length<32||bytes.length>maxImageBytes)throw invalid();
  const head=bytes.subarray(0,12);
  const ok=match[1]==="image/png"?head.subarray(0,8).toString("hex")==="89504e470d0a1a0a":
    match[1]==="image/jpeg"?head.subarray(0,3).toString("hex")==="ffd8ff":
    match[1]==="image/gif"?["GIF87a","GIF89a"].includes(head.subarray(0,6).toString("latin1")):
    head.subarray(0,4).toString("latin1")==="RIFF"&&head.subarray(8,12).toString("latin1")==="WEBP";
  if(!ok)throw invalid();
  return {bytes,type:match[1]};
}
export function adLink(value:unknown){
  if(value==null||value==="")return "";
  const bad=()=>new DriveError(400,"Use an https:// link or a path on this site, such as /features.");
  if(typeof value!=="string"||value.length>400||/[\s\\]/.test(value))throw bad();
  if(/^\/(?!\/)/.test(value))return value;
  let url;
  try{url=new URL(value);}catch{throw bad();}
  if(url.protocol!=="https:"||url.username||url.password)throw bad();
  return url.href;
}
function text(value:unknown,max:number,field:string,required=false){
  if(typeof value!=="string"||value.length>max||/[\u0000-\u001f<>]/.test(value)||required&&!value.trim())
    throw new DriveError(400,`Check the ${field}: up to ${max} characters, no line breaks or angle brackets.`);
  return value.trim();
}
export function validateAdRail(body:Record<string,unknown>){
  const {enabled,audience,width}=body;
  if(typeof enabled!=="boolean"||!adAudiences.includes(audience as never)||!adWidths.includes(width as never))
    throw new DriveError(400,"Check the visibility, audience and width.");
  const pages=body.pages===undefined?["all"]:body.pages;
  if(!Array.isArray(pages)||!pages.length||pages.some(p=>!adPages.includes(p as never))||new Set(pages).size!==pages.length)
    throw new DriveError(400,"Choose one or more valid advertising page placements.");
  return {enabled,audience:audience as AdRail["audience"],width:width as AdRail["width"],pages:pages as string[],
    link:adLink(body.link),alt:text(body.alt??"",120,"description"),label:text(body.label??"Advertisement",24,"label",true)};
}
function shape(row:Record<string,unknown>|undefined):AdRail{
  if(!row)return emptyAdRail;
  return {revision:Number(row.revision),enabled:Boolean(row.enabled),audience:row.audience as AdRail["audience"],
    width:row.width as AdRail["width"],link:String(row.link??""),alt:String(row.alt??""),label:String(row.label??"Advertisement"),pages:Array.isArray(row.pages)?row.pages.map(String):["all"],
    hasImage:Boolean(row.has_image)};
}
const columns="revision,enabled,audience,width,link,alt,label,pages,image IS NOT NULL AS has_image";
/** Public read used while rendering pages. It must never take a page down, so failures mean "no ad". */
export async function readAdRail(db:Pick<Pool,"query">):Promise<AdRail>{
  try{return shape((await db.query(`SELECT ${columns} FROM site_ad_rail WHERE singleton`)).rows[0]);}
  catch(error){console.error("Advertising space unavailable; has migration 1203 run?",error);return emptyAdRail;}
}
export async function adRailAdmin(db:Pick<Pool,"query">){
  const {rows:[row]}=await db.query(`SELECT ${columns},updated_at,image_type,encode(image,'base64') AS image_data FROM site_ad_rail WHERE singleton`);
  return {...shape(row),updatedAt:row?.updated_at??null,defaults:emptyAdRail,maxImageBytes,
    imagePreview:row?.image_data?`data:${row.image_type};base64,${row.image_data}`:null};
}
export async function saveAdRail(db:PoolClient,actor:string,body:Record<string,unknown>){
  const settings=validateAdRail(body);
  if(!Number.isSafeInteger(body.revision))throw new DriveError(400,"Refresh the advertising editor.");
  const {rows:[current]}=await db.query("SELECT image IS NOT NULL AS has_image FROM site_ad_rail WHERE singleton FOR UPDATE");
  const image=body.image===undefined?undefined:body.image===null?null:adImage(body.image);
  const willHaveImage=image===undefined?Boolean(current?.has_image):image!==null;
  if(settings.enabled&&!willHaveImage)throw new DriveError(400,"Upload an image before showing the advertising space.");
  const result=await db.query(`UPDATE site_ad_rail SET enabled=$1,audience=$2,width=$3,link=$4,alt=$5,label=$6,pages=$7,
    image=CASE WHEN $8::boolean THEN $9::bytea ELSE image END,image_type=CASE WHEN $8::boolean THEN $10 ELSE image_type END,
    revision=revision+1,updated_at=now() WHERE singleton AND revision=$11`,
    [settings.enabled,settings.audience,settings.width,settings.link,settings.alt,settings.label,settings.pages,
     image!==undefined,image?image.bytes:null,image?image.type:null,body.revision]);
  if(!result.rowCount)throw new DriveError(409,"Another administrator changed the advertising space. Refresh to review it.");
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.ad-rail:"+(settings.enabled?"shown":"hidden")+":"+(Number(body.revision)+1)]);
  return {ok:true};
}
export async function adRailImage(db:Pick<Pool,"query">){
  const {rows:[row]}=await db.query("SELECT image,image_type FROM site_ad_rail WHERE singleton AND enabled AND image IS NOT NULL");
  return row?{bytes:row.image as Buffer,type:String(row.image_type)}:null;
}
/** The left advertising column is not shown on any page. */
export function adRailFor(_config:AdRail,_pathname:string,_authenticated:boolean){
  return null;
}

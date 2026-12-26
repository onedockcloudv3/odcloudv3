import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {openSecret,sealSecret} from "./account-crypto.ts";
import {requestSessionHash} from "./accounts.ts";
type Options={pool:Pool;origin:string;key:Buffer};
const send=(res:ServerResponse,status:number,value:unknown)=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(value));};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function owner(pool:Pool,token:string){if(!token)return null;const {rows:[r]}=await pool.query("SELECT users.id FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[token]);return r?.id??null;}
export async function handleConnect(req:IncomingMessage,res:ServerResponse,action:string,options:Options){
 try{
  const user=await owner(options.pool,requestSessionHash(req,options.origin));if(!user){send(res,401,{error:"Sign in to use OneDock Connect."});return;}
  const id=new URL(req.url??"/",options.origin).searchParams.get("id")??"";
  if(action==="connect"&&req.method==="GET"){const {rows}=await options.pool.query<{id:string;kind:string;encrypted_data:string;created_at:Date;updated_at:Date}>("SELECT id,kind,encrypted_data,created_at,updated_at FROM life_connect_records WHERE owner_id=$1 ORDER BY updated_at DESC",[user]);send(res,200,{records:rows.map(r=>({id:r.id,kind:r.kind,...JSON.parse(openSecret(r.encrypted_data,options.key,user).toString("utf8")),createdAt:r.created_at,updatedAt:r.updated_at}))});return;}
  if(req.headers.origin!==options.origin){send(res,403,{error:"Same-origin request required."});return;}
  if(req.method==="POST"||req.method==="PUT"){
   const chunks:Buffer[]=[];let size=0;for await(const c of req.iterator({destroyOnReturn:false})){size+=c.length;if(size>16384){send(res,413,{error:"Request too large."});return;}chunks.push(Buffer.from(c));}
   let body:any;try{body=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{send(res,400,{error:"Invalid request."});return;}
   const kind=String(body.kind??"");if(!["device","integration","maintenance","automation"].includes(kind)){send(res,400,{error:"Choose a valid Connect record type."});return;}
   const fields:Record<string,number>={name:120,brand:80,model:100,category:60,serialNumber:100,deviceId:100,location:120,status:30,connectionType:40,platform:80,accountLabel:100,website:240,lastChecked:10,purchaseDate:10,warrantyUntil:10,provider:100,notes:2500};
   const data:Record<string,string>={};for(const [k,max] of Object.entries(fields)){const v=body[k];data[k]=typeof v==="string"?v.trim().normalize("NFC").slice(0,max):"";}
   if(!data.name){send(res,400,{error:"Enter a name for this Connect record."});return;}
   if(data.website&&!/^https:\/\//i.test(data.website)){send(res,400,{error:"Website links must use HTTPS."});return;}
   for(const k of ["lastChecked","purchaseDate","warrantyUntil"])if(data[k]&&!/^\d{4}-\d{2}-\d{2}$/.test(data[k])){send(res,400,{error:"Enter valid dates."});return;}
   const encrypted=sealSecret(Buffer.from(JSON.stringify(data),"utf8"),options.key,user);
   if(req.method==="POST"){const {rows:[r]}=await options.pool.query("INSERT INTO life_connect_records(owner_id,kind,encrypted_data) VALUES($1,$2,$3) RETURNING id",[user,kind,encrypted]);send(res,201,{id:r.id,saved:true});return;}
   if(!uuid.test(id)){send(res,400,{error:"Choose a valid Connect record."});return;}
   const {rowCount}=await options.pool.query("UPDATE life_connect_records SET kind=$3,encrypted_data=$4,updated_at=now() WHERE owner_id=$1 AND id=$2",[user,id,kind,encrypted]);if(!rowCount){send(res,404,{error:"Connect record not found."});return;}send(res,200,{saved:true});return;
  }
  if(req.method==="DELETE"){if(!uuid.test(id)){send(res,400,{error:"Choose a valid record."});return;}await options.pool.query("DELETE FROM life_connect_records WHERE owner_id=$1 AND id=$2",[user,id]);send(res,200,{deleted:true});return;}
  send(res,405,{error:"Method not allowed."});
 }catch(error){console.error("OneDock Connect request failed",error);send(res,500,{error:"OneDock Connect is temporarily unavailable."});}
}
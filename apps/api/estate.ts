import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {openSecret,sealSecret} from "./account-crypto.ts";

type Options={pool:Pool;origin:string;key:Buffer};
const types=["document","checklist","contact","legacy"] as const;
type EstateType=typeof types[number];
const limits:Record<string,number>={title:160,category:60,documentType:60,fileId:120,location:160,reference:120,date:10,expiryDate:10,notes:3000,completed:5,fullName:120,relationship:80,phone:50,email:254,instructions:4000,priority:20,recipient:160,releaseCondition:240,message:6000};
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().normalize("NFC").slice(0,max):"";
function json(res:ServerResponse,status:number,value:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(value));}
async function body(req:IncomingMessage){const chunks:Buffer[]=[];let size=0;for await(const part of req){size+=part.length;if(size>16384)throw Object.assign(new Error("Request too large."),{status:413});chunks.push(Buffer.from(part));}try{const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(v&&typeof v==="object"&&!Array.isArray(v))return v as Record<string,unknown>;}catch{}throw Object.assign(new Error("Invalid JSON body."),{status:400});}
function encrypt(value:Record<string,string>,key:Buffer,owner:string){return sealSecret(Buffer.from(JSON.stringify(value),"utf8"),key,owner);}
function decrypt(value:string,key:Buffer,owner:string){return JSON.parse(openSecret(value,key,owner).toString("utf8")) as Record<string,string>;}
export async function handleEstate(req:IncomingMessage,res:ServerResponse,owner:string,options:Options){
 try{
  const url=new URL(req.url??"/",options.origin),type=url.searchParams.get("type")??"",id=url.searchParams.get("id")??"";
  if(req.method==="GET"){
   if(!types.includes(type as EstateType)){json(res,400,{error:"Choose a valid Estate record type."});return;}
   const {rows}=await options.pool.query<{id:string;encrypted_data:string;created_at:Date;updated_at:Date}>("SELECT id,encrypted_data,created_at,updated_at FROM life_estate_records WHERE owner_id=$1 AND record_type=$2 ORDER BY updated_at DESC,created_at DESC",[owner,type]);
   json(res,200,{records:rows.map(row=>({id:row.id,...decrypt(row.encrypted_data,options.key,owner),createdAt:row.created_at,updatedAt:row.updated_at}))});return;
  }
  if(req.headers.origin!==options.origin){json(res,403,{error:"Same-origin request required."});return;}
  if(req.method==="POST"||req.method==="PUT"){
   const b=await body(req),recordType=clean(b.type,20) as EstateType;
   if(!types.includes(recordType)){json(res,400,{error:"Choose a valid Estate record type."});return;}
   const value=Object.fromEntries(Object.entries(limits).map(([key,max])=>[key,clean(b[key],max)])) as Record<string,string>;
   if(!value.title){json(res,400,{error:"Enter a title."});return;}
   if((value.date&&!/^\d{4}-\d{2}-\d{2}$/.test(value.date))||(value.expiryDate&&!/^\d{4}-\d{2}-\d{2}$/.test(value.expiryDate))){json(res,400,{error:"Enter valid dates."});return;}
   const sealed=encrypt(value,options.key,owner);
   if(req.method==="POST"){
    const {rows:[row]}=await options.pool.query<{id:string}>("INSERT INTO life_estate_records(owner_id,record_type,encrypted_data) VALUES($1,$2,$3) RETURNING id",[owner,recordType,sealed]);
    json(res,201,{id:row.id,saved:true});return;
   }
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)){json(res,400,{error:"Choose a valid record."});return;}
   const {rowCount}=await options.pool.query("UPDATE life_estate_records SET record_type=$3,encrypted_data=$4,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id,recordType,sealed]);
   if(!rowCount){json(res,404,{error:"Estate record not found."});return;}json(res,200,{saved:true});return;
  }
  if(req.method==="DELETE"){
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)){json(res,400,{error:"Choose a valid record."});return;}
   const {rowCount}=await options.pool.query("DELETE FROM life_estate_records WHERE owner_id=$1 AND id=$2",[owner,id]);
   if(!rowCount){json(res,404,{error:"Estate record not found."});return;}json(res,200,{deleted:true});return;
  }
  json(res,405,{error:"Method not allowed."});
 }catch(error){const status=typeof error==="object"&&error!==null&&"status" in error&&typeof error.status==="number"?error.status:500;if(status>=500)console.error("OneDock Estate request failed",error);json(res,status,{error:status>=500?"Estate request failed.":error instanceof Error?error.message:"Request failed."});}
}

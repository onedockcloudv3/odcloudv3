import type {ServerResponse} from "node:http";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import type {Pool} from "pg";
import {ZipFile} from "yazl";
import type {FileStorage} from "./drive-files.ts";
import {DriveError} from "./drive.ts";

const maxRowsPerTable=50_000;
const maxFiles=10_000;
const maxBinaryBytes=256*1024*1024;
const deniedTables=/^(users|sessions|account_tokens|pending_email_changes|account_rate_limits|sync_devices|audit_logs|feature_flags|schema_migrations|stripe_|billing_payment|payment_methods|login_|password_|email_verification)/i;
const deniedColumns=/(^|_)(password|token|secret|credential|api_key|private_key|access_key|refresh_key|session_hash|totp|stripe|payment)(_|$)/i;
let activeExports=0;

function safeName(value:string){return value.normalize("NFC").replace(/[<>:"\\|?*\x00-\x1f\x7f]/g,"_").replace(/[. ]+$/g,"").slice(0,180)||"file";}

function exportJson(value:unknown){
  return JSON.stringify(value,(_key,item)=>{
    if(typeof item==="bigint")return item.toString();
    if(item instanceof Uint8Array)return {encoding:"base64",bytes:item.byteLength,data:Buffer.from(item).toString("base64")};
    return item;
  },2);
}

export async function exportAccountData(pool:Pool,storage:FileStorage|undefined,owner:string,res:ServerResponse){
 if(activeExports>=2)throw new DriveError(503,"Data exports are busy. Try again shortly.");
 activeExports++;
 const controller=new AbortController();
 const stop=()=>{if(!res.writableFinished)controller.abort();};
 const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30*60_000)]);
 res.once("close",stop);
 try{
  const {rows:[account]}=await pool.query("SELECT id,email,created_at,verified_at FROM users WHERE id=$1",[owner]);
  if(!account)throw new DriveError(404,"Account not found.");
  const {rows:tables}=await pool.query<{table_name:string;column_name:string;data_type:string}>(`
   SELECT c.table_name,c.column_name,c.data_type
   FROM information_schema.columns c
   JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name
   WHERE c.table_schema='public' AND t.table_type='BASE TABLE'
   ORDER BY c.table_name,c.ordinal_position`);
  const groups=new Map<string,{columns:string[];binary:Set<string>}>();
  for(const row of tables){
    if(deniedTables.test(row.table_name))continue;
    let group=groups.get(row.table_name);
    if(!group){group={columns:[],binary:new Set()};groups.set(row.table_name,group);}
    group.columns.push(row.column_name);
    if(row.data_type==="bytea")group.binary.add(row.column_name);
  }
  const data:Record<string,unknown>={account};
  const skipped:string[]=[];
  const binaries:{path:string;bytes:Buffer}[]=[];
  let binaryBudget=maxBinaryBytes;
  for(const [table,group] of groups){
   const ownerColumn=group.columns.includes("owner_id")?"owner_id":group.columns.includes("user_id")?"user_id":null;
   if(!ownerColumn)continue;
   const safeColumns=group.columns.filter(column=>!deniedColumns.test(column));
   if(!safeColumns.length)continue;
   const projection=safeColumns.map(column=>'"'+column.replaceAll('"','""')+'"').join(",");
   try{
    const result=await pool.query<Record<string,unknown>>(`SELECT ${projection} FROM public."${table.replaceAll('"','""')}" WHERE "${ownerColumn}"=$1 LIMIT $2`,[owner,maxRowsPerTable+1]);
    if(result.rows.length>maxRowsPerTable){skipped.push(table+": exceeded the per-table export limit");continue;}
    if(!result.rows.length)continue;
    for(const [index,row] of result.rows.entries()){
      for(const column of group.binary){
        const value=row[column];
        if(!Buffer.isBuffer(value))continue;
        if(value.length>binaryBudget){
          row[column]={omitted:true,bytes:value.length,reason:"export size limit"};
          skipped.push(table+"."+column+": a binary value was omitted because the export size limit was reached");
          continue;
        }
        const id=typeof row.id==="string"?row.id:String(index);
        const path=`binary/${safeName(table)}/${safeName(id)}-${safeName(column)}.bin`;
        binaries.push({path,bytes:value});
        binaryBudget-=value.length;
        row[column]={file:path,bytes:value.length};
      }
    }
    data[table]=result.rows;
   }catch{skipped.push(table+": could not be exported");}
  }
  const fileRows=storage?await pool.query<{id:string;name:string;folder_path:string;revision:number|null;created_at:Date;bytes:string;object_key:string;provider:string}>(`
   WITH RECURSIVE folder_paths AS (
    SELECT id,parent_id,name,owner_id,name::text AS path FROM folders WHERE owner_id=$1 AND parent_id IS NULL
    UNION ALL
    SELECT f.id,f.parent_id,f.name,f.owner_id,p.path||'/'||f.name FROM folders f JOIN folder_paths p ON f.parent_id=p.id AND f.owner_id=p.owner_id
   )
   SELECT f.id,f.name,COALESCE(fp.path,'') AS folder_path,v.revision,v.created_at,o.bytes::text,o.object_key,o.provider
   FROM file_versions v JOIN files f ON f.owner_id=v.owner_id AND f.id=v.file_id
   JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id
   LEFT JOIN folder_paths fp ON fp.id=f.folder_id AND fp.owner_id=f.owner_id
   WHERE v.owner_id=$1 AND o.provider='r2'
   ORDER BY f.id,v.created_at,v.id LIMIT $2`,[owner,maxFiles+1]):{rows:[]};
  const downloadable=fileRows.rows.slice(0,maxFiles);
  if(fileRows.rows.length>maxFiles)skipped.push("Drive files: exceeded the 10,000-version export limit");
  if(!storage)skipped.push("Drive file contents: storage service unavailable; metadata was included where available");
  const manifest={format:"OneDock personal data export",version:1,generatedAt:new Date().toISOString(),accountId:owner,
   included:Object.keys(data),fileVersions:downloadable.length,binaryFiles:binaries.length,skipped};
  const zip=new ZipFile(),output=zip.outputStream as Readable;
  zip.on("error",error=>output.destroy(error));
  zip.addBuffer(Buffer.from(exportJson(manifest)), "export-manifest.json");
  zip.addBuffer(Buffer.from(exportJson(data)), "data/account-data.json");
  zip.addBuffer(Buffer.from("OneDock personal data export\n\nThis archive contains account data and available Drive file versions. JSON files preserve application records. Binary columns are stored as files under binary/ and referenced from data/account-data.json. Passwords, authentication tokens, session secrets and payment credentials are intentionally excluded. See export-manifest.json for coverage and omissions.\n"),"README.txt");
  for(const item of binaries)zip.addBuffer(item.bytes,item.path);
  if(storage){
   for(const row of downloadable){
    const path=["Drive",row.folder_path,row.name].filter(Boolean).map(safeName).join("/");
    const archivePath=path+" ["+row.id+"] (revision "+(row.revision??"unknown")+")";
    zip.addReadStreamLazy(archivePath,{compress:false,mtime:row.created_at},callback=>{
     let settled=false;
     const finish=(stream:Readable)=>{if(settled)return;settled=true;callback(null,stream);};
     void(async()=>{
      const response=await fetch(await storage.downloadUrl(row.object_key,row.name,900),{signal,redirect:"follow"});
      if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});throw new Error("An exported file could not be read.");}
      finish(Readable.fromWeb(response.body as import("node:stream/web").ReadableStream<Uint8Array>));
     })().catch(()=>finish(Readable.from(Buffer.from("OneDock could not read this file version during export.\n"))));
    });
   }
  }
  const filename="OneDock-personal-data.zip";
  res.setHeader("Content-Type","application/zip");
  res.setHeader("Content-Disposition",`attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader("Cache-Control","private, no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  const done=pipeline(output,res,{signal});
  zip.end();
  try{await done;}catch{if(!controller.signal.aborted&&!res.writableFinished){console.error("OneDock personal data export stream failed.");res.destroy();}}
 }finally{res.off("close",stop);if(!res.writableFinished)controller.abort();activeExports--;}
}

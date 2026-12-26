import {enforceConfiguredAccess} from "./shared-access.ts";
import {randomUUID,createHash} from "node:crypto";
import type {PoolClient} from "pg";
import type {IncomingMessage} from "node:http";
import type {Part} from "../../packages/storage/index.ts";
import {checkUploadQuota, saveFile, maxUploadBytes, type FileStorage} from "./drive-files.ts";
import {skipDuplicateSongUpload, hashBytes, isAudioFileName} from "./song-duplicates.ts";
import {DriveError, folderId, findFolder} from "./drive.ts";
export const partBytes = 8 * 1024 * 1024;
type Session = {id:string;name:string;folder_id:string|null;bytes:string;fingerprint:string;object_key:string;multipart_id:string;parts:(Part & {sha256?:string})[]};
export async function resumable(db:PoolClient, storage:FileStorage, owner:string, action:string, body:Record<string,unknown>, req:IncomingMessage) {
  const id = folderId(body.id,"upload ID");
  const {rows:[session]} = await db.query<Session>("SELECT * FROM drive_upload_sessions WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);
  if(action==="start") {
    const name = typeof body.name==="string" ? body.name.trim().normalize("NFC") : "";
    const size = Number(body.size);
    const fingerprint = typeof body.fingerprint==="string" ? body.fingerprint : "";
    const parent = body.folder ? folderId(body.folder) : null;
    if(!name || [...name].length>200 || /[\x00-\x1f\x7f/\\]/.test(name) || name==="." || name===".." || !Number.isSafeInteger(size) || size<=0 || size>maxUploadBytes || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new DriveError(400,"Invalid upload metadata.");
    const existing = await db.query("SELECT id FROM files WHERE owner_id=$1 AND id=$2 AND upload_fingerprint=$3",[owner,id,fingerprint]);
    if(existing.rowCount) return {done:true,offset:size};
    if(session) {
      if(session.name!==name || Number(session.bytes)!==size || session.folder_id!==parent || session.fingerprint!==fingerprint) throw new DriveError(409,"Upload metadata changed.");
      await db.query("UPDATE drive_upload_sessions SET updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id]);
      return {offset:Math.min(size,session.parts.length*partBytes)};
    }
    if(parent) await findFolder(db,owner,parent);
    await checkUploadQuota(db,owner,size);
    const active=await db.query("SELECT count(*)::int AS n FROM drive_upload_sessions WHERE owner_id=$1",[owner]);
    if(Number(active.rows[0].n)>=20) throw new DriveError(409,"Too many unfinished uploads.");
    const key="drive/"+owner+"/"+randomUUID();
    const multipart=await storage.begin(key);
    try {await db.query("INSERT INTO drive_upload_sessions(owner_id,id,name,folder_id,bytes,fingerprint,object_key,multipart_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[owner,id,name,parent,size,fingerprint,key,multipart]);}
    catch(error){await storage.abort(key,multipart).catch(()=>{});throw error;}
    return {offset:0};
  }
  if(!session){if(action==="finish"){const existing=await db.query("SELECT id FROM files WHERE owner_id=$1 AND id=$2 AND upload_fingerprint IS NOT NULL AND deleted_at IS NULL",[owner,id]);if(existing.rowCount)return {file:{id},alreadyCompleted:true};}throw new DriveError(404,"Upload session not found.");}
  if(action==="cancel"){
    await storage.abort(session.object_key,session.multipart_id);
    await db.query("DELETE FROM drive_upload_sessions WHERE owner_id=$1 AND id=$2",[owner,id]);
    return {ok:true};
  }
  const size=Number(session.bytes);
  const offset=Math.min(size,session.parts.length*partBytes);
  if(action==="part"){
    if(Number(body.offset)!==offset || offset>=size) throw new DriveError(409,"Upload checkpoint changed. Retry.");
    const expected=Math.min(partBytes,size-offset);
    if(req.headers["content-type"]!=="application/octet-stream" || Number(req.headers["content-length"])!==expected) throw new DriveError(400,"Invalid part length.");
    const chunks:Buffer[]=[];let received=0;
    for await(const chunk of req.iterator({destroyOnReturn:false})){received+=chunk.length;if(received>expected)throw new DriveError(400,"Part too large.");chunks.push(chunk);}
    if(received!==expected)throw new DriveError(400,"Incomplete part.");
    const bytes=Buffer.concat(chunks);
    const sha256=createHash("sha256").update(bytes).digest("hex");
    const part={...await storage.uploadPart(session.object_key,session.multipart_id,session.parts.length+1,bytes),sha256};
    await db.query("UPDATE drive_upload_sessions SET parts=$3::jsonb,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id,JSON.stringify([...session.parts,part])]);
    return {offset:offset+expected};
  }
  if(action!=="finish" || offset!==size)throw new DriveError(409,"Upload is incomplete.");
  if(session.parts.some(part=>!part.sha256 || !/^[a-f0-9]{64}$/.test(part.sha256)))throw new DriveError(409,"Older upload checkpoint cannot be verified. Cancel and restart upload.");
  const verified=createHash("sha256").update(Buffer.concat(session.parts.map(part=>Buffer.from(part.sha256!,"hex")))).digest("hex");
  if(verified!==session.fingerprint)throw new DriveError(409,"File integrity verification failed. Cancel and restart upload.");
  let contentSha256:string|undefined;
  let audioBytes:Uint8Array|undefined;
  let completedEarly=false;
  if(isAudioFileName(session.name) && storage.download){
    try{
      await storage.complete(session.object_key,session.multipart_id,session.parts);
      completedEarly=true;
    }catch(error){
      if(!storage.size || await storage.size(session.object_key).catch(()=>-1)!==size)throw error;
      completedEarly=true;
    }
    try{
      audioBytes=await storage.download(session.object_key);
      contentSha256=hashBytes(audioBytes);
    }catch{audioBytes=undefined;}
  }
  const duplicate=await skipDuplicateSongUpload(db,owner,{id,name:session.name,size},{contentSha256,bytes:audioBytes});
  if(duplicate){
    if(completedEarly)await storage.remove(session.object_key).catch(()=>{});
    else await storage.abort(session.object_key,session.multipart_id).catch(()=>{});
    await db.query("DELETE FROM drive_upload_sessions WHERE owner_id=$1 AND id=$2",[owner,id]);
    return duplicate;
  }
  const result=await saveFile(db,storage,owner,{id,name:session.name,parent:session.folder_id,size},{key:session.object_key,fingerprint:session.fingerprint,contentSha256},{});
  if(result.created){
    await enforceConfiguredAccess(db,owner,"drive.upload");
    if(size>0)await enforceConfiguredAccess(db,owner,"transfer.bytes",size);
    if(!completedEarly){
      try{await storage.complete(session.object_key,session.multipart_id,session.parts);}
      catch(error){
        if(!storage.size || await storage.size(session.object_key).catch(()=>-1)!==size)throw error;
      }
    }
    if(storage.size && await storage.size(session.object_key)!==size)throw new DriveError(409,"Completed object size mismatch.");
  }else{
    await storage.abort(session.object_key,session.multipart_id).catch(()=>{});
  }
  await db.query("DELETE FROM drive_upload_sessions WHERE owner_id=$1 AND id=$2",[owner,id]);
  return {file:result.file};
}
export async function cleanupUploads(db:PoolClient,storage:FileStorage){
 const {rows}=await db.query<Session & {owner_id:string}>("SELECT * FROM drive_upload_sessions WHERE updated_at<now()-interval '7 days' ORDER BY updated_at LIMIT 10 FOR UPDATE SKIP LOCKED");
 for(const row of rows){
  try{await storage.abort(row.object_key,row.multipart_id);await db.query("DELETE FROM drive_upload_sessions WHERE owner_id=$1 AND id=$2",[row.owner_id,row.id]);}catch{console.error("Expired upload cleanup failed");}
 }
}

import {repairMusic} from "./music-inference.ts";
import {transformAudio} from "./music-transform.ts";
import {saveFile,restoreVersion,reserveQuota} from "./drive-files.ts";
import {randomUUID,createHash} from "node:crypto";
import {verifyAudio} from "./audio-integrity.ts";
import {readEmbeddedMusicTags} from "./music-tags.ts";
import {musicFeatures} from "./admin.ts";
import type {Pool} from "pg";
import type {FileStorage} from "./drive-files.ts";
const supported=["mp3","wav","m4a","aac","ogg","oga","opus","flac"];
const candidates=[...supported,"wma","aiff","aif","alac","ape","amr","mid","midi","mka","ac3","dts"];
export async function runMusicJob(pool:Pool,storage:FileStorage){
 let jobId:string|undefined;const db=await pool.connect();
 try{
 await db.query("BEGIN");
 const {rows:[job]}=await db.query("SELECT * FROM music_admin_jobs WHERE state IN ('queued','running') ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED");
 if(!job){await db.query("COMMIT");return;}jobId=job.id;
 const {rows}=await db.query(`SELECT f.id,f.owner_id,f.name,f.folder_id,v.id AS version_id,v.content_sha256,o.object_key,o.bytes,o.provider FROM files f LEFT JOIN LATERAL (SELECT * FROM file_versions WHERE file_id=f.id AND owner_id=f.owner_id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=f.owner_id WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) AND ($2::uuid IS NULL OR f.id>$2) AND ($3::uuid[] IS NULL OR f.id=ANY($3)) ORDER BY f.id LIMIT 5`,[candidates,job.cursor_id,job.target_ids]);
 let issues=0;const features=await musicFeatures(db);
 for(const f of rows){
 const ext=f.name.split(".").pop().toLowerCase();let status="ok",detail="Storage reference and format checked";
 if(!supported.includes(ext)){status="unsupported";detail="Unsupported web audio extension";}
 else if(!f.object_key||Number(f.bytes)===0){status="broken";detail="Missing storage reference or empty audio file";}
 else if(f.provider!=="r2"){status="unsupported";detail="Unsupported storage provider";}
 else if(storage.size){try{const size=await storage.size(f.object_key);if(size===undefined||size!==Number(f.bytes)){status="suspect";detail="Storage size missing or mismatched";}}catch{status="unverified";detail="Storage check failed; retry required";}}
 else{status="unverified";detail="Storage size check unavailable";}
 if((job.kind==="deep"||job.kind==="repair")&&status==="ok"){const result=await verifyAudio(await storage.mediaUrl(f.object_key,"application/octet-stream"),f.content_sha256,Number(f.bytes));status=result.status;detail=result.detail;}
 if(job.kind==="artwork"&&features.musicMetadata&&f.object_key&&f.version_id&&f.provider==="r2"){const existing=await db.query("SELECT 1 FROM music_embedded_artwork WHERE owner_id=$1 AND file_id=$2 AND version_id=$3",[f.owner_id,f.id,f.version_id]);if(!existing.rowCount){try{const bytes=await transformAudio(await storage.mediaUrl(f.object_key,"application/octet-stream"),"artwork");const key="music-artwork/"+f.owner_id+"/"+f.version_id+".jpg";await db.query("SAVEPOINT artwork_write");try{await reserveQuota(db,f.owner_id,bytes.length);await storage.upload(key,bytes);await db.query("INSERT INTO music_artwork_objects(owner_id,object_key,bytes) VALUES($1,$2,$3)",[f.owner_id,key,bytes.length]);await db.query("INSERT INTO music_embedded_artwork(owner_id,file_id,version_id,object_key) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[f.owner_id,f.id,f.version_id,key]);await db.query("RELEASE SAVEPOINT artwork_write");}catch(e){await db.query("ROLLBACK TO SAVEPOINT artwork_write");await storage.remove(key).catch(()=>{});throw e;}}catch{status="unverified";detail="Artwork unavailable or extraction failed";}await db.query("INSERT INTO music_artwork_attempts(version_id) VALUES($1) ON CONFLICT(version_id) DO UPDATE SET checked_at=now()",[f.version_id]);}}
 if(job.kind==="convert"&&f.object_key&&f.provider==="r2"){const format=job.output_format;if(!["mp3","flac","wav"].includes(format))throw Error("Invalid output format");const bytes=await transformAudio(await storage.mediaUrl(f.object_key,"application/octet-stream"),format);const hash=createHash("sha256").update(bytes).digest("hex");await saveFile(db,storage,f.owner_id,{id:randomUUID(),name:f.name.replace(/\\.[^.]+$/,"").slice(0,170)+" (converted)."+format,parent:f.folder_id,size:bytes.length},{bytes,fingerprint:hash,contentSha256:hash},{});detail="Converted copy created";}
 if(job.kind==="recover"){const versions=await db.query("SELECT v.id,v.content_sha256,o.object_key,o.bytes FROM file_versions v JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id WHERE v.owner_id=$1 AND v.file_id=$2 AND v.id<>$3 AND o.provider='r2' ORDER BY v.revision DESC NULLS LAST,v.created_at DESC LIMIT 5",[f.owner_id,f.id,f.version_id]);status="unverified";detail="No verified healthy previous version";for(const version of versions.rows){const check=await verifyAudio(await storage.mediaUrl(version.object_key,"application/octet-stream"),version.content_sha256,Number(version.bytes));if(check.status==="ok"){const current=await db.query("SELECT id FROM file_versions WHERE owner_id=$1 AND file_id=$2 ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1",[f.owner_id,f.id]);if(current.rows[0]?.id!==f.version_id)throw Error("Track changed during recovery");const restored=await restoreVersion(db,f.owner_id,{id:f.id,versionId:version.id,requestId:randomUUID()});f.version_id=restored.versionId;status="ok";detail="Verified previous version restored";break;}}}
 if(status!=="ok")issues++;
 await db.query("INSERT INTO music_admin_diagnostics(file_id,version_id,status,detail) VALUES($1,$2,$3,$4) ON CONFLICT(file_id) DO UPDATE SET version_id=excluded.version_id,status=excluded.status,detail=excluded.detail,checked_at=now()",[f.id,f.version_id,status,detail]);
 if(features.musicMetadata&&["metadata","repair"].includes(job.kind)&&f.version_id&&supported.includes(ext)&&status!=="broken"){
   const ids=[f.owner_id,f.id,f.version_id];
   const {rows:[existing]}=await db.query("SELECT tags FROM music_track_metadata WHERE owner_id=$1 AND file_id=$2 AND version_id=$3",ids);
   const prior=existing?.tags||{};
   let embedded={};
   if(f.provider==="r2"&&f.object_key)try{
     embedded=await readEmbeddedMusicTags(await storage.mediaUrl(f.object_key,"application/octet-stream"));
   }catch{}
   const tags={...prior};
   for(const [key,value] of Object.entries(repairMusic(f.name,prior,embedded))){
     if(value) tags[key]=value;
   }
   // Skip a concurrent user edit instead of replacing it with stale scan results.
   await db.query(`INSERT INTO music_track_metadata(owner_id,file_id,version_id,tags) VALUES($1,$2,$3,$4::jsonb)
     ON CONFLICT(owner_id,file_id,version_id) DO UPDATE SET tags=excluded.tags
     WHERE music_track_metadata.tags=$5::jsonb`,[...ids,JSON.stringify(tags),JSON.stringify(prior)]);
 }
 }
 await db.query("UPDATE music_admin_jobs SET state=$2,cursor_id=COALESCE($3,cursor_id),scanned=scanned+$4,issues=issues+$5,updated_at=now() WHERE id=$1",[job.id,rows.length<1?"completed":"running",rows.at(-1)?.id??null,rows.length,issues]);await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");if(jobId){const code=String((e as {code?:string})?.code||"unknown");const transient=["40001","40P01","08006","ETIMEDOUT","ECONNRESET"].includes(code);await db.query("UPDATE music_admin_jobs SET failure_count=failure_count+1,state=CASE WHEN $2 AND failure_count<2 THEN 'queued' ELSE 'failed' END,error=$3,updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[jobId,transient,transient?"Temporary database or network failure":"Maintenance processing failed ("+code.slice(0,30)+")"]);}throw e;}finally{db.release();}
}
export function startMusicJobs(pool:Pool,storage:FileStorage){let busy=false;const timer=setInterval(()=>{if(busy)return;busy=true;void pool.query("SELECT enabled FROM feature_flags WHERE key=$1",["maintenance:backgroundJobs"]).then(async result=>{if(result.rows[0]?.enabled)return;await cleanupArtwork(pool,storage);await scheduleMusicMaintenance(pool);await runMusicJob(pool,storage);}).catch(()=>console.error("Music maintenance batch failed; will retry")).finally(()=>{busy=false;});},15000);timer.unref();}

export async function scheduleMusicMaintenance(pool:Pool){
 const db=await pool.connect();
 try{
 await db.query("BEGIN");
 await db.query("SELECT pg_advisory_xact_lock(7132942)");
 const {rows:[s]}=await db.query("SELECT * FROM music_maintenance_settings WHERE id=true FOR UPDATE");
 if(s){
 const active=await db.query("SELECT 1 FROM music_admin_jobs WHERE state IN ('queued','running') LIMIT 1");
 if(!active.rowCount){
 const due=(last:Date|null,interval:number)=>!last||Date.now()-new Date(last).getTime()>interval;
 if(s.scheduled&&due(s.last_scan,86400000)){
 await db.query("INSERT INTO music_admin_jobs(kind) VALUES('scan')");
 await db.query("UPDATE music_maintenance_settings SET last_scan=now() WHERE id=true");
 }else if(s.uploads&&(await musicFeatures(db)).musicMetadata){
 const base="SELECT f.id FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE file_id=f.id AND owner_id=f.owner_id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[])";
 if(due(s.last_artwork_scan,300000)){
 const {rows}=await db.query(base+" AND NOT EXISTS(SELECT 1 FROM music_embedded_artwork a WHERE a.version_id=v.id) AND NOT EXISTS(SELECT 1 FROM music_artwork_attempts a WHERE a.version_id=v.id AND a.checked_at>now()-interval '7 days') ORDER BY f.id LIMIT 100",[supported]);
 await db.query("UPDATE music_maintenance_settings SET last_artwork_scan=now() WHERE id=true");
 if(rows.length)await db.query("INSERT INTO music_admin_jobs(kind,target_ids) VALUES('artwork',$1)",[rows.map(r=>r.id)]);
 else if(due(s.last_upload_scan,300000))await queueMetadata();
 }else if(due(s.last_upload_scan,300000))await queueMetadata();
 async function queueMetadata(){
 const {rows}=await db.query(base+" AND NOT EXISTS(SELECT 1 FROM music_track_metadata m WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id) ORDER BY f.id LIMIT 100",[supported]);
 if(rows.length)await db.query("INSERT INTO music_admin_jobs(kind,target_ids) VALUES('metadata',$1)",[rows.map(r=>r.id)]);
 await db.query("UPDATE music_maintenance_settings SET last_upload_scan=now() WHERE id=true");
 }
 }
 }
 }
 await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
}

async function cleanupArtwork(pool:Pool,storage:FileStorage){const db=await pool.connect();try{await db.query("BEGIN");const {rows}=await db.query("SELECT o.* FROM music_artwork_objects o WHERE NOT EXISTS(SELECT 1 FROM music_embedded_artwork a WHERE a.object_key=o.object_key) ORDER BY o.created_at LIMIT 10 FOR UPDATE SKIP LOCKED");for(const o of rows){await storage.remove(o.object_key);await db.query("DELETE FROM music_artwork_objects WHERE object_key=$1",[o.object_key]);await db.query("UPDATE storage_quotas SET used_bytes=GREATEST(0,used_bytes-$2) WHERE owner_id=$1",[o.owner_id,o.bytes]);}await db.query("COMMIT");}catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}}

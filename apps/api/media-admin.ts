import {randomUUID} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import type {FileStorage} from "./drive-files.ts";
import {restoreVersion} from "./drive-files.ts";
import {DriveError,folderId} from "./drive.ts";

const extensions=["jpg","jpeg","png","webp","gif","avif"];
const featureKeys=["photos.dashboard","photos.thumbnail_regeneration","photos.integrity_scan","photos.repair","media.background_jobs","media.statistics"];
type MediaJob={id:string;kind:"scan"|"repair"|"regenerate";state:string;cursor_id:string|null;target_ids:string[]|null;error?:string|null};

export async function mediaFeatureEnabled(db:Pick<Pool,"query">|PoolClient,key:string){
 if(!featureKeys.includes(key))throw new DriveError(400,"Unknown media feature.");
 const {rows}=await db.query("SELECT enabled FROM feature_flags WHERE key=$1",["maintenance:"+key]);
 return !rows[0]?.enabled;
}

export async function mediaAdminRead(db:Pool,storage?:FileStorage){
 const [totals,formats,health,jobs,issues,flags,history]=await Promise.all([
  db.query(`SELECT count(*) FILTER(WHERE f.deleted_at IS NULL)::int AS files,
   count(*) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]))::int AS photos,
   COALESCE(sum(o.bytes) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[])),0)::text AS photo_bytes
   FROM files f LEFT JOIN LATERAL(SELECT object_id FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1)v ON true
   LEFT JOIN storage_objects o ON o.owner_id=f.owner_id AND o.id=v.object_id`,[extensions]),
  db.query(`SELECT substring(lower(name) FROM '[.]([a-z0-9]+)$') AS format,count(*)::int AS files FROM files
   WHERE deleted_at IS NULL AND substring(lower(name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) GROUP BY 1 ORDER BY files DESC`,[extensions]),
  db.query(`SELECT count(*) FILTER(WHERE o.id IS NULL OR o.object_key IS NULL OR o.bytes<=0)::int AS broken,
   count(*) FILTER(WHERE t.file_id IS NULL OR t.version_id IS DISTINCT FROM v.id)::int AS thumbnails_missing_or_stale,
   count(*) FILTER(WHERE o.provider<>'r2')::int AS unsupported_provider
   FROM files f LEFT JOIN LATERAL(SELECT id,object_id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1)v ON true
   LEFT JOIN storage_objects o ON o.owner_id=f.owner_id AND o.id=v.object_id
   LEFT JOIN photo_thumbnails t ON t.owner_id=f.owner_id AND t.file_id=f.id AND t.version_id=v.id
   WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[])`,[extensions]),
  db.query("SELECT id,kind,state,total,processed,issues,error,created_at,updated_at FROM media_admin_jobs ORDER BY created_at DESC LIMIT 30"),
  db.query("SELECT d.file_id,f.name,d.version_id,d.status,d.detail,d.checked_at FROM media_admin_diagnostics d JOIN files f ON f.owner_id=d.owner_id AND f.id=d.file_id WHERE f.deleted_at IS NULL AND d.status<>'ok' ORDER BY d.checked_at DESC LIMIT 100"),
  db.query("SELECT key,enabled FROM feature_flags WHERE key=ANY($1::text[])",[featureKeys.map(k=>"maintenance:"+k)]),
  db.query("SELECT captured_at,photos,photo_bytes,broken,missing_thumbnails,processed_jobs,job_issues FROM media_admin_stats ORDER BY captured_at DESC LIMIT 24")
 ]);
 const features=featureKeys.map(key=>({key,enabled:!flags.rows.some(r=>r.key==="maintenance:"+key&&r.enabled)}));
 const statsEnabled=features.find(f=>f.key==="media.statistics")?.enabled!==false;
 if(!statsEnabled){totals.rows[0].photos=0;totals.rows[0].photo_bytes="0";health.rows[0].broken=0;health.rows[0].thumbnails_missing_or_stale=0;health.rows[0].unsupported_provider=0;formats.rows.length=0;history.rows.length=0;}
 let thumbnailBatch:{jobId:string;items:{id:string;version:string;name:string;source:string}[]}|null=null;
 const active=jobs.rows.find(j=>j.kind==="regenerate"&&["queued","running"].includes(j.state)) as MediaJob|undefined;
 if(active&&!storage){
  await db.query("UPDATE media_admin_jobs SET state='failed',error='Object storage is unavailable for thumbnail regeneration.',updated_at=now() WHERE id=$1",[active.id]);
  active.state="failed";active.error="Object storage is unavailable for thumbnail regeneration.";
 }
 if(active&&storage&&features.find(f=>f.key==="photos.thumbnail_regeneration")?.enabled&&features.find(f=>f.key==="media.background_jobs")?.enabled){
  const {rows}=await db.query(`SELECT f.id,f.name,v.id AS version_id,o.object_key,o.bytes
   FROM files f LEFT JOIN LATERAL(SELECT id,object_id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1)v ON true
   JOIN storage_objects o ON o.owner_id=f.owner_id AND o.id=v.object_id AND o.provider='r2'
   LEFT JOIN photo_thumbnails t ON t.owner_id=f.owner_id AND t.file_id=f.id AND t.version_id=v.id
   WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) AND t.file_id IS NULL
   AND ($2::uuid IS NULL OR f.id>$2) AND ($3::uuid[] IS NULL OR f.id=ANY($3)) ORDER BY f.id LIMIT 1`,[extensions,active.cursor_id,active.target_ids]);
  const items:{id:string;version:string;name:string;source:string}[]=[];
  if(rows[0]&&Number(rows[0].bytes)>0&&Number(rows[0].bytes)<=20*1024*1024){
   try{
    const url=await storage.mediaUrl(rows[0].object_key,"application/octet-stream");
    const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
    if(response.ok){
     const bytes=new Uint8Array(await response.arrayBuffer());
     if(bytes.length<=20*1024*1024){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));items.push({id:rows[0].id,version:rows[0].version_id,name:rows[0].name,source:btoa(binary)});}
    }
   }catch{}
  }
  thumbnailBatch={jobId:active.id,items};
  if(!rows.length){await db.query("UPDATE media_admin_jobs SET state='completed',updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[active.id]);active.state="completed";}
  else if(!items.length){await db.query("UPDATE media_admin_jobs SET state='failed',error='Unable to retrieve source image for thumbnail generation.',updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[active.id]);active.state="failed";active.error="Unable to retrieve source image for thumbnail generation.";}
 }
 return {totals:totals.rows[0],formats:formats.rows,health:health.rows[0],jobs:jobs.rows,issues:issues.rows,features,history:history.rows,thumbnailBatch};
}

export async function mediaAdminWrite(db:PoolClient,actor:string,body:Record<string,unknown>){
 if(body.action==="media-feature"){
  const key=String(body.key);
  if(!featureKeys.includes(key)||typeof body.enabled!=="boolean")throw new DriveError(400,"Invalid media feature setting.");
  await db.query("INSERT INTO feature_flags(key,enabled) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET enabled=EXCLUDED.enabled",["maintenance:"+key,!body.enabled]);
  if(!body.enabled&&key==="photos.thumbnail_regeneration")await db.query("UPDATE media_admin_jobs SET state='cancelled',updated_at=now() WHERE kind='regenerate' AND state IN ('queued','running')");
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.media-feature:"+key+":"+body.enabled]);
  return {ok:true};
 }
 if(body.action==="media-job"){
  const kind=String(body.kind);
  if(!["scan","repair","regenerate"].includes(kind))throw new DriveError(400,"Invalid media job.");
  const required=kind==="scan"?"photos.integrity_scan":kind==="repair"?"photos.repair":"photos.thumbnail_regeneration";
  if(!await mediaFeatureEnabled(db,required))throw new DriveError(403,"This media operation is disabled.");
  let ids:string[]|null=null;
  if(body.ids!==undefined){if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>500)throw new DriveError(400,"Select 1 to 500 media files.");ids=[...new Set(body.ids.map(id=>folderId(id,"file")))];}
  await db.query("SELECT pg_advisory_xact_lock(7132943)");
  if((await db.query("SELECT id FROM media_admin_jobs WHERE state IN ('queued','running') LIMIT 1")).rowCount)throw new DriveError(409,"A media job is already active.");
  const {rows:[count]}=await db.query("SELECT count(*)::int AS n FROM files f WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) AND ($2::uuid[] IS NULL OR f.id=ANY($2))",[extensions,ids]);
  const {rows:[job]}=await db.query("INSERT INTO media_admin_jobs(kind,target_ids,total) VALUES($1,$2,$3) RETURNING id",[kind,ids,count.n]);
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.media-job:"+kind]);
  return {ok:true,id:job.id,total:count.n};
 }
 if(body.action==="media-job-control"){
  const id=folderId(body.id,"job"),operation=String(body.operation);
  await db.query("SELECT pg_advisory_xact_lock(7132943)");
  if(operation==="cancel"){
   if(!(await db.query("UPDATE media_admin_jobs SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[id])).rowCount)throw new DriveError(409,"Job is no longer active.");
  }else if(operation==="retry"){
   if((await db.query("SELECT id FROM media_admin_jobs WHERE state IN ('queued','running') LIMIT 1")).rowCount)throw new DriveError(409,"Another media job is already active.");
   if(!(await db.query("UPDATE media_admin_jobs SET state='queued',processed=0,issues=0,error=NULL,cursor_id=NULL,updated_at=now() WHERE id=$1 AND state IN ('failed','cancelled','completed')",[id])).rowCount)throw new DriveError(409,"Job cannot be retried.");
  }else throw new DriveError(400,"Invalid job operation.");
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.media-job:"+operation+":"+id]);
  return {ok:true};
 }
 if(body.action==="media-thumbnail-save"){
  if(!await mediaFeatureEnabled(db,"photos.thumbnail_regeneration")||!await mediaFeatureEnabled(db,"media.background_jobs"))throw new DriveError(403,"Thumbnail regeneration or background processing is disabled.");
  const id=folderId(body.id,"file"),version=folderId(body.version,"version"),jobId=folderId(body.jobId,"job");
  if(typeof body.thumbnail!=="string"||body.thumbnail.length>87384||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.thumbnail))throw new DriveError(400,"Invalid thumbnail.");
  const bytes=Buffer.from(body.thumbnail,"base64");
  if(bytes.length<20||bytes.length>65536||bytes.toString("ascii",0,4)!=="RIFF"||bytes.toString("ascii",8,12)!=="WEBP")throw new DriveError(400,"Thumbnail must be WebP under 64 KB.");
  const {rows:[file]}=await db.query("SELECT f.owner_id,v.id AS version_id FROM files f JOIN LATERAL(SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1)v ON true WHERE f.id=$1 AND f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($2::text[])",[id,extensions]);
  if(!file||file.version_id!==version)throw new DriveError(409,"Photo version changed.");
  const {rows:[job]}=await db.query("SELECT id FROM media_admin_jobs WHERE id=$1 AND kind='regenerate' AND state IN ('queued','running') FOR UPDATE",[jobId]);
  if(!job)throw new DriveError(409,"Thumbnail regeneration job is no longer active.");
  await db.query("INSERT INTO photo_thumbnails(owner_id,file_id,version_id,thumbnail) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,file_id) DO UPDATE SET version_id=EXCLUDED.version_id,thumbnail=EXCLUDED.thumbnail",[file.owner_id,id,version,bytes]);
  await db.query("INSERT INTO media_admin_diagnostics(owner_id,file_id,version_id,status,detail) VALUES($1,$2,$3,'ok','Thumbnail generated and verified') ON CONFLICT(owner_id,file_id) DO UPDATE SET version_id=EXCLUDED.version_id,status='ok',detail=EXCLUDED.detail,checked_at=now()",[file.owner_id,id,version]);
  await db.query("UPDATE media_admin_jobs SET processed=processed+1,cursor_id=GREATEST(COALESCE(cursor_id,'00000000-0000-0000-0000-000000000000'::uuid),$2::uuid),updated_at=now() WHERE id=$1",[jobId,id]);
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.media-thumbnail:"+id]);
  return {ok:true};
 }
 throw new DriveError(400,"Unknown media administration action.");
}

export async function runMediaJob(pool:Pool,storage:FileStorage){
 const db=await pool.connect();let job:MediaJob|undefined;
 try{
  await db.query("BEGIN");
  const {rows:[next]}=await db.query("SELECT * FROM media_admin_jobs WHERE kind IN ('scan','repair') AND state IN ('queued','running') ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED");
  if(!next){await db.query("COMMIT");return;}
  job=next as MediaJob;
  const requiredFeature=job.kind==="scan"?"photos.integrity_scan":"photos.repair";
  if(!await mediaFeatureEnabled(db,requiredFeature)){await db.query("COMMIT");return;}
  await db.query("UPDATE media_admin_jobs SET state='running' WHERE id=$1",[job.id]);
  const {rows}=await db.query(`SELECT f.id,f.owner_id,f.name,v.id AS version_id,v.object_id,o.object_key,o.bytes,o.provider
   FROM files f LEFT JOIN LATERAL(SELECT id,object_id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1)v ON true
   LEFT JOIN storage_objects o ON o.owner_id=f.owner_id AND o.id=v.object_id
   WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[])
   AND ($2::uuid IS NULL OR f.id>$2) AND ($3::uuid[] IS NULL OR f.id=ANY($3))
   ORDER BY f.id LIMIT 50 FOR UPDATE OF f SKIP LOCKED`,[extensions,job.cursor_id,job.target_ids]);
  let issues=0;
  for(const file of rows){
   let diagnosticVersion=file.version_id;
   let status="ok",detail="Current object exists and matches its recorded size.";
   let healthy=Boolean(file.object_id&&file.object_key&&Number(file.bytes)>0&&file.provider==="r2");
   if(healthy&&storage.size){
    try{const actual=await storage.size(file.object_key);healthy=actual!==undefined&&actual===Number(file.bytes);if(!healthy)detail="Object is missing or its byte count differs from the database.";}
    catch{healthy=false;detail="Object-store verification failed.";}
   }else if(!healthy)detail="Current storage reference is missing, empty or unsupported.";
   if(!healthy&&job.kind==="repair"){
    const {rows:versions}=await db.query("SELECT v.id,o.object_key,o.bytes,o.provider FROM file_versions v JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id WHERE v.owner_id=$1 AND v.file_id=$2 AND v.id IS DISTINCT FROM $3 ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 10",[file.owner_id,file.id,file.version_id]);
    let restored=false;
    for(const version of versions){
     if(version.provider!=="r2"||!version.object_key||Number(version.bytes)<=0||!storage.size)continue;
     try{
      const actual=await storage.size(version.object_key);
      if(actual!==undefined&&actual===Number(version.bytes)){
       const result=await restoreVersion(db,file.owner_id,{id:file.id,versionId:version.id,requestId:randomUUID()});
       diagnosticVersion=result.versionId;restored=true;status="ok";detail="Restored the latest verified healthy previous version.";break;
      }
     }catch{}
    }
    if(!restored){status="broken";detail="No verified previous version was available; the file was left unchanged.";}
   }else if(!healthy){status="broken";}
   if(healthy&&job.kind==="scan"){
    const thumb=await db.query("SELECT 1 FROM photo_thumbnails WHERE owner_id=$1 AND file_id=$2 AND version_id=$3",[file.owner_id,file.id,file.version_id]);
    if(!thumb.rowCount){status="thumbnail_missing";detail="Thumbnail is missing or stale.";}
   }
   if(status!=="ok")issues++;
   await db.query("INSERT INTO media_admin_diagnostics(owner_id,file_id,version_id,status,detail) VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner_id,file_id) DO UPDATE SET version_id=EXCLUDED.version_id,status=EXCLUDED.status,detail=EXCLUDED.detail,checked_at=now()",[file.owner_id,file.id,diagnosticVersion,status,detail]);
  }
  const done=rows.length<50;
  await db.query("UPDATE media_admin_jobs SET state=$2,cursor_id=COALESCE($3,cursor_id),processed=processed+$4,issues=issues+$5,updated_at=now() WHERE id=$1",[job.id,done?"completed":"queued",rows.at(-1)?.id??null,rows.length,issues]);
  await db.query("COMMIT");
 }catch(error){
  await db.query("ROLLBACK");
  if(job)await pool.query("UPDATE media_admin_jobs SET state='failed',error=$2,updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[job.id,"Media processing failed; review logs and retry."]);
  throw error;
 }finally{db.release();}
}

export async function recordMediaStats(pool:Pool){
 if(!await mediaFeatureEnabled(pool,"media.statistics"))return;
 await pool.query(`INSERT INTO media_admin_stats(photos,photo_bytes,broken,missing_thumbnails,processed_jobs,job_issues)
  SELECT count(*) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]))::int,
  COALESCE(sum(o.bytes) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[])),0)::bigint,
  count(*) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) AND (o.id IS NULL OR o.bytes<=0))::int,
  count(*) FILTER(WHERE f.deleted_at IS NULL AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$')=ANY($1::text[]) AND t.file_id IS NULL)::int,
  (SELECT count(*) FROM media_admin_jobs WHERE state='completed')::int,
  (SELECT COALESCE(sum(issues),0) FROM media_admin_jobs)::int
  FROM files f LEFT JOIN LATERAL(SELECT object_id,id FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1)v ON true
  LEFT JOIN storage_objects o ON o.owner_id=f.owner_id AND o.id=v.object_id
  LEFT JOIN photo_thumbnails t ON t.owner_id=f.owner_id AND t.file_id=f.id AND t.version_id=v.id
  ON CONFLICT(captured_at) DO NOTHING`,[extensions]);
}

export function startMediaJobs(pool:Pool,storage:FileStorage){
 let busy=false;
 const timer=setInterval(()=>{
  if(busy)return;busy=true;
  void pool.query("SELECT enabled FROM feature_flags WHERE key='maintenance:media.background_jobs'")
   .then(async result=>{if(!result.rows[0]?.enabled)await runMediaJob(pool,storage);})
   .catch(()=>console.error("Media processing job failed; retrying."))
   .finally(()=>{busy=false;});
 },10000);
 timer.unref();
}

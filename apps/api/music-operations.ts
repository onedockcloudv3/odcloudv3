import type {PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {manageFile,searchFileMedia} from "./drive-files.ts";
import {enforceConfiguredAccess} from "./shared-access.ts";
export async function musicBatch(db:PoolClient,owner:string,kind:"tags"|"rename",raw:unknown){
 if(!Array.isArray(raw)||raw.length<1||raw.length>100)throw new DriveError(400,"Choose 1–100 tracks.");
 const items=raw as Record<string,unknown>[];
 const ids=items.map(x=>x?.id);
 if(ids.some(id=>typeof id!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))||new Set(ids).size!==ids.length)throw new DriveError(400,"Invalid or duplicate tracks.");
 const media=await searchFileMedia(db,owner,ids as string[]);
 if(ids.some(id=>!media.get(id as string)?.playable))throw new DriveError(404,"Track unavailable.");
 await enforceConfiguredAccess(db,owner,kind==="tags"?"music.bulkMetadata":"music.filenameFormatting",items.length);
 for(const item of items){
  if(kind==="rename"){
   if(typeof item.name!=="string")throw new DriveError(400,"Invalid filename.");
   const conflict=await db.query("SELECT 1 FROM files a JOIN files b ON b.owner_id=a.owner_id AND b.folder_id IS NOT DISTINCT FROM a.folder_id AND b.id<>a.id AND b.deleted_at IS NULL WHERE a.owner_id=$1 AND a.id=$2 AND lower(b.name)=lower($3)",[owner,item.id,item.name]);
   if(conflict.rowCount)throw new DriveError(409,"Filename already exists.");
   await manageFile(db,owner,"rename-file",item);
  }else{
   if(typeof item.version!=="string"||!item.tags||typeof item.tags!=="object"||Array.isArray(item.tags))throw new DriveError(400,"Invalid metadata.");
   const latest=await db.query("SELECT id FROM file_versions WHERE owner_id=$1 AND file_id=$2 ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1",[owner,item.id]);
   if(latest.rows[0]?.id!==item.version)throw new DriveError(409,"This track has changed since it was loaded. Refresh the library and try again.");
   const tags:Record<string,string>={};for(const key of ["title","artist","album","genre","year","track","disc"]){const v=(item.tags as Record<string,unknown>)[key];if(typeof v==="string")tags[key]=v.slice(0,250);}
   if(tags.track!==undefined||tags.disc!==undefined)await enforceConfiguredAccess(db,owner,"music.numbering");
   const result=await db.query("INSERT INTO music_track_metadata(owner_id,file_id,version_id,tags) SELECT $1,$2,$3,$4::jsonb WHERE EXISTS(SELECT 1 FROM file_versions WHERE owner_id=$1 AND file_id=$2 AND id=$3) ON CONFLICT(owner_id,file_id,version_id) DO UPDATE SET tags=music_track_metadata.tags||excluded.tags",[owner,item.id,item.version,JSON.stringify(tags)]);
   if(!result.rowCount)throw new DriveError(404,"Version unavailable.");
  }
 }
 return {ok:true,count:items.length};
}

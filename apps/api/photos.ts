import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";
import {searchFileMedia} from "./drive-files.ts";
import {verifyAlbumAccess} from "./photo-privacy.ts";
export async function albums(db:Pool,owner:string){
 const {rows}=await db.query("SELECT a.id,a.name,a.description,a.parent_id,a.pinned,a.display_order,a.smart_rule,(a.password_hash IS NOT NULL) AS password_protected,CASE WHEN EXISTS (SELECT 1 FROM photo_album_items i JOIN files f ON f.owner_id=i.owner_id AND f.id=i.file_id WHERE i.owner_id=a.owner_id AND i.album_id=a.id AND i.file_id=a.cover_file_id AND f.deleted_at IS NULL) THEN a.cover_file_id END AS cover_file_id FROM photo_albums a WHERE a.owner_id=$1 ORDER BY lower(a.name),a.id",[owner]);return {albums:rows};
}
export async function changeAlbum(db:PoolClient,owner:string,action:string,body:Record<string,unknown>){
 const name=typeof body.name==="string"?body.name.trim().normalize("NFC"):"";
 if(action==="create-album"||action==="rename-album"){
 if(!name||name.length>100||/[\x00-\x1f\x7f]/.test(name))throw new DriveError(400,"Choose an album name of 1 to 100 characters.");
 const id=action==="rename-album"?folderId(body.id,"album"):null;
 if((await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND lower(name)=lower($2) AND id IS DISTINCT FROM $3::uuid",[owner,name,id])).rowCount)throw new DriveError(409,"Album name already exists.");
 if(!id){const {rows:[album]}=await db.query("INSERT INTO photo_albums(owner_id,name) VALUES($1,$2) RETURNING id,name",[owner,name]);return {album};}
 if(!(await db.query("UPDATE photo_albums SET name=$3 WHERE owner_id=$1 AND id=$2",[owner,id,name])).rowCount)throw new DriveError(404,"Album not found.");return {ok:true};
 }
 const id=folderId(body.id,"album");
 if(!(await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND id=$2",[owner,id])).rowCount)throw new DriveError(404,"Album not found.");
 if(action==="smart-album"){
 const raw=body.rule;
 if(raw!==null&&(await db.query("SELECT 1 FROM photo_album_members WHERE owner_id=$1 AND album_id=$2 AND state IN ('pending','accepted')",[owner,id])).rowCount)throw new DriveError(409,"Revoke shared album memberships before enabling smart rules.");
 if(raw===null){await db.query("UPDATE photo_albums SET smart_rule=NULL WHERE owner_id=$1 AND id=$2",[owner,id]);return {ok:true};}
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new DriveError(400,"Invalid smart album rule.");
 const rule=raw as Record<string,unknown>;
 const filename=typeof rule.filename==="string"?rule.filename.trim().slice(0,200):"";
 const kind=typeof rule.kind==="string"?rule.kind:"all";
 if(!["all","image","video"].includes(String(kind)))throw new DriveError(400,"Invalid media type.");
 const date=(v:unknown)=>{if(v===""||v==null)return null;if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw new DriveError(400,"Invalid date.");return v;};
 const from=date(rule.from),to=date(rule.to);if(from&&to&&from>to)throw new DriveError(400,"Invalid date range.");
 if(!filename&&kind==="all"&&!from&&!to)throw new DriveError(400,"Choose at least one rule.");
 await db.query("UPDATE photo_albums SET smart_rule=$3::jsonb WHERE owner_id=$1 AND id=$2",[owner,id,JSON.stringify({filename,kind,from,to})]);return {ok:true};
 }
 if(action==="organise-album"){
 const parent=body.parent?folderId(body.parent,"album"):null;
 const description=typeof body.description==="string"?body.description.trim().slice(0,500):"";
 const order=body.order;
 if(typeof order!=="number"||!Number.isInteger(order)||order<0||order>9999||typeof body.pinned!=="boolean")throw new DriveError(400,"Invalid album settings.");
 if(parent){
 if(!(await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND id=$2",[owner,parent])).rowCount)throw new DriveError(404,"Parent album not found.");
 const cycle=await db.query("WITH RECURSIVE ancestors AS (SELECT id,parent_id FROM photo_albums WHERE owner_id=$1 AND id=$2 UNION SELECT a.id,a.parent_id FROM photo_albums a JOIN ancestors p ON a.id=p.parent_id WHERE a.owner_id=$1) SELECT 1 FROM ancestors WHERE id=$3",[owner,parent,id]);
 if(cycle.rowCount)throw new DriveError(400,"Album hierarchy cannot contain a cycle.");
 }
 await db.query("UPDATE photo_albums SET parent_id=$3,description=$4,display_order=$5,pinned=$6 WHERE owner_id=$1 AND id=$2",[owner,id,parent,description,order,body.pinned]);return {ok:true};
 }
 if(action==="set-album-cover"){const file=body.fileId===null?null:folderId(body.fileId,"file");if(file){const media=await searchFileMedia(db,owner,[file]);if(!media.get(file)?.image_preview||!(await db.query("SELECT 1 FROM photo_album_items WHERE owner_id=$1 AND album_id=$2 AND file_id=$3",[owner,id,file])).rowCount)throw new DriveError(400,"Choose a photo in this album.");}await db.query("UPDATE photo_albums SET cover_file_id=$3 WHERE owner_id=$1 AND id=$2",[owner,id,file]);return {ok:true};}
 if(action==="delete-album"){await db.query("UPDATE photo_albums SET parent_id=NULL WHERE owner_id=$1 AND parent_id=$2",[owner,id]);await db.query("DELETE FROM photo_albums WHERE owner_id=$1 AND id=$2",[owner,id]);return {ok:true};}
 if((await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND id=$2 AND smart_rule IS NOT NULL",[owner,id])).rowCount)throw new DriveError(409,"Smart album membership is automatic.");
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)throw new DriveError(400,"Select 1 to 100 files.");
 const ids=[...new Set(body.ids.map(x=>folderId(x,"file")))];
 if(action==="remove-album-items"){await db.query("DELETE FROM photo_album_items WHERE owner_id=$1 AND album_id=$2 AND file_id=ANY($3::uuid[])",[owner,id,ids]);return {ok:true};}
 const media=await searchFileMedia(db,owner,ids);
 if(ids.some(x=>{const m=media.get(x);return !m||!(m.image_preview||m.video_playable);}))throw new DriveError(404,"Media unavailable.");
 await db.query("INSERT INTO photo_album_items(owner_id,album_id,file_id) SELECT $1,$2,unnest($3::uuid[]) ON CONFLICT DO NOTHING",[owner,id,ids]);return {ok:true};
}
export async function photoPreferences(db:Pool,owner:string){
 const {rows:[pref]}=await db.query("SELECT restricted,include_root FROM photo_preferences WHERE owner_id=$1",[owner]);
 const {rows}=await db.query<{folder_id:string}>("SELECT folder_id FROM photo_included_folders WHERE owner_id=$1 ORDER BY folder_id",[owner]);
 return {restricted:pref?.restricted??false,includeRoot:pref?.include_root??false,folders:rows.map(r=>r.folder_id)};
}
export async function savePhotoPreferences(db:PoolClient,owner:string,body:Record<string,unknown>){
 if(typeof body.restricted!=="boolean"||typeof body.includeRoot!=="boolean"||!Array.isArray(body.folders)||body.folders.length>100)throw new DriveError(400,"Choose valid library folders.");
 const ids=[...new Set(body.folders.map(id=>folderId(id,"folder")))];
 const result=await db.query("SELECT id FROM folders WHERE owner_id=$1 AND id=ANY($2::uuid[])",[owner,ids]);
 if(result.rowCount!==ids.length)throw new DriveError(404,"Folder not found.");
 await db.query("INSERT INTO photo_preferences(owner_id,restricted,include_root) VALUES($1,$2,$3) ON CONFLICT(owner_id) DO UPDATE SET restricted=excluded.restricted,include_root=excluded.include_root",[owner,body.restricted,body.includeRoot]);
 await db.query("DELETE FROM photo_included_folders WHERE owner_id=$1",[owner]);
 await db.query("INSERT INTO photo_included_folders(owner_id,folder_id) SELECT $1,unnest($2::uuid[])",[owner,ids]);return {ok:true};
}

export async function savePhotoMetadata(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"file"),version=folderId(body.version,"version");
 const media=await searchFileMedia(db,owner,[id]);if(!media.get(id)?.image_preview)throw new DriveError(404,"Photo not found.");
 const {rows:[latest]}=await db.query("SELECT id FROM file_versions WHERE owner_id=$1 AND file_id=$2 ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1",[owner,id]);
 if(latest?.id!==version)throw new DriveError(409,"Photo version changed.");
 const capture=body.capturedAt;
 if(capture!==null&&(typeof capture!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(capture)||!Number.isFinite(Date.parse(capture+"Z"))||new Date(capture+"Z").toISOString().slice(0,19)!==capture))throw new DriveError(400,"Invalid capture date.");
 const clean=(v:unknown)=>typeof v==="string"?v.replace(/[\x00-\x1f\x7f]/g,"").trim().slice(0,120):null;
 const lat=body.latitude??null,lon=body.longitude??null;
 if((lat===null)!==(lon===null)||lat!==null&&(typeof lat!=="number"||!Number.isFinite(lat)||Math.abs(lat)>90)||lon!==null&&(typeof lon!=="number"||!Number.isFinite(lon)||Math.abs(lon)>180))throw new DriveError(400,"Invalid GPS coordinates.");
 await db.query("INSERT INTO photo_metadata(owner_id,file_id,version_id,captured_at,camera_make,camera_model,latitude,longitude) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(owner_id,file_id,version_id) DO UPDATE SET captured_at=excluded.captured_at,camera_make=excluded.camera_make,camera_model=excluded.camera_model,latitude=CASE WHEN $9 THEN excluded.latitude ELSE photo_metadata.latitude END,longitude=CASE WHEN $9 THEN excluded.longitude ELSE photo_metadata.longitude END",[owner,id,version,capture,clean(body.make),clean(body.model),lat,lon,"latitude" in body||"longitude" in body]);return {ok:true};
}

export async function photoThumbnail(db:Pool,owner:string,idValue:unknown,versionValue:unknown){
 const id=folderId(idValue,"file"),version=folderId(versionValue,"version");
 const {rows:[row]}=await db.query<{thumbnail:Buffer}>(`SELECT t.thumbnail FROM photo_thumbnails t JOIN files f ON f.owner_id=t.owner_id AND f.id=t.file_id WHERE t.owner_id=$1 AND t.file_id=$2 AND t.version_id=$3 AND f.deleted_at IS NULL AND t.version_id=(SELECT v.id FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1)`,[owner,id,version]);
 return {thumbnail:row?.thumbnail.toString("base64")??null};
}
export async function savePhotoThumbnail(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"file"),version=folderId(body.version,"version");
 if(typeof body.thumbnail!=="string"||body.thumbnail.length>87384||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.thumbnail))throw new DriveError(400,"Invalid thumbnail.");
 const bytes=Buffer.from(body.thumbnail,"base64");
 if(bytes.length<20||bytes.length>65536||bytes.toString("ascii",0,4)!=="RIFF"||bytes.toString("ascii",8,12)!=="WEBP")throw new DriveError(400,"Invalid WebP thumbnail.");
 const media=await searchFileMedia(db,owner,[id]);if(!media.get(id)?.image_preview)throw new DriveError(404,"Photo not found.");
 const {rows:[latest]}=await db.query("SELECT id FROM file_versions WHERE owner_id=$1 AND file_id=$2 ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1",[owner,id]);if(latest?.id!==version)throw new DriveError(409,"Photo version changed.");
 await db.query("INSERT INTO photo_thumbnails(owner_id,file_id,version_id,thumbnail) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,file_id) DO UPDATE SET version_id=excluded.version_id,thumbnail=excluded.thumbnail",[owner,id,version,bytes]);return {ok:true};
}

export async function albumCollaboration(db:Pool,actor:string){
 const {rows}=await db.query("SELECT m.album_id,m.owner_id,m.member_id,m.role,m.state,a.name FROM photo_album_members m JOIN photo_albums a ON a.owner_id=m.owner_id AND a.id=m.album_id WHERE m.member_id=$1 OR m.owner_id=$1 ORDER BY m.created_at DESC",[actor]);return {memberships:rows};
}
export async function changeAlbumCollaboration(db:PoolClient,actor:string,body:Record<string,unknown>){
 const album=folderId(body.album,"album"),operation=body.operation;
 let owner=actor,member=actor;
 if(operation==="invite"||operation==="revoke"){
  if(!(await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND id=$2 AND smart_rule IS NULL FOR UPDATE",[actor,album])).rowCount)throw new DriveError(404,"Album unavailable.");
  if(operation==="invite"){
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   const role=body.role;if(!["viewer","contributor"].includes(String(role)))throw new DriveError(400,"Invalid role.");
   const {rows:[user]}=await db.query("SELECT id FROM users WHERE lower(email)=$1",[email]);if(!user||user.id===actor)throw new DriveError(400,"Choose another registered account.");
   member=user.id;
   await db.query("INSERT INTO photo_album_members(owner_id,album_id,member_id,role) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,album_id,member_id) DO UPDATE SET role=excluded.role,state='pending',created_at=now()",[owner,album,member,role]);
  }else{member=folderId(body.member,"member");if(!(await db.query("DELETE FROM photo_album_members WHERE owner_id=$1 AND album_id=$2 AND member_id=$3",[owner,album,member])).rowCount)throw new DriveError(404,"Invitation unavailable.");}
 }else if(operation==="accept"||operation==="reject"){
  owner=folderId(body.owner,"owner");
  if(!(await db.query("UPDATE photo_album_members SET state=$4 WHERE owner_id=$1 AND album_id=$2 AND member_id=$3 AND state='pending'",[owner,album,actor,operation==="accept"?"accepted":"rejected"])).rowCount)throw new DriveError(404,"Invitation unavailable.");
 }else throw new DriveError(400,"Invalid operation.");
 await db.query("INSERT INTO photo_album_activity(owner_id,album_id,actor_id,action) VALUES($1,$2,$3,$4)",[owner,album,actor,operation]);return {ok:true};
}

export async function sharedAlbumAccess(db:Pool|PoolClient,actor:string,owner:string,album:string,accessToken=""){
 const {rows:[a]}=await db.query("SELECT a.name,a.smart_rule,a.password_hash,CASE WHEN a.owner_id=$1 THEN 'owner' ELSE m.role END AS role FROM photo_albums a LEFT JOIN photo_album_members m ON m.owner_id=a.owner_id AND m.album_id=a.id AND m.member_id=$1 AND m.state='accepted' WHERE a.owner_id=$2 AND a.id=$3 AND (a.owner_id=$1 OR m.member_id IS NOT NULL)",[actor,owner,album]);
 if(!a||a.smart_rule)throw new DriveError(404,"Shared manual album unavailable.");
 if(a.password_hash)await verifyAlbumAccess(db,actor,owner,album,accessToken);
 return a;
}
export async function sharedAlbumFiles(db:Pool,actor:string,owner:string,album:string,page:number,accessToken=""){
 const a=await sharedAlbumAccess(db,actor,owner,album,accessToken);
 const {rows}=await db.query("SELECT f.id,f.name,f.owner_id FROM photo_album_items i JOIN files f ON f.owner_id=i.owner_id AND f.id=i.file_id WHERE i.owner_id=$1 AND i.album_id=$2 AND f.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM photo_hidden_files h WHERE h.owner_id=f.owner_id AND h.file_id=f.id) ORDER BY f.name,f.id LIMIT 101 OFFSET $3",[owner,album,(page-1)*100]);
 return {name:a.name,role:a.role,files:rows.slice(0,100),hasMore:rows.length>100};
}
export async function sharedAlbumActivity(db:Pool,actor:string,owner:string,album:string,accessToken=""){
 await sharedAlbumAccess(db,actor,owner,album,accessToken);
 const {rows}=await db.query("SELECT action,created_at,actor_id FROM photo_album_activity WHERE owner_id=$1 AND album_id=$2 ORDER BY created_at DESC LIMIT 100",[owner,album]);return {activity:rows};
}
export async function sharedAlbumMediaOwner(db:Pool,actor:string,owner:string,album:string,id:string,accessToken=""){
 await sharedAlbumAccess(db,actor,owner,album,accessToken);
 const result=await db.query("SELECT 1 FROM photo_album_items i JOIN files f ON f.owner_id=i.owner_id AND f.id=i.file_id JOIN photo_albums a ON a.owner_id=i.owner_id AND a.id=i.album_id WHERE i.owner_id=$1 AND i.album_id=$2 AND i.file_id=$3 AND f.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM photo_hidden_files h WHERE h.owner_id=f.owner_id AND h.file_id=f.id) AND a.smart_rule IS NULL AND ($4=$1 OR EXISTS (SELECT 1 FROM photo_album_members m WHERE m.owner_id=$1 AND m.album_id=$2 AND m.member_id=$4 AND m.state='accepted'))",[owner,album,id,actor]);
 if(!result.rowCount)throw new DriveError(404,"Media unavailable.");return owner;
}

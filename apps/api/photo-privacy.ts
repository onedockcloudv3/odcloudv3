import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";
import {hashPassword,checkPassword,token,digest} from "./account-crypto.ts";
import {searchFileMedia} from "./drive-files.ts";

export async function setPhotoHidden(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"file"),hidden=body.hidden;
 if(typeof hidden!=="boolean")throw new DriveError(400,"Choose whether to hide this photo.");
 const media=await searchFileMedia(db,owner,[id]);
 if(!media.get(id)?.image_preview)throw new DriveError(404,"Photo not found.");
 if(hidden)await db.query("INSERT INTO photo_hidden_files(owner_id,file_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[owner,id]);
 else await db.query("DELETE FROM photo_hidden_files WHERE owner_id=$1 AND file_id=$2",[owner,id]);
 await db.query("INSERT INTO privacy_activity(owner_id,actor_id,event,subject_id) VALUES($1,$1,$2,$3)",[owner,hidden?"photo.hidden":"photo.unhidden",id]);
 return {ok:true,hidden};
}
export async function hiddenPhotoIds(db:Pool,owner:string){
 const {rows}=await db.query("SELECT file_id FROM photo_hidden_files WHERE owner_id=$1 ORDER BY created_at DESC",[owner]);
 return {ids:rows.map(r=>r.file_id)};
}
export async function setAlbumPassword(db:PoolClient,owner:string,body:Record<string,unknown>){
 const id=folderId(body.id,"album");
 const password=typeof body.password==="string"?body.password:"";
 if(password&&([...password].length<8||Buffer.byteLength(password)>128))throw new DriveError(400,"Use an album password of 8–128 characters.");
 const exists=await db.query("SELECT 1 FROM photo_albums WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);
 if(!exists.rowCount)throw new DriveError(404,"Album not found.");
 const hash=password?await hashPassword(password):null;
 await db.query("UPDATE photo_albums SET password_hash=$3 WHERE owner_id=$1 AND id=$2",[owner,id,hash]);
 await db.query("INSERT INTO privacy_activity(owner_id,actor_id,event,subject_id) VALUES($1,$1,$2,$3)",[owner,password?"album.password_set":"album.password_removed",id]);
 return {ok:true,protected:Boolean(hash)};
}
export async function createAlbumAccess(db:PoolClient,actor:string,owner:string,albumValue:unknown,password:string){
 const album=folderId(albumValue,"album");
 const {rows:[a]}=await db.query("SELECT password_hash,smart_rule FROM photo_albums WHERE owner_id=$1 AND id=$2",[owner,album]);
 if(!a||a.smart_rule)throw new DriveError(404,"Album not found.");
 if(actor!==owner&&!(await db.query("SELECT 1 FROM photo_album_members WHERE owner_id=$1 AND album_id=$2 AND member_id=$3 AND state='accepted'",[owner,album,actor])).rowCount)throw new DriveError(404,"Album unavailable.");
 if(a.password_hash&&!(await checkPassword(password,a.password_hash))){await db.query("INSERT INTO privacy_activity(owner_id,actor_id,event,subject_id) VALUES($1,$2,'privacy.access_denied',$3)",[owner,actor,album]);throw new DriveError(403,"Album password required or incorrect.");}
 if(!a.password_hash)return {ok:true,protected:false,accessToken:""};
 const accessToken=token();
 await db.query("DELETE FROM photo_album_access WHERE expires_at<=now()");
 await db.query("INSERT INTO photo_album_access(owner_id,album_id,member_id,token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '15 minutes')",[owner,album,actor,digest(accessToken)]);
 return {ok:true,protected:true,accessToken,expiresIn:900};
}
export async function verifyAlbumAccess(db:Pool|PoolClient,actor:string,owner:string,albumValue:unknown,accessToken:string){
 const album=folderId(albumValue,"album");
 const {rows:[a]}=await db.query("SELECT password_hash FROM photo_albums WHERE owner_id=$1 AND id=$2",[owner,album]);
 if(!a)throw new DriveError(404,"Album not found.");
 if(!a.password_hash)return {ok:true};
 const valid=accessToken&& (await db.query("SELECT 1 FROM photo_album_access WHERE owner_id=$1 AND album_id=$2 AND member_id=$3 AND token_hash=$4 AND expires_at>now()",[owner,album,actor,digest(accessToken)])).rowCount;
 if(!valid)throw new DriveError(403,"Album password required or access expired.");
 return {ok:true};
}
export async function privacyActivity(db:Pool,owner:string,pageValue:unknown=1){
 const page=Math.max(1,Math.min(1000,Number(pageValue)||1));
 const {rows}=await db.query("SELECT event,subject_id,details,created_at FROM privacy_activity WHERE owner_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100 OFFSET $2",[owner,(page-1)*100]);
 return {activity:rows,page,hasMore:rows.length===100};
}

export async function recordPhotoRedaction(db:PoolClient,owner:string,idValue:unknown){
 const id=folderId(idValue,"file");
 await db.query("INSERT INTO privacy_activity(owner_id,actor_id,event,subject_id) VALUES($1,$1,'photo.redaction_saved',$2)",[owner,id]);
 return {ok:true};
}

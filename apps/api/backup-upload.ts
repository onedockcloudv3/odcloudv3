import {createHash,randomUUID} from "node:crypto";
import type {IncomingMessage} from "node:http";
import type {Pool,PoolClient} from "pg";
import type {Part} from "../../packages/storage/index.ts";
import {backupPath,requireBackupSet} from "./device-backup.ts";
import {checkUploadQuota,reserveQuota,storeVersionObject,type FileStorage} from "./drive-files.ts";
import {DriveError,folderId} from "./drive.ts";

export const backupPartBytes = 16 * 1024 * 1024;
export const maxBackupBytes = 20 * 1024 ** 3;
const sha256 = /^[a-f0-9]{64}$/;
type Device = {id:string;owner_id:string;name:string};
type Session = {
  owner_id:string; id:string; set_id:string; relative_path:string; bytes:string; content_sha256:string;
  hashes:string[]; base_id:string|null; object_key:string; multipart_id:string; parts:Part[];
};

export async function readBackupPart(req: IncomingMessage) {
  const length = Number(req.headers["content-length"]);
  if (req.headers["content-type"] !== "application/octet-stream" || !Number.isSafeInteger(length) || length < 1 || length > backupPartBytes) {
    throw new DriveError(400,"Invalid backup part length.");
  }
  const bytes = Buffer.allocUnsafe(length);
  let offset = 0;
  const stalled = () => req.destroy();
  req.setTimeout(120_000);
  req.once("timeout",stalled);
  try {
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      if (offset + chunk.length > length) throw new DriveError(400,"Backup part is too large.");
      bytes.set(chunk,offset);
      offset += chunk.length;
    }
    if (offset !== length) throw new DriveError(400,"Incomplete backup part.");
    return {bytes,hash:createHash("sha256").update(bytes).digest("hex")};
  } finally {
    req.off("timeout",stalled);
    req.setTimeout(0);
  }
}

async function sourceParts(db: PoolClient, session: Session) {
  if (!session.base_id) return undefined;
  const {rows:[source]} = await db.query<{object_key:string;bytes:string;hashes:string[]}>(`
    SELECT o.object_key,o.bytes,p.hashes FROM drive_backups b
    JOIN storage_objects o ON o.owner_id=b.owner_id AND o.id=b.object_id AND o.provider='r2'
    JOIN drive_backup_object_parts p ON p.owner_id=o.owner_id AND p.object_id=o.id
    WHERE b.owner_id=$1 AND b.id=$2 AND b.device_set_id=$3 AND b.relative_path=$4`,
    [session.owner_id,session.base_id,session.set_id,session.relative_path]);
  return source;
}

const partSize = (size:number,index:number) => Math.min(backupPartBytes,size-index*backupPartBytes);

function canCopy(session:Session, source:Awaited<ReturnType<typeof sourceParts>>, index:number) {
  return !!source && session.hashes[index] === source.hashes[index] &&
    partSize(Number(source.bytes),index) === partSize(Number(session.bytes),index);
}

async function discardUpload(db:PoolClient,storage:Pick<FileStorage,"abort"|"remove">,session:Session) {
  try {
    await storage.abort(session.object_key,session.multipart_id);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "NoSuchUpload") throw error;
  }
  await storage.remove(session.object_key);
  await db.query("DELETE FROM drive_backup_uploads WHERE owner_id=$1 AND id=$2",[session.owner_id,session.id]);
}

export async function uploadBackupFile(db:PoolClient,storage:FileStorage,device:Device,operation:string,
  body:Record<string,unknown>, input?:Awaited<ReturnType<typeof readBackupPart>>) {
  const owner = device.owner_id;
  const id = folderId(body.id,"backup upload");
  const set = await requireBackupSet(db,device,body.set);
  const {rows:[session]} = await db.query<Session>("SELECT * FROM drive_backup_uploads WHERE owner_id=$1 AND id=$2",[owner,id]);
  if (session && session.set_id !== set) throw new DriveError(404,"Backup upload not found.");
  if (operation === "start") {
    const path = backupPath(body.path);
    const size = body.size;
    const hash = body.hash;
    const hashes = body.parts;
    const base = body.base == null ? null : folderId(body.base,"backup version");
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > maxBackupBytes ||
        typeof hash !== "string" || !sha256.test(hash) || !Array.isArray(hashes) ||
        hashes.length !== Math.ceil(size/backupPartBytes) || hashes.some(part => typeof part !== "string" || !sha256.test(part))) {
      throw new DriveError(400,"Invalid large backup metadata. Files may be up to 20 GiB.");
    }
    const name = path.split("/").at(-1)!.trim().normalize("NFC");
    if (!name || [...name].length > 200 || name === "." || name === "..") throw new DriveError(400,"Invalid backup file name.");
    const {rows:[latest]} = await db.query<{id:string;content_sha256:string;bytes:string}>(`
      SELECT b.id,b.content_sha256,o.bytes FROM drive_backups b JOIN storage_objects o
        ON o.owner_id=b.owner_id AND o.id=b.object_id
      WHERE b.owner_id=$1 AND b.device_set_id=$2 AND b.relative_path=$3
      ORDER BY b.created_at DESC,b.id DESC LIMIT 1`,[owner,set,path]);
    if (latest?.content_sha256 === hash && Number(latest.bytes) === size) return {file:{id:latest.id}};
    if (session && (session.relative_path !== path || Number(session.bytes) !== size ||
        session.content_sha256 !== hash || session.base_id !== base || session.hashes.join() !== hashes.join())) {
      throw new DriveError(409,"Backup upload metadata changed.");
    }
    await checkUploadQuota(db,owner,size);
    if (session) {
      await db.query("UPDATE drive_backup_uploads SET updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id]);
      const source = storage.copyPart ? await sourceParts(db,session) : undefined;
      const copyable = hashes.flatMap((_,index) => canCopy(session,source,index) ? [index+1] : []);
      return {nextPart:session.parts.length+1,copyable};
    }
    const {rows:[previous]} = await db.query<Session>(`
      SELECT * FROM drive_backup_uploads WHERE owner_id=$1 AND set_id=$2 AND path_key=sha256(convert_to($3,'UTF8'))`,[owner,set,path]);
    if (previous) await discardUpload(db,storage,previous);
    const {rows:[active]} = await db.query<{count:number}>("SELECT count(*)::int AS count FROM drive_backup_uploads WHERE owner_id=$1",[owner]);
    if (active.count >= 20) throw new DriveError(409,"Too many unfinished backup uploads.");
    const key = "drive/"+owner+"/"+randomUUID();
    const multipart = await storage.begin(key);
    try {
      const {rows:[created]} = await db.query<Session>(`
        INSERT INTO drive_backup_uploads(owner_id,id,set_id,relative_path,path_key,bytes,content_sha256,hashes,base_id,object_key,multipart_id)
        VALUES($1,$2,$3,$4,sha256(convert_to($4,'UTF8')),$5,$6,$7,$8,$9,$10) RETURNING *`,
        [owner,id,set,path,size,hash,hashes,base,key,multipart]);
      const source = storage.copyPart ? await sourceParts(db,created) : undefined;
      return {nextPart:1,copyable:hashes.flatMap((_,index) => canCopy(created,source,index) ? [index+1] : [])};
    } catch (error) {
      await storage.abort(key,multipart).catch(() => {});
      throw error;
    }
  }

  if (!session) {
    if (operation === "finish") {
      const {rows:[file]} = await db.query("SELECT id FROM drive_backups WHERE owner_id=$1 AND device_set_id=$2 AND source_version_id=$3",[owner,set,id]);
      if (file) return {file};
    }
    throw new DriveError(404,"Backup upload not found. Start it again.");
  }
  const size = Number(session.bytes);
  if (operation === "part" || operation === "copy") {
    const number = Number(body.part);
    if (!Number.isSafeInteger(number) || number < 1 || number > session.hashes.length || number > session.parts.length+1) {
      throw new DriveError(409,"Backup upload checkpoint changed.");
    }
    if (number <= session.parts.length) return {nextPart:session.parts.length+1};
    const index = number-1;
    const length = partSize(size,index);
    let part: Part;
    if (operation === "copy") {
      const source = await sourceParts(db,session);
      if (!source || !storage.copyPart || !canCopy(session,source,index)) return {needsUpload:true};
      try {
        const start = index*backupPartBytes;
        part = await storage.copyPart(session.object_key,session.multipart_id,number,source.object_key,start,start+length-1);
      } catch {
        return {needsUpload:true};
      }
    } else {
      if (!input || input.bytes.length !== length || input.hash !== session.hashes[index]) {
        throw new DriveError(409,"The file changed or a backup part was incomplete.");
      }
      part = await storage.uploadPart(session.object_key,session.multipart_id,number,input.bytes);
    }
    await db.query("UPDATE drive_backup_uploads SET parts=parts || $3::jsonb,updated_at=now() WHERE owner_id=$1 AND id=$2",
      [owner,id,JSON.stringify([part])]);
    return {nextPart:number+1};
  }
  if (operation !== "finish" || session.parts.length !== session.hashes.length) {
    throw new DriveError(409,"Backup upload is incomplete.");
  }
  await reserveQuota(db,owner,size);
  try {
    await storage.complete(session.object_key,session.multipart_id,session.parts);
  } catch (error) {
    if (!storage.size || await storage.size(session.object_key).catch(() => undefined) !== size) throw error;
  }
  if (storage.size && await storage.size(session.object_key) !== size) throw new DriveError(409,"Completed backup size mismatch.");
  const object = await storeVersionObject(db,owner,size,session.object_key);
  await db.query("INSERT INTO drive_backup_object_parts(owner_id,object_id,hashes) VALUES($1,$2,$3)",[owner,object.id,session.hashes]);
  const name = session.relative_path.split("/").at(-1)!.trim().normalize("NFC");
  const {rows:[file]} = await db.query(`INSERT INTO drive_backups
    (owner_id,source_version_id,object_id,name,content_sha256,device_set_id,relative_path)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[owner,id,object.id,name,session.content_sha256,set,session.relative_path]);
  await db.query("DELETE FROM drive_backup_uploads WHERE owner_id=$1 AND id=$2",[owner,id]);
  return {file};
}

export async function sweepBackupUploads(pool:Pool,storage:Pick<FileStorage,"abort"|"remove">) {
  const {rows} = await pool.query<{owner_id:string;id:string}>(`
    SELECT owner_id,id FROM drive_backup_uploads WHERE updated_at<now()-interval '2 days'
    ORDER BY updated_at LIMIT 10`);
  for (const row of rows) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[row.owner_id]);
      const {rows:[session]} = await db.query<Session>(`
        SELECT * FROM drive_backup_uploads WHERE owner_id=$1 AND id=$2 AND updated_at<now()-interval '2 days'`,[row.owner_id,row.id]);
      if (session) await discardUpload(db,storage,session);
      await db.query("COMMIT");
    } catch {
      await db.query("ROLLBACK");
      console.error("OneDock expired backup upload cleanup will retry.");
    } finally {
      db.release();
    }
  }
}

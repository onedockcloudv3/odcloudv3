import type {IncomingMessage} from "node:http";
import type {Pool, PoolClient} from "pg";
import type {FileStorage} from "./drive-files.ts";
import {randomUUID} from "node:crypto";
import {DriveError} from "./drive.ts";

const maxCiphertext = 25 * 1024 * 1024 + 16;
const capacity = 100 * 1024 * 1024;
const fileLimit = 500;

function decode(value: unknown, min: number, max = min) {
  if (typeof value !== "string" || value.length > Math.ceil(max * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new DriveError(400, "Invalid encrypted Vault data.");
  }
  const data = Buffer.from(value, "base64url");
  if (data.length < min || data.length > max || data.toString("base64url") !== value) {
    throw new DriveError(400, "Invalid encrypted Vault data.");
  }
  return data;
}

export async function vaultState(pool: Pool, owner: string) {
  const {rows: [row]} = await pool.query<{salt: Buffer; check_iv: Buffer; check_ciphertext: Buffer}>(
    "SELECT salt, check_iv, check_ciphertext FROM vault_accounts WHERE owner_id=$1", [owner],
  );
  return {
    owner,
    configuration: row ? {
      salt: row.salt.toString("base64url"),
      check: {iv: row.check_iv.toString("base64url"), data: row.check_ciphertext.toString("base64url")},
    } : null,
  };
}

export async function createVault(db: PoolClient, owner: string, fields: Record<string, unknown>) {
  const salt = decode(fields.salt, 16);
  const iv = decode(fields.iv, 12);
  const data = decode(fields.data, 27);
  const result = await db.query(
    "INSERT INTO vault_accounts(owner_id,salt,check_iv,check_ciphertext) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [owner, salt, iv, data],
  );
  if (!result.rowCount) throw new DriveError(409, "A Vault already exists for this account. Reload to unlock it.");
  return {ok: true};
}

export async function vaultList(pool: Pool, owner: string) {
  const {rows} = await pool.query<{id: string; metadata_iv: Buffer; metadata_ciphertext: Buffer; bytes: number}>(
    "SELECT id, metadata_iv, metadata_ciphertext, COALESCE(object_bytes,octet_length(ciphertext)) AS bytes FROM vault_files WHERE owner_id=$1 ORDER BY created_at DESC, id",
    [owner],
  );
  return {usage: {bytes: rows.reduce((sum,row)=>sum+row.bytes,0), capacity}, files: rows.map(row => ({
    id: row.id, bytes: row.bytes,
    metadata: {iv: row.metadata_iv.toString("base64url"), data: row.metadata_ciphertext.toString("base64url")},
  }))};
}

export async function vaultDownload(pool: Pool, owner: string, id: string, storage?: FileStorage) {
  const {rows: [file]} = await pool.query<{content_iv: Buffer; ciphertext: Buffer|null; object_key: string|null; object_bytes: number|null}>(
    "SELECT content_iv, ciphertext, object_key, object_bytes FROM vault_files WHERE owner_id=$1 AND id=$2", [owner, id],
  );
  if (!file) throw new DriveError(404, "Vault file not found.");
  if(file.ciphertext)return {content_iv:file.content_iv,ciphertext:file.ciphertext};
  if(!storage||!file.object_key||!file.object_bytes)throw new DriveError(503,"Vault object storage unavailable.");
  const response=await fetch(await storage.downloadUrl(file.object_key),{signal:AbortSignal.timeout(30000)});
  if(!response.ok||!response.body)throw new DriveError(503,"Encrypted Vault object unavailable.");
  const reader=response.body.getReader();const chunks:Buffer[]=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>file.object_bytes)throw new DriveError(502,"Invalid Vault object size.");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  if(length!==file.object_bytes)throw new DriveError(502,"Incomplete Vault object.");
  return {content_iv:file.content_iv,ciphertext:Buffer.concat(chunks,length)};
}

export async function readVaultUpload(req: IncomingMessage) {
  const length = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length < 16 || length > maxCiphertext) {
    throw new DriveError(413, "Choose a Vault file up to 25 MiB.");
  }
  if (req.headers["content-type"] !== "application/octet-stream") {
    throw new DriveError(400, "Expected encrypted Vault file data.");
  }
  const metadataIv = decode(req.headers["x-vault-metadata-iv"], 12);
  const metadata = decode(req.headers["x-vault-metadata"], 17, 2048);
  const contentIv = decode(req.headers["x-vault-content-iv"], 12);
  const bytes = Buffer.alloc(length);
  let offset = 0;
  for await (const chunk of req) {
    const data = Buffer.from(chunk);
    if (offset + data.length > length) throw new DriveError(413, "Vault file exceeded its advertised size.");
    data.copy(bytes, offset);
    offset += data.length;
  }
  if (offset !== length) throw new DriveError(400, "Vault file upload was incomplete.");
  return {metadataIv, metadata, contentIv, bytes};
}

export async function storeVaultFile(db: PoolClient, owner: string, id: string, upload: Awaited<ReturnType<typeof readVaultUpload>>, storage?: FileStorage, premium=false) {
  const vault = await db.query("SELECT 1 FROM vault_accounts WHERE owner_id=$1 FOR UPDATE", [owner]);
  if (!vault.rowCount) throw new DriveError(404, "Create a Vault before adding files.");
  const previous = await db.query("SELECT 1 FROM vault_files WHERE owner_id=$1 AND id=$2", [owner, id]);
  if (previous.rowCount) return {ok: true};
  const {rows: [usage]} = await db.query<{bytes: string; count: string}>(
    "SELECT COALESCE(sum(COALESCE(object_bytes,octet_length(ciphertext))),0) AS bytes, count(*) AS count FROM vault_files WHERE owner_id=$1",
    [owner],
  );
  if (Number(usage.bytes) + upload.bytes.length > capacity || Number(usage.count) >= fileLimit) {
    throw new DriveError(413, "Vault is full. Remove files to free space.");
  }
  if(premium){
    if(!storage)throw new DriveError(503,"Premium Vault object storage unavailable.");
    const objectKey="vault/"+owner+"/"+id+"/"+randomUUID();
    try{
      await storage.upload(objectKey,upload.bytes);
      await db.query("INSERT INTO vault_files(owner_id,id,metadata_iv,metadata_ciphertext,content_iv,ciphertext,object_key,object_bytes) VALUES($1,$2,$3,$4,$5,NULL,$6,$7)",[owner,id,upload.metadataIv,upload.metadata,upload.contentIv,objectKey,upload.bytes.length]);
    }catch(error){await storage.remove(objectKey).catch(()=>console.error("Vault upload cleanup failed"));throw error;}
    return {ok:true};
  }
  await db.query(
    "INSERT INTO vault_files(owner_id,id,metadata_iv,metadata_ciphertext,content_iv,ciphertext) VALUES($1,$2,$3,$4,$5,$6)",
    [owner, id, upload.metadataIv, upload.metadata, upload.contentIv, upload.bytes],
  );
  return {ok: true};
}

export async function removeVaultFile(db: PoolClient, owner: string, id: string) {
  await db.query("SELECT 1 FROM vault_accounts WHERE owner_id=$1 FOR UPDATE",[owner]);
  const {rows}=await db.query<{object_key:string|null}>("DELETE FROM vault_files WHERE owner_id=$1 AND id=$2 RETURNING object_key",[owner,id]);
  if(rows[0]?.object_key)await db.query("INSERT INTO vault_object_cleanup(object_key) VALUES($1) ON CONFLICT DO NOTHING",[rows[0].object_key]);
  return {ok: true};
}

export async function renameVaultItem(db: PoolClient, owner: string, id: string, fields: Record<string, unknown>) {
 await db.query("SELECT 1 FROM vault_accounts WHERE owner_id=$1 FOR UPDATE",[owner]);
 const iv=decode(fields.iv,12), metadata=decode(fields.data,17,2048);
 const result=await db.query("UPDATE vault_files SET metadata_iv=$3, metadata_ciphertext=$4 WHERE owner_id=$1 AND id=$2",[owner,id,iv,metadata]);
 if(!result.rowCount)throw new DriveError(404,"Vault item not found.");
 return {ok:true};
}


const vaultBackupRetention = 5;
type VaultBackupKind = "manual"|"daily"|"pre-restore";
type VaultBackupFile = {
  id:string;metadata_iv:Buffer;metadata_ciphertext:Buffer;content_iv:Buffer;
  ciphertext:Buffer|null;object_key:string|null;object_bytes:number|null;created_at:Date;
};
type VaultBackupSummary = {id:string;kind:VaultBackupKind;created_at:Date;file_count:number;total_bytes:string|number};

export async function listVaultShieldBackups(pool:Pool,owner:string) {
  const {rows}=await pool.query<VaultBackupSummary>(`
    SELECT id,kind,created_at,file_count,total_bytes
    FROM vault_shield_backups WHERE owner_id=$1
    ORDER BY created_at DESC,id DESC LIMIT $2`,[owner,vaultBackupRetention]);
  return {backups:rows.map(row=>({...row,total_bytes:Number(row.total_bytes)}))};
}

async function downloadEncryptedObject(storage:FileStorage,key:string,expectedBytes:number) {
  const response=await fetch(await storage.downloadUrl(key),{signal:AbortSignal.timeout(30_000)});
  if(!response.ok)throw new DriveError(503,"An encrypted Vault file could not be read for backup.");
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length!==expectedBytes)throw new DriveError(502,"An encrypted Vault file had an unexpected backup size.");
  return bytes;
}

async function copyEncryptedVaultObject(storage:FileStorage,file:VaultBackupFile,target:string,expectedBytes:number) {
  let copied=false;
  if(file.object_key&&storage.copyInstaller){
    try{await storage.copyInstaller(file.object_key,target);copied=true;}catch{/* Fall back to a signed download and upload. */}
  }
  if(!copied){
    const bytes=file.ciphertext??(file.object_key?await downloadEncryptedObject(storage,file.object_key,expectedBytes):null);
    if(!bytes||bytes.length!==expectedBytes)throw new DriveError(502,"An encrypted Vault file is incomplete.");
    await storage.upload(target,bytes);
  }
  if(storage.size){
    const actual=await storage.size(target);
    if(actual!==expectedBytes)throw new DriveError(502,"An encrypted Vault backup copy failed its size check.");
  }
}

async function copyWithLimit<T>(items:T[],limit:number,work:(item:T,index:number)=>Promise<void>) {
  let next=0;
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
    while(true){const index=next++;if(index>=items.length)return;await work(items[index]!,index);}
  });
  const results=await Promise.allSettled(workers);
  const failure=results.find(result=>result.status==="rejected");
  if(failure?.status==="rejected")throw failure.reason;
}

async function queueBackupObjects(db:PoolClient,owner:string,backupIds:string[]) {
  if(!backupIds.length)return;
  await db.query(`
    INSERT INTO vault_object_cleanup(object_key)
    SELECT object_key FROM vault_shield_backup_files
    WHERE owner_id=$1 AND backup_id=ANY($2::uuid[])
    ON CONFLICT DO NOTHING`,[owner,backupIds]);
}

async function pruneVaultShieldBackups(db:PoolClient,owner:string) {
  const {rows}=await db.query<{id:string}>(`
    SELECT id FROM vault_shield_backups WHERE owner_id=$1
    ORDER BY created_at DESC,id DESC OFFSET $2`,[owner,vaultBackupRetention]);
  const expired=rows.map(row=>row.id);
  if(!expired.length)return;
  await queueBackupObjects(db,owner,expired);
  await db.query("DELETE FROM vault_shield_backups WHERE owner_id=$1 AND id=ANY($2::uuid[])",[owner,expired]);
}

export async function createVaultShieldBackup(
  db:PoolClient,owner:string,storage:FileStorage|undefined,kind:VaultBackupKind="manual",createdObjects?:string[],
) {
  if(!storage)throw new DriveError(503,"Vault Shield backup storage is not configured.");
  if(!["manual","daily","pre-restore"].includes(kind))throw new DriveError(400,"Invalid Vault backup type.");
  const {rows:[account]}=await db.query<{salt:Buffer;check_iv:Buffer;check_ciphertext:Buffer}>(
    "SELECT salt,check_iv,check_ciphertext FROM vault_accounts WHERE owner_id=$1 FOR UPDATE",[owner]);
  if(!account)throw new DriveError(404,"Create or restore a Vault before making a recovery point.");
  if(kind==="daily"){
    const {rows:[recent]}=await db.query<VaultBackupSummary>(`
      SELECT id,kind,created_at,file_count,total_bytes FROM vault_shield_backups
      WHERE owner_id=$1 AND kind='daily' AND created_at>=now()-interval '24 hours'
      ORDER BY created_at DESC,id DESC LIMIT 1`,[owner]);
    if(recent)return {backup:{...recent,total_bytes:Number(recent.total_bytes)},created:false};
  }
  const {rows:files}=await db.query<VaultBackupFile>(`
    SELECT id,metadata_iv,metadata_ciphertext,content_iv,ciphertext,object_key,object_bytes,created_at
    FROM vault_files WHERE owner_id=$1 ORDER BY created_at,id`,[owner]);
  if(files.length>fileLimit)throw new DriveError(409,"Vault contains more items than a recovery point can store.");
  const totalBytes=files.reduce((sum,file)=>sum+Number(file.object_bytes??file.ciphertext?.length??0),0);
  if(totalBytes>capacity)throw new DriveError(409,"Vault is larger than its configured recovery capacity.");
  const backupId=randomUUID();
  const targets=files.map(file=>({file,key:"vault-backups/"+owner+"/"+backupId+"/"+file.id+"/"+randomUUID(),
    bytes:Number(file.object_bytes??file.ciphertext?.length??0)}));
  createdObjects?.push(...targets.map(target=>target.key));
  try{
    await copyWithLimit(targets,8,async target=>{
      if(target.bytes<16||target.bytes>maxCiphertext)throw new DriveError(409,"A Vault file has an invalid encrypted size.");
      await copyEncryptedVaultObject(storage,target.file,target.key,target.bytes);
    });
    const {rows:[backup]}=await db.query<VaultBackupSummary>(`
      INSERT INTO vault_shield_backups(owner_id,id,kind,vault_salt,vault_check_iv,vault_check_ciphertext,file_count,total_bytes)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING id,kind,created_at,file_count,total_bytes`,
      [owner,backupId,kind,account.salt,account.check_iv,account.check_ciphertext,files.length,totalBytes]);
    if(targets.length){
      const rows=targets.map(target=>({
        file_id:target.file.id,metadata_iv:target.file.metadata_iv.toString("hex"),
        metadata_ciphertext:target.file.metadata_ciphertext.toString("hex"),
        content_iv:target.file.content_iv.toString("hex"),object_key:target.key,
        object_bytes:target.bytes,file_created_at:target.file.created_at.toISOString(),
      }));
      await db.query(`
        INSERT INTO vault_shield_backup_files
          (owner_id,backup_id,file_id,metadata_iv,metadata_ciphertext,content_iv,object_key,object_bytes,file_created_at)
        SELECT $1,$2,f.file_id,decode(f.metadata_iv,'hex'),decode(f.metadata_ciphertext,'hex'),
          decode(f.content_iv,'hex'),f.object_key,f.object_bytes,f.file_created_at
        FROM jsonb_to_recordset($3::jsonb) AS f(
          file_id uuid,metadata_iv text,metadata_ciphertext text,content_iv text,
          object_key text,object_bytes integer,file_created_at timestamptz
        )`,[owner,backupId,JSON.stringify(rows)]);
    }
    await pruneVaultShieldBackups(db,owner);
    return {backup:{...backup,total_bytes:Number(backup.total_bytes)},created:true};
  }catch(error){
    await Promise.allSettled(targets.map(target=>storage.remove(target.key)));
    throw error;
  }
}

export async function restoreVaultShieldBackup(db:PoolClient,owner:string,storage:FileStorage|undefined,body:Record<string,unknown>,createdSafetyObjects?:string[]) {
  if(!storage)throw new DriveError(503,"Vault Shield recovery storage is not configured.");
  const backupId=typeof body.backupId==="string"?body.backupId:"";
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(backupId)){
    throw new DriveError(400,"Choose a valid Vault recovery point.");
  }
  const {rows:[backup]}=await db.query<{
    id:string;vault_salt:Buffer;vault_check_iv:Buffer;vault_check_ciphertext:Buffer;
    file_count:number;total_bytes:string;
  }>(`SELECT id,vault_salt,vault_check_iv,vault_check_ciphertext,file_count,total_bytes
    FROM vault_shield_backups WHERE owner_id=$1 AND id=$2 FOR SHARE`,[owner,backupId]);
  if(!backup)throw new DriveError(404,"Vault recovery point not found.");
  const {rows:files}=await db.query<{
    file_id:string;metadata_iv:Buffer;metadata_ciphertext:Buffer;content_iv:Buffer;
    object_key:string;object_bytes:number;file_created_at:Date;
  }>(`SELECT file_id,metadata_iv,metadata_ciphertext,content_iv,object_key,object_bytes,file_created_at
    FROM vault_shield_backup_files WHERE owner_id=$1 AND backup_id=$2 ORDER BY file_created_at,file_id`,[owner,backupId]);
  const totalBytes=files.reduce((sum,file)=>sum+file.object_bytes,0);
  if(files.length!==backup.file_count||totalBytes!==Number(backup.total_bytes)){
    throw new DriveError(409,"This recovery point is incomplete and cannot be restored.");
  }
  if(storage.size){
    await copyWithLimit(files,8,async file=>{
      const actual=await storage.size!(file.object_key);if(actual!==file.object_bytes)throw new DriveError(409,"A file in this recovery point is unavailable.");
    });
  }

  const safetyObjects:string[]=[];
  try{
    const {rows:[current]}=await db.query<{owner_id:string}>(
      "SELECT owner_id FROM vault_accounts WHERE owner_id=$1 FOR UPDATE",[owner]);
    let safetyBackupId:string|undefined;
    if(current){
      const safety=await createVaultShieldBackup(db,owner,storage,"pre-restore",safetyObjects);
      createdSafetyObjects?.push(...safetyObjects);
      safetyBackupId=safety.backup.id;
    }
    await db.query(`
      INSERT INTO vault_accounts(owner_id,salt,check_iv,check_ciphertext) VALUES($1,$2,$3,$4)
      ON CONFLICT(owner_id) DO UPDATE SET salt=EXCLUDED.salt,check_iv=EXCLUDED.check_iv,check_ciphertext=EXCLUDED.check_ciphertext`,
      [owner,backup.vault_salt,backup.vault_check_iv,backup.vault_check_ciphertext]);
    const {rows:removed}=await db.query<{object_key:string|null}>(
      "DELETE FROM vault_files WHERE owner_id=$1 RETURNING object_key",[owner]);
    const pending=removed.map(row=>row.object_key).filter((value):value is string=>!!value);
    if(pending.length)await db.query(
      "INSERT INTO vault_object_cleanup(object_key) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING",[pending]);
    if(files.length){
      const restoreRows=files.map(file=>({
        id:file.file_id,metadata_iv:file.metadata_iv.toString("hex"),
        metadata_ciphertext:file.metadata_ciphertext.toString("hex"),content_iv:file.content_iv.toString("hex"),
        object_key:file.object_key,object_bytes:file.object_bytes,file_created_at:file.file_created_at.toISOString(),
      }));
      await db.query(`
        INSERT INTO vault_files(owner_id,id,metadata_iv,metadata_ciphertext,content_iv,ciphertext,object_key,object_bytes,created_at)
        SELECT $1,f.id,decode(f.metadata_iv,'hex'),decode(f.metadata_ciphertext,'hex'),decode(f.content_iv,'hex'),
          NULL,f.object_key,f.object_bytes,f.file_created_at
        FROM jsonb_to_recordset($2::jsonb) AS f(
          id uuid,metadata_iv text,metadata_ciphertext text,content_iv text,
          object_key text,object_bytes integer,file_created_at timestamptz
        )`,[owner,JSON.stringify(restoreRows)]);
    }
    return {ok:true,backupId,fileCount:files.length,totalBytes,safetyBackupId};
  }catch(error){
    await Promise.allSettled(safetyObjects.map(key=>storage.remove(key)));
    throw error;
  }
}

export async function cleanupVaultObjects(pool:Pool,storage?:FileStorage){
  if(!storage)return;
  const {rows}=await pool.query<{object_key:string}>(`
    SELECT c.object_key FROM vault_object_cleanup c
    WHERE NOT EXISTS(SELECT 1 FROM vault_files f WHERE f.object_key=c.object_key)
      AND NOT EXISTS(SELECT 1 FROM vault_shield_backup_files b WHERE b.object_key=c.object_key)
    ORDER BY c.created_at LIMIT 20`);
  for(const row of rows){
    try{
      await storage.remove(row.object_key);
      await pool.query("DELETE FROM vault_object_cleanup WHERE object_key=$1",[row.object_key]);
    }catch{console.error("Vault object cleanup pending");}
  }
}

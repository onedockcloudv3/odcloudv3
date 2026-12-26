import type {Pool, PoolClient} from "pg";
import {completeSnapshot, recordSnapshotFiles, startSnapshot} from "./backup-snapshots.ts";
import {DriveError, folderId} from "./drive.ts";
import {reserveQuota, storeVersionObject, type FileStorage, type UploadDetails, type UploadPayload} from "./drive-files.ts";

type Device = {id: string; owner_id: string; name: string};

export async function requireBackupSet(db: Pick<Pool, "query">, device: Device, value: unknown) {
  const id = folderId(value, "backup set");
  const result = await db.query("SELECT 1 FROM drive_backup_sets WHERE owner_id=$1 AND id=$2 AND device_id=$3", [device.owner_id, id, device.id]);
  if (!id || !result.rowCount) throw new DriveError(404, "Backup set not found on this device.");
  return id;
}

export async function backupSetAction(db: PoolClient, device: Device, body: Record<string, unknown>) {
  if (body.action === "start") {
    const id = folderId(body.id, "backup set");
    const label = typeof body.label === "string" ? body.label.trim() : "";
    if (!id || !label || label.length > 260) throw new DriveError(400, "Invalid backup folder.");
    await db.query(`INSERT INTO drive_backup_sets(owner_id,id,device_id,device_name,label)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT (owner_id,id) DO NOTHING`,
      [device.owner_id, id, device.id, device.name, label]);
    await requireBackupSet(db, device, id);
    if (body.snapshot !== undefined) await startSnapshot(db, device.owner_id, id, body.snapshot);
    const {rows} = await db.query(`SELECT DISTINCT ON (relative_path) relative_path,content_sha256${body.snapshot === undefined ? "" : ",id"}
      FROM drive_backups WHERE owner_id=$1 AND device_set_id=$2
      ORDER BY relative_path,created_at DESC,id DESC`, [device.owner_id, id]);
    return {files: rows};
  }
  if (body.action === "snapshot-files") {
    const id = await requireBackupSet(db, device, body.id);
    return recordSnapshotFiles(db, device.owner_id, id, body.snapshot, body.files);
  }
  if (body.action === "complete") {
    const id = await requireBackupSet(db, device, body.id);
    const time = body.snapshot === undefined ? null : await completeSnapshot(db, device.owner_id, id, body.snapshot, body.count);
    if (body.discardSnapshot !== undefined) {
      await db.query(`DELETE FROM drive_backup_snapshots WHERE owner_id=$1 AND set_id=$2 AND id=$3 AND completed_at IS NULL`,
        [device.owner_id, id, folderId(body.discardSnapshot, "backup run")]);
    }
    const {rows: [set]} = await db.query(`UPDATE drive_backup_sets SET last_success_at=GREATEST(last_success_at,COALESCE($4::timestamptz,now()))
      WHERE owner_id=$1 AND id=$2 AND device_id=$3 RETURNING last_success_at`, [device.owner_id, id, device.id, time]);
    return {lastSuccess: set.last_success_at};
  }
  throw new DriveError(400, "Invalid backup action.");
}

export async function saveDeviceBackup(
  db: PoolClient, storage: FileStorage, device: Device, set: string,
  encodedPath: unknown, expectedHash: unknown, details: UploadDetails, payload: UploadPayload,
  staged: {key?: string},
) {
  if (!details.id || !("name" in details) || !payload.contentSha256 || payload.contentSha256 !== expectedHash) {
    throw new DriveError(409, "The file changed during backup. It will be retried.");
  }
  let relativePath = "";
  try {
    if (typeof encodedPath === "string") relativePath = decodeURIComponent(encodedPath);
  } catch {
    throw new DriveError(400, "Invalid backup path.");
  }
  relativePath = backupPath(relativePath);
  const owner = device.owner_id;
  const {rows:[latest]} = await db.query(`SELECT id,content_sha256 FROM drive_backups
    WHERE owner_id=$1 AND device_set_id=$2 AND relative_path=$3
    ORDER BY created_at DESC,id DESC LIMIT 1`, [owner, set, relativePath]);
  if (latest?.content_sha256 === expectedHash) return {created: false, file: {id: latest.id}};
  await reserveQuota(db, owner, details.size);
  const object = await storeVersionObject(db, owner, details.size, "key" in payload ? payload.key : undefined);
  staged.key = object.key;
  if ("bytes" in payload) await storage.upload(object.key, payload.bytes);
  const {rows:[file]} = await db.query(`INSERT INTO drive_backups
    (owner_id,source_version_id,object_id,name,content_sha256,device_set_id,relative_path)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [owner, details.id, object.id, details.name, expectedHash, set, relativePath]);
  return {created: true, file};
}

export function backupPath(value: unknown) {
  const relativePath = typeof value === "string" ? value : "";
  if (!relativePath || relativePath.length > 4096 || /[\\\x00-\x1f\x7f]/.test(relativePath) ||
      relativePath.split("/").some(part => !part || part === "." || part === "..")) {
    throw new DriveError(400, "Invalid backup path.");
  }
  return relativePath;
}

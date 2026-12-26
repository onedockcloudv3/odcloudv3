import type {Pool, PoolClient} from "pg";
import {digest} from "./account-crypto.ts";
import {DriveError, drivePage, folderId} from "./drive.ts";
import {driveBackupSources, type FileStorage} from "./drive-files.ts";
import {releaseUnreferencedObjects} from "./drive-trash.ts";

type BackupRow = {
  id: string;
  name: string;
  object_id: string;
  object_key: string;
  bytes: string;
  content_sha256: string | null;
  created_at: Date;
};

const backupRows = `
  FROM drive_backups b
  JOIN storage_objects o ON o.owner_id=b.owner_id AND o.id=b.object_id
  LEFT JOIN drive_backup_sets s ON s.owner_id=b.owner_id AND s.id=b.device_set_id
  WHERE b.owner_id=$1 AND o.provider='r2'`;

export async function createBackups(db: PoolClient, owner: string, selection: unknown) {
  if (!Array.isArray(selection) || !selection.length || selection.length > 50) {
    throw new DriveError(400, "Select 1 to 50 files to back up.");
  }
  const ids = [...new Set(selection.map(id => folderId(id, "file")))];
  const sources = await driveBackupSources(db, owner, ids);
  if (sources.length !== ids.length) throw new DriveError(404, "One or more selected files are unavailable.");
  const result = await db.query(`
    INSERT INTO drive_backups(owner_id,source_version_id,object_id,name,content_sha256)
    SELECT $1,source_version_id,object_id,name,content_sha256
    FROM unnest($2::uuid[],$3::uuid[],$4::text[],$5::text[]) AS source(source_version_id,object_id,name,content_sha256)
    ON CONFLICT (owner_id,source_version_id) DO NOTHING`,
  [owner, sources.map(file => file.version_id), sources.map(file => file.object_id),
    sources.map(file => file.name), sources.map(file => file.content_sha256)]);
  const {rows: [usage]} = await db.query<{count: string}>("SELECT count(*) AS count FROM drive_backups WHERE owner_id=$1 AND device_set_id IS NULL", [owner]);
  if (Number(usage.count) > 1_000) throw new DriveError(409, "Backup limit reached. Remove older backups before adding more.");
  const count = result.rowCount ?? 0;
  return {count, alreadySaved: ids.length - count};
}

export async function listBackups(pool: Pool, owner: string, query: URLSearchParams) {
  const page = drivePage(query);
  const {rows} = await pool.query<Pick<BackupRow, "id" | "name" | "bytes" | "created_at">>(`
    SELECT b.id,b.name,b.created_at,o.bytes,b.relative_path,s.label AS folder_label,s.device_name,s.device_id,s.last_success_at ${backupRows}
    ORDER BY b.created_at DESC,b.id LIMIT 101 OFFSET $2`, [owner, (page - 1) * 100]);
  return {backups: rows.slice(0, 100), hasMore: rows.length > 100};
}

async function findBackup(db: Pool | PoolClient, owner: string, value: unknown) {
  const id = folderId(value, "backup");
  const {rows: [backup]} = await db.query<BackupRow>(`
    SELECT b.id,b.name,b.created_at,b.object_id,b.content_sha256,o.object_key,o.bytes
    ${backupRows} AND b.id=$2`, [owner, id]);
  if (!backup) throw new DriveError(404, "Backup not found.");
  return backup;
}

export async function downloadBackup(pool: Pool, storage: FileStorage, owner: string, id: unknown) {
  const backup = await findBackup(pool, owner, id);
  return storage.downloadUrl(backup.object_key, backup.name);
}

export async function restoreBackup(db: PoolClient, owner: string, value: unknown, requestId: unknown) {
  const backup = await findBackup(db, owner, value);
  const id = folderId(requestId, "request");
  const fingerprint = digest("backup-restore:" + backup.id);
  const created = await db.query(`
    INSERT INTO files(id,owner_id,name,upload_fingerprint)
    VALUES($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`, [id, owner, backup.name, fingerprint]);
  if (!created.rowCount) {
    const existing = await db.query("SELECT 1 FROM files WHERE id=$1 AND owner_id=$2 AND upload_fingerprint=$3", [id, owner, fingerprint]);
    if (!existing.rowCount) throw new DriveError(409, "Restore request is already in use.");
    return {id, name: backup.name};
  }
  await db.query(`
    INSERT INTO file_versions(owner_id,file_id,object_id,content_sha256)
    VALUES($1,$2,$3,$4)`, [owner, id, backup.object_id, backup.content_sha256]);
  return {id, name: backup.name};
}

export async function removeBackup(db: PoolClient, owner: string, value: unknown) {
  const id = folderId(value, "backup");
  const pinned = await db.query("SELECT 1 FROM drive_backup_snapshot_files WHERE owner_id=$1 AND backup_id=$2 LIMIT 1", [owner,id]);
  if (pinned.rowCount) throw new DriveError(409, "This file is part of a retained recovery point.");
  const {rows: [removed]} = await db.query<{object_id: string}>(`
    DELETE FROM drive_backups WHERE owner_id=$1 AND id=$2 RETURNING object_id`, [owner, id]);
  if (!removed) throw new DriveError(404, "Backup not found.");
  await releaseUnreferencedObjects(db, owner, [removed.object_id]);
  return {ok: true};
}

export async function listBackupSets(pool: Pool, owner: string, query: URLSearchParams) {
  const page = drivePage(query);
  const {rows} = await pool.query(`
    SELECT s.id, s.device_id, s.device_name, s.label, s.last_success_at, s.retention_days,
        usage.bytes, usage.versions, usage.files
    FROM (
      SELECT * FROM drive_backup_sets WHERE owner_id = $1
      ORDER BY last_success_at DESC NULLS LAST, id LIMIT 51 OFFSET $2
    ) s
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(o.bytes), 0)::text AS bytes, count(*)::int AS versions,
        count(DISTINCT b.relative_path)::int AS files
      FROM drive_backups b
      JOIN storage_objects o ON o.owner_id = b.owner_id AND o.id = b.object_id
      WHERE b.owner_id = s.owner_id AND b.device_set_id = s.id AND o.provider = 'r2'
    ) usage
    ORDER BY s.last_success_at DESC NULLS LAST, s.id`, [owner, (page - 1) * 50]);
  return {sets: rows.slice(0, 50), hasMore: rows.length > 50};
}

export async function setBackupRetention(db: PoolClient, owner: string, body: Record<string, unknown>) {
  const id = folderId(body.id, "backup set");
  const days = body.days;
  if (days !== null && days !== 30 && days !== 90 && days !== 365) {
    throw new DriveError(400, "Choose 30, 90, 365 days, or keep all versions.");
  }
  const result = await db.query("UPDATE drive_backup_sets SET retention_days=$3 WHERE owner_id=$1 AND id=$2", [owner, id, days]);
  if (!result.rowCount) throw new DriveError(404, "Backup set not found.");
  return {retentionDays: days};
}

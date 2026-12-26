import type {Pool, PoolClient} from "pg";
import {sweepBackupUploads} from "./backup-upload.ts";
import {photoTrashIds} from "./drive-files.ts";
import type {FileStorage} from "./drive-files.ts";

export async function purgeTrash(db: PoolClient, owner: string, days: number | null) {
  const {rows} = await db.query<{id: string}>(`
    SELECT id FROM files WHERE owner_id = $1 AND deleted_at IS NOT NULL
      AND ($2::integer IS NULL OR deleted_at <= now() - make_interval(days => $2))
    ORDER BY deleted_at, id LIMIT CASE WHEN $2::integer IS NOT NULL THEN 100 END`, [owner, days]);
  return purgeTrashedFiles(db, owner, rows.map(row => row.id));
}

export async function purgePhotoTrash(db: PoolClient, owner: string) {
  return purgeTrashedFiles(db, owner, await photoTrashIds(db, owner, null));
}

async function purgeTrashedFiles(db: PoolClient, owner: string, ids: string[]) {
  if (!ids.length) return 0;
  await db.query("DELETE FROM share_links WHERE owner_id = $1 AND file_id = ANY($2::uuid[])", [owner, ids]);
  const versions = await db.query<{object_id: string}>(`
    DELETE FROM file_versions WHERE owner_id = $1 AND file_id = ANY($2::uuid[]) RETURNING object_id`, [owner, ids]);
  await db.query("DELETE FROM files WHERE owner_id = $1 AND id = ANY($2::uuid[])", [owner, ids]);
  await releaseUnreferencedObjects(db, owner, versions.rows.map(version => version.object_id));
  return ids.length;
}

export async function releaseUnreferencedObjects(db: PoolClient, owner: string, objectIds: string[]) {
  if (!objectIds.length) return;
  const candidates = [...new Set(objectIds)];
  await db.query(`
    WITH removed AS (
      DELETE FROM storage_objects o WHERE o.owner_id = $1 AND o.id = ANY($2::uuid[])
        AND o.provider = 'r2'
        AND NOT EXISTS (SELECT 1 FROM file_versions v WHERE v.owner_id = o.owner_id AND v.object_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM drive_backups b WHERE b.owner_id = o.owner_id AND b.object_id = o.id)
      RETURNING o.object_key, o.bytes
    ), queued AS (
      INSERT INTO pending_r2_deletions (object_key) SELECT object_key FROM removed ON CONFLICT DO NOTHING
    )
    UPDATE storage_quotas SET used_bytes = GREATEST(0, used_bytes - (SELECT COALESCE(sum(bytes), 0) FROM removed))
    WHERE owner_id = $1`, [owner, candidates]);
}

export async function sweepExpiredTrash(pool: Pool) {
  const {rows} = await pool.query<{user_id: string}>(`
    SELECT p.user_id FROM user_profiles p WHERE p.trash_retention_days IS NOT NULL AND EXISTS (
      SELECT 1 FROM files f WHERE f.owner_id = p.user_id
        AND f.deleted_at <= now() - make_interval(days => p.trash_retention_days)
    ) ORDER BY p.user_id LIMIT 20`);
  for (const {user_id: owner} of rows) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [owner]);
      const {rows: [profile]} = await db.query<{trash_retention_days: number | null}>(
        "SELECT trash_retention_days FROM user_profiles WHERE user_id = $1", [owner]);
      if (profile?.trash_retention_days) await purgeTrash(db, owner, profile.trash_retention_days);
      await db.query("COMMIT");
    } catch {
      await db.query("ROLLBACK");
      console.error("OneDock Trash retention sweep failed for an account.");
    } finally {
      db.release();
    }
  }
}

const expiredBackup = `
  b.owner_id = s.owner_id AND b.device_set_id = s.id
  AND b.created_at < now() - make_interval(days => s.retention_days)
  AND NOT EXISTS (SELECT 1 FROM drive_backup_snapshot_files f WHERE f.owner_id=b.owner_id AND f.backup_id=b.id)
  AND EXISTS (
    SELECT 1 FROM drive_backups newer
    WHERE newer.owner_id = b.owner_id AND newer.device_set_id = b.device_set_id
      AND newer.relative_path = b.relative_path
      AND (newer.created_at, newer.id) > (b.created_at, b.id)
  )`;

async function sweepExpiredSnapshots(pool: Pool) {
  await pool.query(`
    DELETE FROM drive_backup_snapshots r WHERE (r.owner_id,r.id) IN (
      SELECT draft.owner_id,draft.id FROM drive_backup_snapshots draft
      WHERE draft.completed_at IS NULL AND draft.started_at < now() - interval '1 day'
      ORDER BY draft.started_at LIMIT 20 FOR UPDATE SKIP LOCKED
    )`);
  await pool.query(`
    DELETE FROM drive_backup_snapshots r WHERE (r.owner_id,r.id) IN (
      SELECT old.owner_id,old.id FROM drive_backup_snapshots old
      JOIN drive_backup_sets s ON s.owner_id=old.owner_id AND s.id=old.set_id
      WHERE s.retention_days IS NOT NULL AND old.completed_at < now() - make_interval(days => s.retention_days)
        AND EXISTS (
          SELECT 1 FROM drive_backup_snapshots newer WHERE newer.owner_id=old.owner_id AND newer.set_id=old.set_id
          AND (newer.completed_at,newer.id) > (old.completed_at,old.id)
        )
      ORDER BY old.completed_at LIMIT 20 FOR UPDATE OF old,s SKIP LOCKED
    )`);
}

export async function sweepExpiredBackups(pool: Pool) {
  await sweepExpiredSnapshots(pool);
  const {rows} = await pool.query<{owner_id: string; id: string}>(`
    SELECT s.owner_id, s.id FROM drive_backup_sets s
    WHERE s.retention_days IS NOT NULL
      AND EXISTS (SELECT 1 FROM drive_backups b WHERE ${expiredBackup})
    ORDER BY s.owner_id, s.id LIMIT 20`);
  for (const {owner_id: owner, id} of rows) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [owner]);
      const {rows: expired} = await db.query<{object_id: string}>(`
        DELETE FROM drive_backups WHERE owner_id = $1 AND id IN (
          SELECT b.id FROM drive_backup_sets s JOIN drive_backups b ON ${expiredBackup}
          WHERE s.owner_id = $1 AND s.id = $2
          ORDER BY b.created_at, b.id LIMIT 100
        ) RETURNING object_id`, [owner, id]);
      await releaseUnreferencedObjects(db, owner, expired.map(backup => backup.object_id));
      await db.query("COMMIT");
    } catch {
      await db.query("ROLLBACK");
      console.error("OneDock Backup retention sweep failed for a set.");
    } finally {
      db.release();
    }
  }
}

export async function removeQueuedObjects(pool: Pool, storage: Pick<FileStorage, "remove">) {
  const {rows} = await pool.query<{object_key: string}>(`
    UPDATE pending_r2_deletions SET next_attempt = now() + interval '5 minutes'
    WHERE object_key IN (
      SELECT object_key FROM pending_r2_deletions WHERE next_attempt <= now()
      ORDER BY next_attempt LIMIT 20 FOR UPDATE SKIP LOCKED
    ) RETURNING object_key`);
  for (const {object_key: objectKey} of rows) {
    try {
      await storage.remove(objectKey);
      await pool.query("DELETE FROM pending_r2_deletions WHERE object_key = $1", [objectKey]);
    } catch {
      console.error("OneDock will retry a queued storage deletion.");
    }
  }
}

export function startTrashMaintenance(pool: Pool, storage: Pick<FileStorage, "remove" | "abort">) {
  async function sweep() {
    try {
      await sweepExpiredTrash(pool);
      await sweepExpiredBackups(pool);
      await sweepBackupUploads(pool, storage);
      await removeQueuedObjects(pool, storage);
    } catch {
      console.error("OneDock Trash maintenance failed.");
    } finally {
      setTimeout(sweep, 60_000).unref();
    }
  }
  void sweep();
}

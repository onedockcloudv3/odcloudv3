import type {Pool, PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {digest} from "./account-crypto.ts";
import {DriveError, drivePage, folderId} from "./drive.ts";

const fileLimit = 10_000;
const snapshotLimit = 100;

export async function startSnapshot(db: PoolClient, owner: string, set: string, value: unknown) {
  const snapshot = folderId(value, "backup run");
  await db.query(`DELETE FROM drive_backup_snapshots
    WHERE owner_id=$1 AND set_id=$2 AND completed_at IS NULL AND id<>$3`, [owner, set, snapshot]);
  const result = await db.query(`INSERT INTO drive_backup_snapshots(owner_id,id,set_id)
    VALUES($1,$2,$3) ON CONFLICT (owner_id,id) DO UPDATE SET started_at=now()
    WHERE drive_backup_snapshots.set_id=$3 AND drive_backup_snapshots.completed_at IS NULL`, [owner, snapshot, set]);
  if (!result.rowCount) throw new DriveError(409, "This backup run cannot be reopened.");
}

export async function recordSnapshotFiles(db: PoolClient, owner: string, set: string, value: unknown, input: unknown) {
  const snapshot = folderId(value, "backup run");
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new DriveError(400, "Invalid backup run file batch.");
  const ids = [...new Set(input.map(id => folderId(id, "backup file")))];
  const {rows: [run]} = await db.query<{file_count: number}>(`SELECT file_count FROM drive_backup_snapshots
    WHERE owner_id=$1 AND set_id=$2 AND id=$3 AND completed_at IS NULL FOR UPDATE`, [owner, set, snapshot]);
  if (!run) throw new DriveError(409, "This backup run is no longer open. Run the backup again.");
  const result = await db.query(`WITH candidates AS (
      SELECT id, sha256(convert_to(relative_path,'UTF8')) AS path_key FROM drive_backups
      WHERE owner_id=$1 AND device_set_id=$2 AND id=ANY($4::uuid[])
    ), added AS (
      INSERT INTO drive_backup_snapshot_files(owner_id,snapshot_id,path_key,backup_id)
      SELECT $1,$3,path_key,id FROM candidates
      ON CONFLICT (owner_id,snapshot_id,path_key) DO NOTHING RETURNING backup_id
    )
    SELECT (SELECT count(*)::int FROM added) AS added,
      (SELECT count(*)::int FROM candidates c WHERE c.id IN (SELECT backup_id FROM added)
        OR EXISTS (SELECT 1 FROM drive_backup_snapshot_files f
          WHERE f.owner_id=$1 AND f.snapshot_id=$3 AND f.path_key=c.path_key AND f.backup_id=c.id)) AS matched`,
    [owner, set, snapshot, ids]);
  const {added, matched} = result.rows[0];
  if (matched !== ids.length) throw new DriveError(409, "A saved file changed during this run. Run the backup again.");
  if (run.file_count + added > fileLimit) throw new DriveError(409, "A recovery point supports up to 10,000 files per backup set.");
  await db.query(`UPDATE drive_backup_snapshots SET started_at=now(),file_count=file_count+$3
    WHERE owner_id=$1 AND id=$2`, [owner, snapshot, added]);
  return {ok: true};
}

export async function completeSnapshot(db: PoolClient, owner: string, set: string, value: unknown, count: unknown) {
  const snapshot = folderId(value, "backup run");
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > fileLimit) {
    throw new DriveError(400, "Invalid backup run file count.");
  }
  const {rows: [run]} = await db.query<{completed_at: Date}>(`
    UPDATE drive_backup_snapshots SET completed_at=COALESCE(completed_at,now())
    WHERE owner_id=$1 AND set_id=$2 AND id=$3 AND file_count=$4 RETURNING completed_at`,
    [owner, set, snapshot, count]);
  if (!run) throw new DriveError(409, "The run does not have a complete file list. Run the backup again.");
  await db.query(`DELETE FROM drive_backup_snapshots WHERE owner_id=$1 AND set_id=$2 AND id IN (
    SELECT id FROM drive_backup_snapshots WHERE owner_id=$1 AND set_id=$2 AND completed_at IS NOT NULL
    ORDER BY completed_at DESC,id DESC OFFSET $3
  )`, [owner, set, snapshotLimit]);
  return run.completed_at;
}

export async function listSnapshots(pool: Pool, owner: string, query: URLSearchParams) {
  const page = drivePage(query);
  const set = folderId(query.get("set"), "backup set");
  const {rows} = await pool.query(`SELECT id,completed_at,file_count FROM drive_backup_snapshots
    WHERE owner_id=$1 AND set_id=$2 AND completed_at IS NOT NULL
    ORDER BY completed_at DESC,id DESC LIMIT 26 OFFSET $3`, [owner, set, (page - 1) * 25]);
  return {snapshots: rows.slice(0, 25), hasMore: rows.length > 25};
}

async function findSnapshot(db: Pool | PoolClient, owner: string, value: unknown) {
  const id = folderId(value, "backup run");
  const {rows: [run]} = await db.query<{id: string; label: string; completed_at: Date; file_count: number}>(`
    SELECT r.id,s.label,r.completed_at,r.file_count FROM drive_backup_snapshots r
    JOIN drive_backup_sets s ON s.owner_id=r.owner_id AND s.id=r.set_id
    WHERE r.owner_id=$1 AND r.id=$2 AND r.completed_at IS NOT NULL`, [owner, id]);
  if (!run) throw new DriveError(404, "Recovery point not found.");
  return run;
}

const snapshotFiles = `
  FROM drive_backup_snapshot_files f
  JOIN drive_backups b ON b.owner_id=f.owner_id AND b.id=f.backup_id
  JOIN storage_objects o ON o.owner_id=b.owner_id AND o.id=b.object_id
  WHERE f.owner_id=$1 AND f.snapshot_id=$2`;

export async function previewSnapshot(pool: Pool, owner: string, query: URLSearchParams) {
  const run = await findSnapshot(pool, owner, query.get("run"));
  const page = drivePage(query);
  const {rows} = await pool.query(`SELECT b.id,b.relative_path,o.bytes ${snapshotFiles}
    ORDER BY b.relative_path,b.id LIMIT 51 OFFSET $3`, [owner, run.id, (page - 1) * 50]);
  return {run, files: rows.slice(0,50), hasMore: rows.length > 50};
}

function uniqueFolderName(value: string, used: Set<string>) {
  const base = [...value.trim().normalize("NFC").replace(/[\\/\x00-\x1f\x7f]/g, "_")].slice(0, 120).join("");
  const safe = !base || base === "." || base === ".." ? "Restored folder" : base;
  let candidate = safe;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    const suffix = " (" + n + ")";
    candidate = [...safe].slice(0, 120 - suffix.length).join("") + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function restoreSnapshot(db: PoolClient, owner: string, body: Record<string, unknown>) {
  const runId = folderId(body.run, "backup run");
  const request = folderId(body.requestId, "restore request");
  const all = body.all === true;
  if (!all && (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 1000)) {
    throw new DriveError(400, "Select up to 1,000 files or restore the whole folder.");
  }
  const ids = all ? null : [...new Set((body.ids as unknown[]).map(id => folderId(id, "backup file")))].sort();
  const fingerprint = digest(JSON.stringify([runId, ids]));
  const {rows: [receipt]} = await db.query<{fingerprint: string; folder_name: string; file_count: number}>(`
    SELECT fingerprint,folder_name,file_count FROM drive_backup_snapshot_restores
    WHERE owner_id=$1 AND request_id=$2`, [owner, request]);
  if (receipt) {
    if (receipt.fingerprint !== fingerprint) throw new DriveError(409, "This restore request is already in use.");
    return {folderId: request, name: receipt.folder_name, count: receipt.file_count};
  }

  const run = await findSnapshot(db, owner, runId);
  const locked = await db.query("SELECT 1 FROM drive_backup_snapshots WHERE owner_id=$1 AND id=$2 FOR SHARE", [owner,run.id]);
  if (!locked.rowCount) throw new DriveError(404, "Recovery point not found.");
  const {rows} = await db.query<{id: string; name: string; relative_path: string; object_id: string; content_sha256: string | null}>(`
    SELECT b.id,b.name,b.relative_path,b.object_id,b.content_sha256 ${snapshotFiles}
    AND ($3::uuid[] IS NULL OR b.id=ANY($3))
    ORDER BY b.relative_path,b.id`, [owner, run.id, ids]);
  if (rows.length !== (ids?.length ?? run.file_count)) throw new DriveError(404, "One or more files are unavailable in this recovery point.");

  const {rows: roots} = await db.query<{name: string}>("SELECT lower(name) AS name FROM folders WHERE owner_id=$1 AND parent_id IS NULL", [owner]);
  const label = [...run.label].slice(0,80).join("");
  const name = uniqueFolderName(label + " (restored " + run.completed_at.toISOString().slice(0,10) + ")", new Set(roots.map(root => root.name)));
  const folders = [{id: request, parent_id: null as string | null, name}];
  const paths = new Map<string,string>();
  const siblings = new Map<string,Set<string>>();
  const files = rows.map(row => {
    let parent = request;
    let prefix = "";
    for (const part of row.relative_path.split("/").slice(0,-1)) {
      prefix += "/" + part;
      let id = paths.get(prefix);
      if (!id) {
        id = randomUUID();
        const names = siblings.get(parent) ?? new Set<string>();
        siblings.set(parent,names);
        folders.push({id,parent_id:parent,name:uniqueFolderName(part,names)});
        paths.set(prefix,id);
      }
      parent = id;
    }
    return {id:randomUUID(),folder_id:parent,name:row.name,object_id:row.object_id,content_sha256:row.content_sha256};
  });
  await db.query(`INSERT INTO folders(id,owner_id,parent_id,name)
    SELECT id,$1,parent_id,name FROM jsonb_to_recordset($2::jsonb) AS f(id uuid,parent_id uuid,name text)`,
    [owner,JSON.stringify(folders)]);
  await db.query(`INSERT INTO files(id,owner_id,folder_id,name)
    SELECT id,$1,folder_id,name FROM jsonb_to_recordset($2::jsonb) AS f(id uuid,folder_id uuid,name text)`,
    [owner,JSON.stringify(files)]);
  await db.query(`INSERT INTO file_versions(owner_id,file_id,object_id,content_sha256)
    SELECT $1,id,object_id,content_sha256 FROM jsonb_to_recordset($2::jsonb) AS f(id uuid,object_id uuid,content_sha256 text)`,
    [owner,JSON.stringify(files)]);
  await db.query(`INSERT INTO drive_backup_snapshot_restores(owner_id,request_id,snapshot_id,fingerprint,folder_name,file_count)
    VALUES($1,$2,$3,$4,$5,$6)`, [owner,request,runId,fingerprint,name,rows.length]);
  return {folderId:request,name,count:rows.length};
}

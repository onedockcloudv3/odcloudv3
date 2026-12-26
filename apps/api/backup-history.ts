import type {Pool, PoolClient} from "pg";
import {DriveError, drivePage, folderId} from "./drive.ts";

const kinds = new Set(["success", "failed", "missed", "disconnected"]);
type Device = {id: string; owner_id: string; name: string};

export async function reportBackupHistory(db: PoolClient, device: Device, input: unknown) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 15) {
    throw new DriveError(400, "Invalid backup history batch.");
  }
  const events = input.map(event => {
    if (!event || typeof event !== "object" || typeof event.kind !== "string" || !kinds.has(event.kind) ||
        typeof event.label !== "string" || !event.label.trim() || event.label.length > 260 ||
        typeof event.at !== "string" || !Number.isFinite(Date.parse(event.at)) ||
        !Number.isInteger(event.files) || event.files < 0 || event.files > 2147483647 ||
        typeof event.alert !== "boolean") {
      throw new DriveError(400, "Invalid backup history entry.");
    }
    const id = folderId(event.id, "backup event");
    const set = folderId(event.set, "backup set");
    if (!id || !set) throw new DriveError(400, "Invalid backup history entry.");
    return {id, set_id: set, label: event.label, kind: event.kind,
      occurred_at: new Date(Math.min(Date.now(), Date.parse(event.at))).toISOString(),
      files_checked: event.files, needs_attention: event.alert && event.kind !== "success"};
  });
  for (const event of events) {
    await db.query(`INSERT INTO drive_backup_sets(owner_id,id,device_id,device_name,label)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT (owner_id,id) DO NOTHING`,
      [device.owner_id, event.set_id, device.id, device.name, event.label]);
  }
  await db.query(`
    INSERT INTO drive_backup_events(owner_id,id,set_id,kind,occurred_at,files_checked,needs_attention)
    SELECT $1,e.id,e.set_id,e.kind,e.occurred_at,e.files_checked,e.needs_attention
    FROM jsonb_to_recordset($3::jsonb) AS e(id uuid,set_id uuid,kind text,occurred_at timestamptz,files_checked int,needs_attention boolean)
    JOIN drive_backup_sets s ON s.owner_id=$1 AND s.id=e.set_id AND s.device_id=$2
    ON CONFLICT (owner_id,id) DO NOTHING`, [device.owner_id, device.id, JSON.stringify(events)]);
  await db.query(`DELETE FROM drive_backup_events WHERE owner_id=$1 AND id IN (
    SELECT id FROM drive_backup_events WHERE owner_id=$1 ORDER BY occurred_at DESC,id DESC OFFSET 500
  )`, [device.owner_id]);
  return {ok: true};
}

export async function listBackupHistory(pool: Pool, owner: string, query: URLSearchParams) {
  const page = drivePage(query);
  const {rows} = await pool.query(`
    SELECT e.id,e.kind,e.occurred_at,e.files_checked,(e.needs_attention AND e.read_at IS NULL) AS unread,
      s.label,s.device_name,s.device_id
    FROM drive_backup_events e JOIN drive_backup_sets s ON s.owner_id=e.owner_id AND s.id=e.set_id
    WHERE e.owner_id=$1
    ORDER BY e.occurred_at DESC,e.id DESC LIMIT 26 OFFSET $2`, [owner,(page-1)*25]);
  const {rows: [count]} = await pool.query<{unread: number}>(`
    SELECT count(*)::int AS unread FROM drive_backup_events WHERE owner_id=$1 AND needs_attention AND read_at IS NULL`, [owner]);
  return {events: rows.slice(0,25), hasMore: rows.length > 25, unread: count.unread};
}

export async function markBackupAlertsRead(db: Pick<Pool, "query">, owner: string) {
  await db.query(`UPDATE drive_backup_events SET read_at=now()
    WHERE owner_id=$1 AND needs_attention AND read_at IS NULL`, [owner]);
  return {ok: true};
}

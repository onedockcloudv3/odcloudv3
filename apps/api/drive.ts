import type {Pool, PoolClient} from "pg";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Folder = {id: string; name: string; parent_id: string | null};

export class DriveError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function folderId(value: unknown, kind = "folder") {
  if (typeof value !== "string" || !uuid.test(value)) {
    throw new DriveError(400, `Choose a valid ${kind}.`);
  }
  return value.toLowerCase();
}

export async function findFolder(db: Pool | PoolClient, owner: string, id: string) {
  const {rows: [folder]} = await db.query<Folder>(
    "SELECT id, name, parent_id FROM folders WHERE owner_id = $1 AND id = $2", [owner, id],
  );
  if (!folder) throw new DriveError(404, "Folder not found.");
  return folder;
}

export function drivePage(params: URLSearchParams) {
  const page = Number(params.get("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
    throw new DriveError(400, "Choose a valid page.");
  }
  return page;
}

async function folderTrail(db: Pool | PoolClient, owner: string, id: string) {
  const {rows} = await db.query<Folder>(`
    WITH RECURSIVE trail AS (
      SELECT id, name, parent_id, ARRAY[id] AS visited
      FROM folders WHERE owner_id = $1 AND id = $2
      UNION ALL
      SELECT f.id, f.name, f.parent_id, t.visited || f.id
      FROM trail t JOIN folders f ON f.owner_id = $1 AND f.id = t.parent_id
      WHERE f.id <> ALL(t.visited)
    )
    SELECT id, name, parent_id FROM trail ORDER BY cardinality(visited) DESC`, [owner, id]);
  if (!rows.length) throw new DriveError(404, "Folder not found.");
  return rows;
}

export async function listFolders(pool: Pool, owner: string, params: URLSearchParams) {
  const id = params.has("folder") ? folderId(params.get("folder")) : null;
  const page = drivePage(params);
  const breadcrumbs = id ? await folderTrail(pool, owner, id) : [];
  const folder = breadcrumbs.at(-1) ?? null;
  const result = await pool.query<Folder>(`
    SELECT id, name, parent_id FROM folders
    WHERE owner_id = $1 AND (${id ? "parent_id = $2" : "parent_id IS NULL AND $2::uuid IS NULL"})
    ORDER BY lower(name), id LIMIT 101 OFFSET $3`, [owner, id, (page - 1) * 100]);
  return {folder, breadcrumbs, folders: result.rows.slice(0, 100), hasMore: result.rows.length > 100};
}

export async function changeFolder(
  db: PoolClient, owner: string, action: "create" | "rename" | "move", body: Record<string, unknown>,
) {
  const folder = action === "create" ? null : await findFolder(db, owner, folderId(body.id));
  const name = action === "move" && folder
    ? folder.name
    : typeof body.name === "string" ? body.name.trim().normalize("NFC") : "";
  if (action !== "move" &&
      (!name || [...name].length > 120 || /[\x00-\x1f\x7f/\\]/.test(name) || name === "." || name === "..")) {
    throw new DriveError(400, "Use 1 to 120 characters and leave out slashes and control characters.");
  }
  if (action === "move" && !Object.hasOwn(body, "parentId")) {
    throw new DriveError(400, "Choose a destination.");
  }
  const parent = action === "rename" && folder
    ? folder.parent_id
    : body.parentId == null ? null : folderId(body.parentId);
  if (action === "move" && folder?.parent_id === parent) return folder;
  if (action === "move" && parent) {
    const destination = await folderTrail(db, owner, parent);
    if (destination.some(item => item.id === folder?.id)) {
      throw new DriveError(409, "A folder cannot be moved into itself or one of its subfolders.");
    }
  }
  if (action === "create" && parent) await findFolder(db, owner, parent);

  const duplicate = await db.query(`
    SELECT 1 FROM folders WHERE owner_id = $1 AND parent_id IS NOT DISTINCT FROM $2
      AND lower(name) = lower($3) AND id IS DISTINCT FROM $4 LIMIT 1`, [owner, parent, name, folder?.id ?? null]);
  if (duplicate.rowCount) throw new DriveError(409, "A folder with that name already exists here.");

  if (folder) {
    await db.query("UPDATE folders SET name = $1, parent_id = $2 WHERE owner_id = $3 AND id = $4",
      [name, parent, owner, folder.id]);
    return {...folder, name, parent_id: parent};
  }
  const result = await db.query<Folder>(`
    INSERT INTO folders (owner_id, parent_id, name) VALUES ($1, $2, $3) RETURNING id, name, parent_id`,
  [owner, parent, name]);
  return result.rows[0];
}

type SearchHit = {
  id: string;
  kind: "file" | "folder";
  name: string;
  parent_id: string | null;
  parent_name: string | null;
};

export async function searchDrive(pool: Pool, owner: string, params: URLSearchParams, filesEnabled: boolean) {
  const page = drivePage(params);
  const term = (params.get("q") ?? "").trim().normalize("NFC");
  if ([...term].length > 200 || term.includes("\0")) {
    throw new DriveError(400, "Enter a search of 1 to 200 characters.");
  }
  const type = params.get("type") || "all";
  const extensions: Record<string, string> = {image:"[.](jpg|jpeg|png|gif|webp|svg|heic)$", audio:"[.](mp3|wav|m4a|aac|ogg|flac|opus)$", video:"[.](mp4|m4v|webm|mov|mkv|avi)$", document:"[.](pdf|docx?|txt|rtf|xlsx?|pptx?|odt|csv)$", archive:"[.](zip|rar|7z|tar|gz)$"};
  if (!["all","folder","file", ...Object.keys(extensions)].includes(type)) throw new DriveError(400, "Choose a valid file type.");
  const scope = params.get("scope") || "all";
  if (!["all","current"].includes(scope)) throw new DriveError(400, "Choose a valid folder scope.");
  const folder = scope === "current" && params.get("folder") ? folderId(params.get("folder")) : null;
  if (folder) await findFolder(pool, owner, folder);
  const days = Number(params.get("days") || 0);
  if (![0,7,30,90].includes(days)) throw new DriveError(400, "Choose a valid date range.");
  const recent = params.get("recent") === "true";
  const starred = params.get("starred") === "true";
  if (!term && type === "all" && scope === "all" && !days && !recent && !starred) throw new DriveError(400, "Enter a search or choose a filter.");
  const {rows} = await pool.query<SearchHit>(`
    SELECT hit.id, hit.kind, hit.name, hit.parent_id, parent.name AS parent_name, hit.starred
    FROM (
      SELECT id, 'folder' AS kind, name, parent_id, NULL::timestamptz AS changed, false AS starred, NULL::timestamptz AS opened FROM folders
      WHERE owner_id = $1 AND ($2 = '' OR strpos(lower(name), lower($2)) > 0)
      UNION ALL
      SELECT f.id, 'file', f.name, f.folder_id, (SELECT max(v.created_at) FROM file_versions v WHERE v.owner_id = f.owner_id AND v.file_id = f.id), f.starred, f.last_opened_at FROM files f
      WHERE $3::boolean AND f.owner_id = $1 AND f.deleted_at IS NULL
        AND ($2 = '' OR strpos(lower(f.name), lower($2)) > 0)
        AND EXISTS (SELECT 1 FROM file_versions v WHERE v.owner_id = f.owner_id AND v.file_id = f.id)
    ) hit
    LEFT JOIN folders parent ON parent.owner_id = $1 AND parent.id = hit.parent_id
    WHERE ($5 = 'all' OR ($5 = 'folder' AND hit.kind = 'folder') OR ($5 = 'file' AND hit.kind = 'file') OR (hit.kind = 'file' AND $6 <> '' AND hit.name ~* $6))
      AND ($7 = 'all' OR hit.parent_id IS NOT DISTINCT FROM $8::uuid)
      AND ($9::int = 0 OR hit.changed >= now() - make_interval(days => $9::int))
      AND (NOT $10::boolean OR (hit.kind = 'file' AND hit.opened IS NOT NULL))
      AND (NOT $11::boolean OR hit.starred)
    ORDER BY CASE WHEN $10::boolean THEN hit.opened END DESC NULLS LAST, lower(hit.name), hit.kind, hit.id LIMIT 101 OFFSET $4`, [owner, term, filesEnabled, (page - 1) * 100, type, extensions[type] || "", scope, folder, days, recent, starred]);
  return {hits: rows.slice(0, 100), hasMore: rows.length > 100};
}

export async function removeEmptyFolder(db: PoolClient, owner: string, value: unknown) {
  const id = folderId(value);
  await findFolder(db, owner, id);
  const {rows: [contents]} = await db.query<{occupied: boolean}>(`
    SELECT EXISTS (SELECT 1 FROM folders WHERE owner_id = $1 AND parent_id = $2)
      OR EXISTS (SELECT 1 FROM files WHERE owner_id = $1 AND folder_id = $2) AS occupied`, [owner, id]);
  if (contents.occupied) {
    throw new DriveError(409, "Only empty folders can be deleted. Check for subfolders, files, and files in Trash.");
  }
  await db.query("DELETE FROM folders WHERE owner_id = $1 AND id = $2", [owner, id]);
}

export async function trashFolder(db: PoolClient, owner: string, value: unknown, confirmed: boolean) {
  const id = folderId(value);
  await findFolder(db, owner, id);
  const {rows} = await db.query<{id:string}>(`
    WITH RECURSIVE tree AS (
      SELECT id FROM folders WHERE owner_id = $1 AND id = $2
      UNION
      SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id WHERE f.owner_id = $1
    ) SELECT id FROM tree`, [owner,id]);
  const ids = rows.map(row => row.id);
  const {rows:[counts]} = await db.query<{count:string}>(`SELECT count(*) FROM files WHERE owner_id = $1 AND folder_id = ANY($2::uuid[]) AND deleted_at IS NULL`, [owner,ids]);
  const count = Number(counts.count);
  if (!confirmed && (count || ids.length > 1)) throw new DriveError(409, "Folder is not empty. Confirm moving its files to Trash and removing its subfolders.");
  const snapshot=await db.query("SELECT f.id,f.name,f.parent_id,d.colour,d.thumbnail_id FROM folders f LEFT JOIN photo_folder_details d ON d.owner_id=f.owner_id AND d.folder_id=f.id WHERE f.owner_id=$1 AND f.id=ANY($2::uuid[])",[owner,ids]);
  const media=await db.query("SELECT id,folder_id FROM files WHERE owner_id=$1 AND folder_id=ANY($2::uuid[]) AND deleted_at IS NULL",[owner,ids]);
  await db.query("INSERT INTO photo_folder_trash(owner_id,id,name,snapshot) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(owner_id,id) DO UPDATE SET snapshot=excluded.snapshot,deleted_at=now()",[owner,id,snapshot.rows.find(f=>f.id===id)?.name??"Folder",JSON.stringify({folders:snapshot.rows,files:media.rows})]);
  await db.query(`UPDATE share_links SET revoked_at = now() WHERE owner_id = $1 AND revoked_at IS NULL AND file_id IN (SELECT id FROM files WHERE owner_id = $1 AND folder_id = ANY($2::uuid[]))`, [owner,ids]);
  await db.query(`UPDATE files SET deleted_at = COALESCE(deleted_at, now()), folder_id = NULL WHERE owner_id = $1 AND folder_id = ANY($2::uuid[])`, [owner,ids]);
  await db.query(`DELETE FROM folders WHERE owner_id = $1 AND id = ANY($2::uuid[])`, [owner,ids]);
  return {count, folders:ids.length};
}

export async function restorePhotoFolder(db:PoolClient,owner:string,value:unknown){
 const id=folderId(value);const {rows:[entry]}=await db.query("SELECT snapshot FROM photo_folder_trash WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);if(!entry)throw new DriveError(404,"Folder unavailable.");
 const pending=[...entry.snapshot.folders],restored=new Map<string,string>();while(pending.length){const index=pending.findIndex(f=>!pending.some(p=>p.id===f.parent_id));if(index<0)throw new DriveError(409,"Invalid folder hierarchy.");const f=pending.splice(index,1)[0];const original=f.parent_id?await db.query("SELECT id FROM folders WHERE owner_id=$1 AND id=$2",[owner,f.parent_id]):null;const parent=restored.get(f.parent_id)??original?.rows[0]?.id??null;const folder=await changeFolder(db,owner,"create",{name:f.name,parentId:parent});restored.set(f.id,folder.id);}
 for(const f of entry.snapshot.files)await db.query("UPDATE files SET folder_id=$3,deleted_at=NULL WHERE owner_id=$1 AND id=$2 AND deleted_at IS NOT NULL AND folder_id IS NULL",[owner,f.id,restored.get(f.folder_id)]);
 for(const f of entry.snapshot.folders){if(f.colour)await db.query("INSERT INTO photo_folder_details(owner_id,folder_id,colour,thumbnail_id) VALUES($1,$2,$3,(SELECT id FROM files WHERE owner_id=$1 AND id=$4 AND deleted_at IS NULL)) ON CONFLICT(owner_id,folder_id) DO UPDATE SET colour=excluded.colour,thumbnail_id=excluded.thumbnail_id",[owner,restored.get(f.id),f.colour,f.thumbnail_id??null]);} await db.query("DELETE FROM photo_folder_trash WHERE owner_id=$1 AND id=$2",[owner,id]);return {count:restored.size};
}

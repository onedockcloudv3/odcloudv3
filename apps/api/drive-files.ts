import {readEmbeddedMusicTags} from "./music-tags.ts";
import {scanUploadForMalware} from "./shield-antivirus.ts";
import {audioTypes, videoTypes, imageTypes, mediaExtensions} from "./drive-media-types.ts";
import {cleanTag,inferMusic,musicFields,repairMusic} from "./music-inference.ts";
import {enforceConfiguredAccess} from "./shared-access.ts";
import {createHash, randomUUID} from "node:crypto";
import type {IncomingMessage} from "node:http";
import type {Pool, PoolClient} from "pg";
import type {Part, Storage} from "../../packages/storage/index.ts";
import {digest, token, sealSecret, openSecret, hashPassword, checkPassword} from "./account-crypto.ts";
import {convertLegacyOffice} from "./legacy-office.ts";
import {DriveError, drivePage, findFolder, folderId} from "./drive.ts";
import {findSongDuplicate, songIdentity, isAudioFileName, type SongDuplicate} from "./song-duplicates.ts";

export const maxUploadBytes = 1024 * 1024 * 1024;
const uploadPartBytes = 8 * 1024 * 1024;
export const defaultDriveQuotaBytes = 20 * 1024 ** 3;
export type FileStorage = Pick<Storage, "upload" | "downloadUrl" | "remove" | "begin" | "complete" | "abort"> & {
  download?(key:string):Promise<Uint8Array>;
  installerUploadUrl?(key: string, bytes: number): Promise<string>;
  copyInstaller?(sourceKey: string, key: string): Promise<void>;
  copyPart?(key: string, id: string, partNumber: number, sourceKey: string, start: number, end: number): Promise<Part>;
  size?(key: string): Promise<number | undefined>;
  uploadPart(key: string, id: string, partNumber: number, body: Uint8Array): Promise<Part>;
  mediaUrl(key: string, contentType: string): Promise<string>;
};

const storedExtension = "substring(lower(f.name) FROM '[.]([a-z0-9]+)$')";
function extensionMatch(parameter: number) {
  return `latest.provider = 'r2' AND ${storedExtension} = ANY($${parameter}::text[])`;
}
function mediaFlags(audio: string, video: string, image: string) {
  return `
  COALESCE(f.deleted_at IS NULL AND (${audio}), false) AS playable,
  COALESCE(f.deleted_at IS NULL AND (${video}), false) AS video_playable,
  COALESCE(f.deleted_at IS NULL AND (${image}), false) AS image_preview,
  COALESCE(f.deleted_at IS NULL AND latest.provider = 'r2' AND ${storedExtension} = 'pdf', false) AS pdf_preview`;
}

export function uploadDetails(req: IncomingMessage) {
  if (req.headers["content-type"] !== "application/octet-stream") {
    throw new DriveError(415, "Expected a file upload.");
  }
  const length = req.headers["content-length"];
  if (typeof length !== "string" || !/^\d+$/.test(length)) {
    throw new DriveError(411, "The file size is required.");
  }
  const size = Number(length);
  if (size > maxUploadBytes) throw new DriveError(413, "Files may be up to 1 GB.");
  const query = new URLSearchParams(req.url?.split("?")[1]);
  const id = folderId(query.get("upload"), "upload ID");
  if (query.has("replace")) {
    return {size, id, replace: folderId(query.get("replace"), "file")} as const;
  }
  const encodedName = req.headers["x-zunko-file-name"];
  let name: string | undefined;
  try {
    if (typeof encodedName === "string") name = decodeURIComponent(encodedName);
  } catch {
    throw new DriveError(400, "The file name could not be decoded.");
  }
  return {
    size,
    name: fileName(name),
    id,
    parent: query.has("folder") ? folderId(query.get("folder")) : null,
  } as const;
}

function fileName(value: unknown) {
  const name = typeof value === "string" ? value.trim().normalize("NFC") : "";
  if (!name || [...name].length > 200 || /[\x00-\x1f\x7f/\\]/.test(name) || name === "." || name === "..") {
    throw new DriveError(400, "Use a file name of 1 to 200 characters without slashes or control characters.");
  }
  return name;
}

export type UploadDetails = ReturnType<typeof uploadDetails>;
export type UploadPayload = ({fingerprint: string; bytes: Uint8Array} | {fingerprint: string; key: string}) & {contentSha256?:string};

export async function readUpload(
  req: IncomingMessage, storage: Pick<FileStorage, "begin" | "uploadPart" | "complete" | "abort" | "remove"> & Pick<FileStorage, "download">,
  owner: string, details: UploadDetails,
): Promise<UploadPayload> {
  const {size} = details;
  const prefix = "replace" in details
    ? `replace:${details.replace}:`
    : JSON.stringify([details.name, details.parent, size]) + "\0";
  const hash = createHash("sha256").update(prefix);
  const contentHash=createHash("sha256");
  const bytes = Buffer.alloc(Math.min(size, uploadPartBytes));
  const key = size > uploadPartBytes ? `drive/${owner}/${randomUUID()}` : undefined;
  const uploadId = key && await storage.begin(key);
  const parts: Part[] = [];
  let offset = 0;
  let received = 0;
  try {
    for await (const chunk of req.iterator({destroyOnReturn: false})) {
      received += chunk.length;
      if (received > size) throw new DriveError(400, "The file size did not match the request.");
      hash.update(chunk);contentHash.update(chunk);
      for (let start = 0; start < chunk.length;) {
        const length = Math.min(bytes.length - offset, chunk.length - start);
        bytes.set(chunk.subarray(start, start + length), offset);
        offset += length;
        start += length;
        if (key && uploadId && offset === bytes.length) {
          parts.push(await storage.uploadPart(key, uploadId, parts.length + 1, bytes));
          offset = 0;
        }
      }
    }
    if (received !== size) throw new DriveError(400, "The upload did not finish.");
    const fingerprint = hash.digest("hex");
    const contentSha256=contentHash.digest("hex");
    if (key && uploadId) {
      if (offset) parts.push(await storage.uploadPart(key, uploadId, parts.length + 1, bytes.subarray(0, offset)));
      try {
        await storage.complete(key, uploadId, parts);
      } catch (error) {
        // Completion can succeed remotely even when its response is lost.
        await storage.remove(key).catch(() => console.error("OneDock upload cleanup failed."));
        throw error;
      }
      if(process.env.ONEDOCK_ANTIVIRUS_ENABLED==="true"){
        if(!storage.download) { await storage.remove(key).catch(()=>{}); throw new DriveError(503,"OneDock Shield Antivirus cannot inspect this upload yet. Please try again shortly."); }
        try { await scanUploadForMalware(await storage.download(key)); }
        catch(error) { await storage.remove(key).catch(()=>{}); if(error instanceof Error && error.message==="ONEDOCK_MALWARE_DETECTED") throw new DriveError(422,"OneDock Shield Antivirus detected a threat. The upload was blocked."); throw new DriveError(503,"OneDock Shield Antivirus is temporarily unavailable. The upload was blocked for your protection."); }
      }
      return {fingerprint, key, contentSha256};
    }
    if(process.env.ONEDOCK_ANTIVIRUS_ENABLED==="true"){
      try { await scanUploadForMalware(bytes.subarray(0,offset)); }
      catch(error) { if(error instanceof Error && error.message==="ONEDOCK_MALWARE_DETECTED") throw new DriveError(422,"OneDock Shield Antivirus detected a threat. The upload was blocked."); throw new DriveError(503,"OneDock Shield Antivirus is temporarily unavailable. The upload was blocked for your protection."); }
    }
    return {fingerprint, bytes, contentSha256};
  } catch (error) {
    if (key && uploadId) await storage.abort(key, uploadId).catch(() => console.error("OneDock multipart cleanup failed."));
    throw error;
  }
}

type FileRow = {id: string; name: string; bytes: string; folder_id: string | null};
const latestOrder = "v.revision DESC NULLS LAST, v.created_at DESC, v.id DESC";
function fileObjectJoin(filter = "") {
  return `JOIN LATERAL (
    SELECT o.id AS object_id, o.bytes, o.provider, o.object_key, v.id AS version_id, v.created_at AS updated_at, v.content_sha256
    FROM file_versions v
    JOIN storage_objects o ON o.owner_id = v.owner_id AND o.id = v.object_id
    WHERE v.owner_id = f.owner_id AND v.file_id = f.id ${filter}
    ORDER BY ${latestOrder} LIMIT 1
  ) latest ON true`;
}
const latestObject = fileObjectJoin();
const fileRows = `FROM files f ${latestObject} WHERE f.owner_id = $1`;

const photoTrashRows = `${fileRows} AND f.deleted_at IS NOT NULL
  AND ((${extensionMatch(2)}) OR (${extensionMatch(3)}))`;
const photoTrashExtensions = mediaExtensions.slice(1);

export async function driveBackupSources(db: PoolClient, owner: string, ids: string[]) {
  const {rows} = await db.query<{name: string; version_id: string; object_id: string; content_sha256: string | null}>(`
    SELECT f.name, latest.version_id, latest.object_id, latest.content_sha256
    ${fileRows} AND f.id = ANY($2::uuid[]) AND f.deleted_at IS NULL AND latest.provider = 'r2'`, [owner, ids]);
  return rows;
}

export async function listPhotoTrash(pool: Pool, owner: string, query: URLSearchParams) {
  const page = drivePage(query);
  const {rows} = await pool.query<{id: string; name: string; deleted_at: Date}>(`
    SELECT f.id, f.name, f.deleted_at ${photoTrashRows}
    ORDER BY f.deleted_at DESC, f.id LIMIT 101 OFFSET $4`,
  [owner, ...photoTrashExtensions, (page - 1) * 100]);
  return {files: rows.slice(0, 100), hasMore: rows.length > 100};
}

export async function photoTrashIds(db: PoolClient, owner: string, id: string | null) {
  const {rows} = await db.query<{id: string}>(`
    SELECT f.id ${photoTrashRows} AND ($4::uuid IS NULL OR f.id = $4)`,
  [owner, ...photoTrashExtensions, id]);
  if (id && !rows.length) throw new DriveError(404, "This item is no longer in Photos Trash.");
  return rows.map(row => row.id);
}

export async function restorePhotoTrash(db: PoolClient, owner: string, id: string | null) {
  const ids = await photoTrashIds(db, owner, id);
  if (!ids.length) return 0;
  const {rowCount} = await db.query(
    "UPDATE files SET deleted_at = NULL WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NOT NULL",
    [owner, ids],
  );
  return rowCount ?? 0;
}

export async function listFiles(pool: Pool, owner: string, query: URLSearchParams) {
  const audioMatch = extensionMatch(4);
  const videoMatch = extensionMatch(5);
  const imageMatch = extensionMatch(6);
  const trash = query.get("view") === "trash";
  const music = query.get("view") === "music";
  const videos = query.get("view") === "videos";
  const photos = query.get("view") === "photos";
  // Photos is an image-only library; videos are served by the dedicated Videos app.
  const kind = photos ? "image" : query.get("kind") || "all";
  const folder = !trash && !music && !videos && query.has("folder") ? folderId(query.get("folder")) : null;
  if (folder) await findFolder(pool, owner, folder);
  const page = drivePage(query);
  const pageSize = photos && query.get("pageSize") === "24" ? 24 : music || videos || photos ? 100 : 25;
  const scope = trash
    ? "f.deleted_at IS NOT NULL AND $2::uuid IS NULL"
    : photos ? `f.deleted_at IS NULL AND ($2::uuid IS NULL OR f.folder_id = $2) AND (${kind === "image" ? imageMatch : kind === "video" ? videoMatch : `(${imageMatch}) OR (${videoMatch})`})`
    : music || videos ? `f.deleted_at IS NULL AND $2::uuid IS NULL AND (${videos ? videoMatch : audioMatch})`
    : "f.deleted_at IS NULL AND f.folder_id IS NOT DISTINCT FROM $2";
  const album = photos && query.has("album") ? folderId(query.get("album"),"album") : null;
  const term = (query.get("q") || "").trim().normalize("NFC");
  if ((photos || videos || music) && (term.length > 200 || term.includes("\\0"))) throw new DriveError(400,"Invalid search.");
  const extra = photos ? ` AND ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM photo_albums a WHERE a.owner_id=f.owner_id AND a.id=$7 AND ((a.smart_rule IS NULL AND EXISTS (SELECT 1 FROM photo_album_items i WHERE i.owner_id=f.owner_id AND i.file_id=f.id AND i.album_id=a.id)) OR (a.smart_rule IS NOT NULL AND (COALESCE(a.smart_rule->>'filename','')='' OR strpos(lower(f.name),lower(a.smart_rule->>'filename'))>0) AND (a.smart_rule->>'kind'='all' OR (a.smart_rule->>'kind'='image' AND ${imageMatch}) OR (a.smart_rule->>'kind'='video' AND ${videoMatch})) AND (a.smart_rule->>'from' IS NULL OR COALESCE((SELECT m.captured_at FROM photo_metadata m WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id),latest.updated_at AT TIME ZONE 'UTC')::date >= (a.smart_rule->>'from')::date) AND (a.smart_rule->>'to' IS NULL OR COALESCE((SELECT m.captured_at FROM photo_metadata m WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id),latest.updated_at AT TIME ZONE 'UTC')::date <= (a.smart_rule->>'to')::date))))) AND (NOT EXISTS (SELECT 1 FROM photo_preferences p WHERE p.owner_id=f.owner_id AND p.restricted) OR (f.folder_id IS NULL AND EXISTS (SELECT 1 FROM photo_preferences p WHERE p.owner_id=f.owner_id AND p.include_root)) OR EXISTS (SELECT 1 FROM photo_included_folders i WHERE i.owner_id=f.owner_id AND i.folder_id=f.folder_id)) AND (NOT $8::boolean OR f.starred) AND ($9 = '' OR strpos(lower(f.name),lower($9)) > 0) AND (NOT $10::boolean OR (latest.content_sha256 IS NOT NULL AND EXISTS (SELECT 1 FROM files other JOIN LATERAL (SELECT v.content_sha256 FROM file_versions v WHERE v.owner_id=other.owner_id AND v.file_id=other.id ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1) ov ON true WHERE other.owner_id=f.owner_id AND other.id<>f.id AND other.deleted_at IS NULL AND ov.content_sha256=latest.content_sha256)))` : videos ? " AND ($7 = '' OR strpos(lower(f.name),lower($7)) > 0) AND (NOT $8::boolean OR f.starred) AND (NOT $9::boolean OR f.last_opened_at IS NOT NULL)" : music ? ` AND ($7 = '' OR strpos(lower(f.name),lower($7)) > 0 OR EXISTS (
      SELECT 1 FROM music_track_metadata m
      WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id
        AND to_tsvector('simple',coalesce(m.tags->>'title','') || ' ' || coalesce(m.tags->>'artist','') || ' ' || coalesce(m.tags->>'album','') || ' ' || coalesce(m.tags->>'albumArtist','') || ' ' || coalesce(m.tags->>'genre','') || ' ' || coalesce(m.tags->>'year',''))
          @@ plainto_tsquery('simple',$7)
    )) AND (NOT $8::boolean OR (latest.content_sha256 IS NOT NULL AND EXISTS (
      SELECT 1 FROM file_versions duplicate
      JOIN files other ON other.owner_id=duplicate.owner_id AND other.id=duplicate.file_id
      WHERE duplicate.owner_id=f.owner_id AND duplicate.file_id<>f.id
        AND other.deleted_at IS NULL AND duplicate.content_sha256=latest.content_sha256
        AND duplicate.id=(SELECT v2.id FROM file_versions v2 WHERE v2.owner_id=other.owner_id AND v2.file_id=other.id ORDER BY v2.revision DESC NULLS LAST,v2.created_at DESC,v2.id DESC LIMIT 1)
    )))` : "";
  const photoFilter=photos?query.get("photoFilter"):"";
  const sort = query.get("sort");
  const capture = "(SELECT m.captured_at FROM photo_metadata m WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id)";
  const order = videos && query.get("recent")==="true" ? "f.last_opened_at DESC NULLS LAST,f.id" : videos && sort==="newest" ? "latest.updated_at DESC,f.id" : videos && sort==="oldest" ? "latest.updated_at ASC,f.id" : photos && photoFilter==="recent" ? "(SELECT viewed_at FROM photo_library_details d WHERE d.owner_id=f.owner_id AND d.file_id=f.id) DESC NULLS LAST,f.id" : photos && sort === "capture-newest" ? `COALESCE(${capture},latest.updated_at AT TIME ZONE 'UTC') DESC,f.id`
    : photos && sort === "capture-oldest" ? `COALESCE(${capture},latest.updated_at AT TIME ZONE 'UTC') ASC,f.id`
    : sort === "newest" ? "latest.updated_at DESC, f.id"
    : sort === "oldest" ? "latest.updated_at ASC, f.id"
    : sort === "type-asc" ? "lower(regexp_replace(f.name, '^.*[.]', '')), lower(f.name), f.id"
    : sort === "type-desc" ? "lower(regexp_replace(f.name, '^.*[.]', '')) DESC, lower(f.name), f.id"
    : sort === "name-asc" ? "lower(f.name), f.id"
    : sort === "name-desc" ? "lower(f.name) DESC, f.id"
    : sort === "size-desc" ? "latest.bytes DESC, lower(f.name), f.id"
    : sort === "size-asc" ? "latest.bytes, lower(f.name), f.id"
    : trash ? "f.deleted_at DESC, f.id" : "lower(f.name), f.id";
  const {rows} = await pool.query<FileRow>(`
    SELECT f.id, f.name, f.folder_id, f.deleted_at, latest.bytes, f.starred, latest.updated_at, latest.version_id,
      ${music ? "f.last_opened_at, latest.content_sha256, COALESCE((SELECT tags FROM music_track_metadata m WHERE m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id),'{}'::jsonb) AS audio_metadata," : videos ? "f.last_opened_at," : ""}
      ${photos ? `${capture} AS captured_at, (SELECT row_to_json(m) FROM (SELECT camera_make,camera_model,latitude,longitude FROM photo_metadata WHERE owner_id=f.owner_id AND file_id=f.id AND version_id=latest.version_id) m) AS camera,` : ""}
      ${mediaFlags(audioMatch, videoMatch, imageMatch)},
      EXISTS (
        SELECT 1 FROM share_links s WHERE s.owner_id = f.owner_id AND s.file_id = f.id
          AND s.revoked_at IS NULL AND s.expires_at > now() AND s.transfer_version_id IS NULL
      ) AS shared
    ${fileRows} AND ${scope}${extra}${photos ? (query.get("hidden")==="true" ? " AND EXISTS (SELECT 1 FROM photo_hidden_files h WHERE h.owner_id=f.owner_id AND h.file_id=f.id)" : " AND NOT EXISTS (SELECT 1 FROM photo_hidden_files h WHERE h.owner_id=f.owner_id AND h.file_id=f.id)") : ""}${photos ? " AND ($11::text NOT IN ('recent','tagged') OR EXISTS (SELECT 1 FROM photo_library_details d WHERE d.owner_id=f.owner_id AND d.file_id=f.id AND (($11='recent' AND d.viewed_at IS NOT NULL) OR ($11='tagged' AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(d.tags) t WHERE strpos(lower(t),lower($12))>0 OR $12='')))))" : ""}
    ORDER BY ${order} LIMIT ${pageSize + 1} OFFSET $3`, [owner, folder, (page - 1) * pageSize, ...mediaExtensions, ...(photos ? [album,query.get("starred")==="true",term,query.get("duplicates")==="true",photoFilter??"",query.get("tag")??""] : videos ? [term,query.get("starred")==="true",query.get("recent")==="true"] : music ? [term,query.get("duplicates")==="true"] : [])]);
  return {files: rows.slice(0, pageSize), hasMore: rows.length > pageSize};
}

export async function searchFileMedia(pool: Pool | PoolClient, owner: string, ids: string[]) {
  if (!ids.length) return new Map();
  const {rows} = await pool.query<{id: string; playable: boolean; video_playable: boolean; image_preview: boolean; pdf_preview: boolean}>(`
    SELECT f.id, ${mediaFlags(extensionMatch(3), extensionMatch(4), extensionMatch(5))} ${fileRows}
    AND f.id = ANY($2::uuid[]) AND f.deleted_at IS NULL`, [owner, ids, ...mediaExtensions]);
  return new Map(rows.map(({id, ...flags}) => [id, flags]));
}

export async function downloadFile(pool: Pool, storage: FileStorage, owner: string, query: URLSearchParams) {
  const id = folderId(query.get("id"));
  if (query.has("version")) {
    const versionId = folderId(query.get("version"), "version");
    const version = await findVersion(pool, owner, id, versionId);
    await enforceConfiguredAccess(pool, owner, "transfer.bytes", Number(version.bytes));
    return storage.downloadUrl(version.object_key, version.name);
  }
  const {rows: [file]} = await pool.query<{name: string; object_key: string; bytes:string}>(`
    SELECT f.name, latest.object_key, latest.bytes ${fileRows} AND f.id = $2 AND f.deleted_at IS NULL AND latest.provider = 'r2'`, [owner, id]);
  if (!file) throw new DriveError(404, "File not found.");
  await enforceConfiguredAccess(pool, owner, "transfer.bytes", Number(file.bytes));
  const url = await storage.downloadUrl(file.object_key, file.name);
  await pool.query("UPDATE files SET last_opened_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL",[owner,id]);
  return url;
}

export async function mediaContentType(pool: Pool, owner: string, query: URLSearchParams, kind: "audio" | "video" | "image" | "pdf") {
  const id = folderId(query.get("id"), "file");
  const {rows: [file]} = await pool.query<{name: string}>("SELECT name FROM files WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL", [owner, id]);
  if (!file) throw new DriveError(404, "Media file not found.");
  const extension = /[.]([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
  const types = kind === "image" ? imageTypes : kind === "video" ? videoTypes : audioTypes;
  const contentType = kind === "pdf" ? (extension === "pdf" && "application/pdf") : extension && types.get(extension);
  if (!contentType) throw new DriveError(415, "This file type cannot be previewed.");
  return contentType;
}
export async function openFileMedia(
  pool: Pool, storage: FileStorage, owner: string, query: URLSearchParams, kind: "audio" | "video" | "image" | "pdf",
) {
  const id = folderId(query.get("id"), "file");
  const {rows: [track]} = await pool.query<{name: string; object_key: string}>(`
    SELECT f.name, latest.object_key ${fileRows}
    AND f.id = $2 AND f.deleted_at IS NULL AND latest.provider = 'r2'`, [owner, id]);
  if (!track) throw new DriveError(404, "Media file not found.");
  const extension = /[.]([a-z0-9]+)$/i.exec(track.name)?.[1].toLowerCase();
  const types = kind === "image" ? imageTypes : kind === "video" ? videoTypes : audioTypes;
  const contentType = kind === "pdf" ? (extension === "pdf" && "application/pdf") : extension && types.get(extension);
  if (!contentType) throw new DriveError(415, "This file type cannot be previewed.");
  const url = await storage.mediaUrl(track.object_key, contentType);
  if (query.get("opened") === "true") await pool.query("UPDATE files SET last_opened_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL",[owner,id]);
  return url;
}

export async function saveFile(
  db: PoolClient, storage: FileStorage, owner: string,
  details: UploadDetails, payload: UploadPayload, staged: {key?: string},
) {
  if ("replace" in details && details.replace) {
    return replaceFile(db, storage, owner, details.replace, details.id, details.size, payload, staged);
  }
  const {id, name, parent, size} = details;
  const {fingerprint} = payload;
  const {rows: [existing]} = await db.query<FileRow & {upload_fingerprint: string | null}>(`
    SELECT f.id, f.name, f.folder_id, latest.bytes, f.upload_fingerprint ${fileRows} AND f.id = $2`,
  [owner, id]);
  if (existing) {
    const {upload_fingerprint: original, ...file} = existing;
    // Older uploads have only their current metadata available for retry comparison.
    const matches = original === null
      ? file.name === name && file.folder_id === parent && Number(file.bytes) === size
      : original === fingerprint;
    if (!matches) throw new DriveError(409, "This upload ID already belongs to another file.");
    return {file, created: false};
  }
  if (parent) await findFolder(db, owner, parent);

  await reserveQuota(db, owner, size);
  const file = await db.query<FileRow>(`
    INSERT INTO files (id, owner_id, folder_id, name, upload_fingerprint) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (id) DO NOTHING RETURNING id, name, folder_id, $6::bigint AS bytes`, [id, owner, parent, name, fingerprint, size]);
  if (!file.rowCount) throw new DriveError(409, "This upload ID is unavailable.");
  const object = await storeVersionObject(db, owner, size, "key" in payload ? payload.key : undefined);
  const versionId = await appendVersion(db, owner, id, object.id);
  if(payload.contentSha256)await db.query("UPDATE file_versions SET content_sha256=$3 WHERE owner_id=$1 AND id=$2",[owner,versionId,payload.contentSha256]);
  // Keep the object if the database commit outcome is unknown.
  staged.key = object.key;
  if ("bytes" in payload) await storage.upload(object.key, payload.bytes);
  return {file: {...file.rows[0], version_id: versionId}, created: true};
}

export async function checkUploadQuota(db: PoolClient, owner: string, size: number) {
  const usage = await storageUsage(db, owner);
  if (Number(usage.used_bytes) + size > Number(usage.limit_bytes)) throw new DriveError(409, "This upload would exceed your storage limit.");
}

export async function reserveQuota(db: PoolClient, owner: string, size: number) {
  await db.query(`
    INSERT INTO storage_quotas (owner_id, limit_bytes, used_bytes)
    SELECT $1, $2, COALESCE(sum(bytes), 0) FROM storage_objects WHERE owner_id = $1
    ON CONFLICT (owner_id) DO NOTHING`, [owner, defaultDriveQuotaBytes]);
  // Serialize reservations per account, then reconcile the counter against the
  // authoritative object ledger before applying this reservation.
  await db.query("SELECT owner_id FROM storage_quotas WHERE owner_id = $1 FOR UPDATE", [owner]);
  await db.query(`
    UPDATE storage_quotas
    SET used_bytes = COALESCE((SELECT sum(bytes) FROM storage_objects WHERE owner_id = $1), 0)
      + COALESCE((SELECT sum(bytes) FROM music_artwork_objects WHERE owner_id = $1), 0)
    WHERE owner_id = $1`, [owner]);
  const quota = await db.query(`
    UPDATE storage_quotas SET used_bytes = used_bytes + $2
    WHERE owner_id = $1 AND used_bytes + $2 <= COALESCE(override_limit_bytes, GREATEST(limit_bytes,COALESCE((SELECT max(storage_bytes) FROM (SELECT p.storage_bytes FROM central_bundle_subscriptions b JOIN central_subscription_plans p ON p.service='bundle' AND p.plan_key=b.plan_key WHERE b.owner_id=$1 AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()) UNION ALL SELECT p.storage_bytes FROM central_subscription_plans p WHERE p.service='bundle' AND p.plan_key='premium' AND EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.kind IN ('family','business') AND g.status='active' AND g.valid_until>now() AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit)))) family_quota),0))) + COALESCE(bonus_bytes,0)`, [owner, size]);
  if (!quota.rowCount) throw new DriveError(409, "This upload would exceed your storage limit.");
}

export async function storeVersionObject(db: PoolClient, owner: string, size: number, key = `drive/${owner}/${randomUUID()}`) {
  const {rows: [object]} = await db.query<{id: string}>(`
    INSERT INTO storage_objects (owner_id, provider, object_key, bytes) VALUES ($1, 'r2', $2, $3) RETURNING id`,
  [owner, key, size]);
  return {id: object.id, key};
}

async function appendVersion(db: PoolClient, owner: string, fileId: string, objectId: string,
  requestId?: string, fingerprint?: string) {
  const {rows: [version]} = await db.query<{id: string}>(`
    INSERT INTO file_versions (owner_id, file_id, object_id, request_id, request_fingerprint)
    VALUES ($1, $2, $3, $4, $5) RETURNING id`,
  [owner, fileId, objectId, requestId ?? null, fingerprint ?? null]);
  return version.id;
}

const versionRows = `
  FROM file_versions v
  JOIN files f ON f.owner_id = v.owner_id AND f.id = v.file_id
  JOIN storage_objects o ON o.owner_id = v.owner_id AND o.id = v.object_id
  WHERE v.owner_id = $1 AND v.file_id = $2 AND f.deleted_at IS NULL AND o.provider = 'r2'`;

async function findVersion(db: Pool | PoolClient, owner: string, id: string, versionId: string) {
  const {rows: [version]} = await db.query<{name: string; object_id: string; object_key: string; bytes:string}>(`
    SELECT f.name, v.object_id, o.object_key, o.bytes ${versionRows} AND v.id = $3`, [owner, id, versionId]);
  if (!version) throw new DriveError(404, "File version not found.");
  return version;
}

async function currentFile(db: Pool | PoolClient, owner: string, id: string) {
  const {rows: [file]} = await db.query<FileRow & {version_id: string}>(`
    SELECT f.id, f.name, f.folder_id, latest.bytes, latest.version_id ${fileRows}
    AND f.id = $2 AND f.deleted_at IS NULL AND latest.provider = 'r2'`, [owner, id]);
  if (!file) throw new DriveError(404, "File not found.");
  return file;
}

export async function listVersions(pool: Pool, owner: string, query: URLSearchParams) {
  const id = folderId(query.get("id"), "file");
  const page = drivePage(query);
  const {rows: versions} = await pool.query<{id: string; created_at: Date; bytes: string; current: boolean}>(`
    SELECT v.id, v.created_at, o.bytes, row_number() OVER (ORDER BY ${latestOrder}) = 1 AS current
    ${versionRows} ORDER BY ${latestOrder} LIMIT 101 OFFSET $3`, [owner, id, (page - 1) * 100]);
  if (versions.length === 0) await currentFile(pool, owner, id);
  return {versions: versions.slice(0, 100), hasMore: versions.length > 100};
}

async function findVersionRequest(db: PoolClient, owner: string, requestId: string, fingerprint: string) {
  const {rows: [existing]} = await db.query<{id: string; request_fingerprint: string}>(`
    SELECT id, request_fingerprint FROM file_versions WHERE owner_id = $1 AND request_id = $2`, [owner, requestId]);
  if (!existing) return null;
  if (existing.request_fingerprint !== fingerprint) {
    throw new DriveError(409, "This request ID already belongs to another file operation.");
  }
  return existing.id;
}

async function replaceFile(db: PoolClient, storage: FileStorage, owner: string, id: string, requestId: string,
  size: number, payload: UploadPayload, staged: {key?: string}) {
  const file = await currentFile(db, owner, id);
  const {fingerprint} = payload;
  if (await findVersionRequest(db, owner, requestId, fingerprint)) return {file, created: false};

  await reserveQuota(db, owner, size);
  const object = await storeVersionObject(db, owner, size, "key" in payload ? payload.key : undefined);
  const versionId = await appendVersion(db, owner, id, object.id, requestId, fingerprint);
  staged.key = object.key;
  if ("bytes" in payload) await storage.upload(object.key, payload.bytes);
  return {file: {...file, bytes: String(size), version_id: versionId}, created: true};
}

export async function restoreVersion(db: PoolClient, owner: string, body: Record<string, unknown>) {
  const id = folderId(body.id, "file");
  const versionId = folderId(body.versionId, "version");
  const requestId = folderId(body.requestId, "request ID");
  const source = await findVersion(db, owner, id, versionId);
  const fingerprint = digest(`restore:${id}:${versionId}`);
  const existing = await findVersionRequest(db, owner, requestId, fingerprint);
  return {versionId: existing ?? await appendVersion(db, owner, id, source.object_id, requestId, fingerprint)};
}

export async function storageUsage(pool: Pick<Pool, "query">, owner: string) {
  const {rows: [usage]} = await pool.query<{used_bytes: string; limit_bytes: string}>(`
    SELECT
      (COALESCE((SELECT sum(bytes) FROM storage_objects WHERE owner_id = $1), 0)
        + COALESCE((SELECT sum(bytes) FROM music_artwork_objects WHERE owner_id = $1), 0))::bigint AS used_bytes,
      COALESCE(q.override_limit_bytes, GREATEST(COALESCE(q.limit_bytes,$2),COALESCE((SELECT max(storage_bytes) FROM (SELECT p.storage_bytes FROM central_bundle_subscriptions b JOIN central_subscription_plans p ON p.service='bundle' AND p.plan_key=b.plan_key WHERE b.owner_id=$1 AND b.status IN ('active','trialing') AND (b.valid_until IS NULL OR b.valid_until>now()) UNION ALL SELECT p.storage_bytes FROM central_subscription_plans p WHERE p.service='bundle' AND p.plan_key='premium' AND EXISTS(SELECT 1 FROM central_subscription_groups g WHERE g.kind IN ('family','business') AND g.status='active' AND g.valid_until>now() AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit)))) family_quota),0))) + COALESCE(q.bonus_bytes,0)::bigint AS limit_bytes
    FROM users u LEFT JOIN storage_quotas q ON q.owner_id = u.id
    WHERE u.id = $1`, [owner, defaultDriveQuotaBytes]);
  return usage;
}

export type FileAction = "rename-file" | "trash-file" | "restore-file" | "move-file";

export async function manageFile(db: PoolClient, owner: string, action: FileAction, body: Record<string, unknown>) {
  const id = folderId(body.id, "file");
  const values: (string | null)[] = [owner, id];
  let change: string;
  let filter = "";
  if (action === "rename-file") {
    values.push(fileName(body.name));
    change = "name = $3";
    filter = "AND deleted_at IS NULL";
  } else if (action === "move-file") {
    if (!Object.hasOwn(body, "parentId")) throw new DriveError(400, "Choose a destination.");
    const parent = body.parentId == null ? null : folderId(body.parentId);
    if (parent) await findFolder(db, owner, parent);
    if (Object.hasOwn(body,"expectedParentId") || body.preventDuplicate === true) {
      const {rows:[source]} = await db.query("SELECT name,folder_id FROM files WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE",[owner,id]);
      if (!source) throw new DriveError(404,"File not found.");
      if (Object.hasOwn(body,"expectedParentId") && source.folder_id !== (body.expectedParentId ?? null)) throw new DriveError(409,"File location changed.");
      if (body.preventDuplicate === true) {
        const conflict = await db.query("SELECT id FROM files WHERE owner_id=$1 AND folder_id IS NOT DISTINCT FROM $2::uuid AND lower(name)=lower($3) AND id<>$4 AND deleted_at IS NULL LIMIT 1",[owner,parent,source.name,id]);
        if (conflict.rowCount) throw new DriveError(409,"Destination already contains a file with this name.");
      }
    }
    values.push(parent);
    change = "folder_id = $3";
    filter = "AND deleted_at IS NULL";
  } else {
    change = action === "trash-file" ? "deleted_at = COALESCE(deleted_at, now())" : "deleted_at = NULL";
  }
  const {rows: [file]} = await db.query(`
    UPDATE files SET ${change} WHERE owner_id = $1 AND id = $2 ${filter}
    RETURNING id, name, folder_id, deleted_at`, values);
  if (!file) throw new DriveError(404, "File not found.");
  if (action === "trash-file") await revokeFileLinks(db, owner, [id]);
  return file;
}


export async function moveFiles(db: PoolClient, owner: string, body: Record<string, unknown>) {
  if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100) {
    throw new DriveError(400, "Select between 1 and 100 files.");
  }
  if (!Object.hasOwn(body, "parentId")) throw new DriveError(400, "Choose a destination.");
  const ids = [...new Set(body.ids.map(id => folderId(id, "file")))];
  const parent = body.parentId == null ? null : folderId(body.parentId);
  if (parent) await findFolder(db, owner, parent);
  const {rowCount} = await db.query(`
    UPDATE files SET folder_id = $3
    WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL`, [owner, ids, parent]);
  if (rowCount !== ids.length) throw new DriveError(404, "One or more files were not found.");
  return {count: rowCount};
}

export async function manageFiles(db: PoolClient, owner: string, selection: unknown, trash: boolean) {
  if (!Array.isArray(selection) || !selection.length || selection.length > 100) {
    throw new DriveError(400, "Select between 1 and 100 files.");
  }
  const ids = [...new Set(selection.map(id => folderId(id, "file")))];
  const change = trash ? "COALESCE(deleted_at, now())" : "NULL";
  const {rowCount} = await db.query(`
    UPDATE files SET deleted_at = ${change} WHERE owner_id = $1 AND id = ANY($2::uuid[])`, [owner, ids]);
  if (rowCount !== ids.length) throw new DriveError(404, "One or more files were not found.");
  if (trash) await revokeFileLinks(db, owner, ids);
  return {count: rowCount};
}

async function revokeFileLinks(db: PoolClient, owner: string, fileIds: string[], sharedOnly = false) {
  await db.query(`
    UPDATE share_links SET revoked_at = now()
    WHERE owner_id = $1 AND file_id = ANY($2::uuid[]) AND revoked_at IS NULL
      AND (NOT $3::boolean OR transfer_version_id IS NULL)`, [owner, fileIds, sharedOnly]);
}

export async function changeSharing(db: PoolClient, owner: string, id: unknown, enable: boolean, key?: Buffer, options: Record<string,unknown> = {}, transfer = false) {
  const fileId = folderId(id);
  const {rows: [file]} = await db.query<{version_id: string;bytes:string}>(`
    SELECT latest.version_id,latest.bytes ${fileRows} AND f.id = $2 AND f.deleted_at IS NULL AND latest.provider = 'r2'`,
  [owner, fileId]);
  if (!file) throw new DriveError(404, "File not found.");

  if (!transfer) await revokeFileLinks(db, owner, [fileId], true);
  if (!enable) return null;
  const hours = options.hours ?? 24;
  const limit = options.downloadLimit ?? null;
  const password = options.password ?? "";
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > 720) throw new DriveError(400,"Expiry must be 1–720 hours.");
  if (limit !== null && (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100000)) throw new DriveError(400,"Invalid download limit.");
  if (typeof password !== "string" || password.length > 128 || (password.length > 0 && password.length < 8)) throw new DriveError(400,"Use a password of 8–128 characters.");
  const passwordHash = password ? await hashPassword(password) : null;
  const value = token();
  const {rows: [link]} = await db.query<{id: string; expires_at: Date}>(`
    INSERT INTO share_links (owner_id, file_id, token_hash, expires_at, encrypted_token, password_hash, download_limit, transfer_version_id)
    VALUES ($1, $2, $3, now() + make_interval(hours => $5::int), $4, $6, $7, $8) RETURNING id, expires_at`,
    [owner, fileId, digest(value), key ? sealSecret(Buffer.from(value), key, owner + ":share:" + fileId) : null, hours, passwordHash, limit, transfer ? file.version_id : null]);
  return {id: link.id, value, expiresAt: link.expires_at};
}


export async function sharedFileDetails(pool: Pool, value: string) {
  const {rows: [file]} = await pool.query<{
    name:string; bytes:string; expires_at:Date; password_protected:boolean;
    download_count:number; download_limit:number|null;
  }>(`
    SELECT f.name, latest.bytes, s.expires_at, (s.password_hash IS NOT NULL) AS password_protected,
      s.download_count, s.download_limit
    FROM share_links s
    JOIN users owner ON owner.id=s.owner_id AND owner.suspended_at IS NULL
    JOIN files f ON f.owner_id=s.owner_id AND f.id=s.file_id
    ${fileObjectJoin("AND (s.transfer_version_id IS NULL OR v.id = s.transfer_version_id)")}
    WHERE s.token_hash=$1 AND s.expires_at>now() AND s.revoked_at IS NULL
      AND f.deleted_at IS NULL AND latest.provider='r2'
      AND (s.transfer_version_id IS NULL OR NOT EXISTS (SELECT 1 FROM feature_flags WHERE key='maintenance:transfer' AND enabled))
      AND (s.download_limit IS NULL OR s.download_count<s.download_limit)
  `,[digest(value)]);
  if(!file)throw new DriveError(404,"This share link is invalid or has expired.");
  return {
    name:file.name, bytes:Number(file.bytes), expiresAt:file.expires_at,
    passwordProtected:file.password_protected,
    downloadsRemaining:file.download_limit===null?null:Math.max(0,file.download_limit-file.download_count),
  };
}

export async function downloadSharedFile(pool: Pool, storage: FileStorage, value: string, password = "") {
  const {rows: [file]} = await pool.query<{name: string; object_key: string; bytes:string; owner_id:string; password_hash: string|null}>(`
    SELECT f.name, latest.object_key, latest.bytes, s.owner_id, s.password_hash
    FROM share_links s
    JOIN users owner ON owner.id=s.owner_id AND owner.suspended_at IS NULL
    JOIN files f ON f.owner_id = s.owner_id AND f.id = s.file_id
    ${fileObjectJoin("AND (s.transfer_version_id IS NULL OR v.id = s.transfer_version_id)")}
    WHERE s.token_hash = $1 AND s.expires_at > now() AND s.revoked_at IS NULL
      AND f.deleted_at IS NULL AND latest.provider = 'r2'
      AND (s.transfer_version_id IS NULL OR NOT EXISTS (SELECT 1 FROM feature_flags WHERE key='maintenance:transfer' AND enabled))
      AND (s.download_limit IS NULL OR s.download_count < s.download_limit)`, [digest(value)]);
  if (!file) throw new DriveError(404, "This share link is invalid or has expired.");
  if (file.password_hash && !(await checkPassword(password, file.password_hash))) throw new DriveError(403,"Password required or incorrect.");
  const url = await storage.downloadUrl(file.object_key, file.name);
  await enforceConfiguredAccess(pool, file.owner_id, "transfer.bytes", Number(file.bytes));
  const claimed = await pool.query(`
    UPDATE share_links SET download_count = download_count + 1
    WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
      AND (download_limit IS NULL OR download_count < download_limit)
      AND EXISTS (SELECT 1 FROM users WHERE id = share_links.owner_id AND suspended_at IS NULL)
      AND EXISTS (SELECT 1 FROM files f WHERE f.id = share_links.file_id AND f.owner_id = share_links.owner_id AND f.deleted_at IS NULL)
      AND (transfer_version_id IS NULL OR NOT EXISTS (SELECT 1 FROM feature_flags WHERE key = 'maintenance:transfer' AND enabled))`,
  [digest(value)]);
  if (!claimed.rowCount) throw new DriveError(404,"This link has expired, been revoked or reached its download limit.");
  return url;
}

export async function playablePlaylistFiles(
  db: Pool | PoolClient, owner: string, ids: string[], kind: "audio" | "video",
) {
  const types = kind === "audio" ? audioTypes : videoTypes;
  const {rows} = await db.query<{id: string; name: string}>(`
    SELECT f.id, f.name ${fileRows}
    AND f.id = ANY($2::uuid[]) AND f.deleted_at IS NULL AND latest.provider = 'r2'
    AND ${storedExtension} = ANY($3::text[])`, [owner, ids, [...types.keys()]]);
  return new Map(rows.map(file => [file.id, file]));
}

export async function listSharedLinks(pool: Pool, owner: string, query: URLSearchParams, key: Buffer, origin: string, transfers = false) {
  const page = drivePage(query);
  const {rows} = await pool.query<{id: string; transfer_id?: string; name: string; folder_id: string | null; folder_name: string | null; expires_at: Date; encrypted_token: string | null; token_hash: string}>(`
    SELECT f.id, ${transfers ? "s.id AS transfer_id," : ""} f.name, f.folder_id, p.name AS folder_name, s.expires_at, s.encrypted_token, s.token_hash, s.download_count, s.download_limit, (s.password_hash IS NOT NULL) AS password_protected
    FROM share_links s JOIN files f ON f.owner_id = s.owner_id AND f.id = s.file_id
    LEFT JOIN folders p ON p.owner_id = f.owner_id AND p.id = f.folder_id
    WHERE s.owner_id = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND f.deleted_at IS NULL
      AND (s.transfer_version_id IS NOT NULL) = $3
    ORDER BY s.expires_at, f.id, s.id LIMIT 101 OFFSET $2`, [owner, (page - 1) * 100, transfers]);
  return {links: rows.slice(0,100).map(({encrypted_token, token_hash, ...row}) => {
    let url: string | null = null;
    if (encrypted_token) {
      try {
        const value = openSecret(encrypted_token, key, owner + ":share:" + row.id).toString();
        if (digest(value) === token_hash) url = origin + "/share#" + value;
      } catch { /* Old or unreadable tokens must be replaced, not exposed. */ }
    }
    return {...row, url};
  }), hasMore: rows.length > 100};
}

export async function revokeTransfer(db: PoolClient, owner: string, value: unknown) {
  const id = folderId(value, "transfer");
  const {rowCount} = await db.query(`
    UPDATE share_links SET revoked_at = now()
    WHERE owner_id = $1 AND id = $2 AND transfer_version_id IS NOT NULL AND revoked_at IS NULL`, [owner, id]);
  if (!rowCount) throw new DriveError(404, "Transfer link not found.");
  return {ok: true};
}

export async function readOfficeSource(pool:Pool,storage:FileStorage,owner:string,query:URLSearchParams){
 const id=folderId(query.get("id"),"file");
 const {rows:[file]}=await pool.query<{name:string;object_key:string;bytes:string}>(`SELECT f.name,latest.object_key,latest.bytes ${fileRows} AND f.id=$2 AND f.deleted_at IS NULL AND latest.provider='r2'`,[owner,id]);
 if(!file)throw new DriveError(404,"File not found.");
 if(!/\.(txt|csv)$/i.test(file.name))throw new DriveError(415,"Only text and CSV import are currently supported.");
 if(Number(file.bytes)>131072)throw new DriveError(413,"Choose a file up to 128 KB.");
 const response=await fetch(await storage.mediaUrl(file.object_key,"text/plain"),{signal:AbortSignal.timeout(15000),redirect:"error"});
 if(!response.ok||!response.body)throw new DriveError(502,"Unable to read file.");
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>131072)throw new DriveError(413,"File too large.");chunks.push(value);}}finally{await reader.cancel();}
 return {name:file.name,text:Buffer.concat(chunks).toString("utf8")};
}

const officePreviewLimit = 5_000_000;

export async function readOfficePreview(pool: Pool, storage: FileStorage, owner: string, query: URLSearchParams) {
  const id = folderId(query.get("id"), "file");
  const {rows: [file]} = await pool.query<{name: string; object_key: string; bytes: string}>(`
    SELECT f.name, latest.object_key, latest.bytes ${fileRows}
    AND f.id = $2 AND f.deleted_at IS NULL AND latest.provider = 'r2'`, [owner, id]);
  if (!file) throw new DriveError(404, "File not found.");
  if (!/\.(docx?|xlsx?|pptx?)$/i.test(file.name)) throw new DriveError(415, "This file type cannot be opened in Office.");
  const expectedBytes = Number(file.bytes);
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0 || expectedBytes > officePreviewLimit) {
    throw new DriveError(413, "Choose an Office file under 5 MB.");
  }

  const url = await storage.downloadUrl(file.object_key, file.name);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const response = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(15000)});
    if (!response.ok || !response.body) throw new Error("Storage read failed");
    const reader = response.body.getReader();
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > expectedBytes) throw new Error("Storage size mismatch");
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    if (size !== expectedBytes) throw new Error("Storage size mismatch");
  } catch {
    throw new DriveError(502, "Unable to read the Office file from storage.");
  }
  return convertLegacyOffice(file.name, Buffer.concat(chunks, size));
}

export async function copyPhotoFiles(db:PoolClient,owner:string,body:Record<string,unknown>){return copyDriveFiles(db,owner,body,true);}
export async function copyDriveFiles(db:PoolClient,owner:string,body:Record<string,unknown>,mediaOnly=false){
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)throw new DriveError(400,"Select 1–100 files.");
 if(!Object.hasOwn(body,"parentId"))throw new DriveError(400,"Choose a destination.");
 const ids=[...new Set(body.ids.map(id=>folderId(id,"file")))],parent=body.parentId==null?null:folderId(body.parentId);
 if(parent)await findFolder(db,owner,parent);
 if(mediaOnly){const flags=await searchFileMedia(db,owner,ids);
 if(ids.some(id=>!flags.get(id)?.image_preview&&!flags.get(id)?.video_playable))throw new DriveError(404,"Media unavailable.");}
 const sources=await driveBackupSources(db,owner,ids);
 if(sources.length!==ids.length)throw new DriveError(404,"One or more files are unavailable.");
 for(const source of sources){const id=randomUUID();await db.query("INSERT INTO files(id,owner_id,folder_id,name) VALUES($1,$2,$3,$4)",[id,owner,parent,source.name]);const version=await appendVersion(db,owner,id,source.object_id);await db.query("UPDATE file_versions SET content_sha256=$3 WHERE owner_id=$1 AND id=$2",[owner,version,source.content_sha256]);}
 return {count:sources.length};
}
export async function photoZipSources(pool:Pool,owner:string,ids:string[]){
 const flags=await searchFileMedia(pool,owner,ids);if(ids.some(id=>!flags.get(id)?.image_preview&&!flags.get(id)?.video_playable))throw new DriveError(404,"Media unavailable.");
 const {rows}=await pool.query<{id:string;name:string;object_key:string;bytes:string}>(`SELECT f.id,f.name,latest.object_key,latest.bytes ${fileRows} AND f.id=ANY($2::uuid[]) AND f.deleted_at IS NULL AND latest.provider='r2'`,[owner,ids]);if(rows.length!==ids.length)throw new DriveError(404,"Media unavailable.");return rows;
}

// Pin the published version so replacing a private Drive file cannot publish new audio.
const flowRows = `FROM flow_uploads p JOIN file_versions v ON v.id=p.version_id
  JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id
  JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id
  WHERE f.deleted_at IS NULL AND o.provider='r2'`;

const flowColumns = `p.version_id AS id,p.title AS name,p.album,p.artist,p.genre,
  p.album_artist AS "albumArtist",p.track,p.disc,p.release_year AS year,p.metadata_revision AS revision`;

export async function flowCatalogue(pool: Pool) {
  return (await pool.query(`SELECT ${flowColumns}
    ${flowRows} ORDER BY p.published_at DESC,p.version_id`)).rows;
}

async function scanAudio(storage:FileStorage, objectKey:string, type:string) {
  const url=await storage.mediaUrl(objectKey,type);
  return readEmbeddedMusicTags(url);
}

export async function inspectSong(pool:Pool,storage:FileStorage,owner:string,id:string,version:string) {
  const file=await findVersion(pool,owner,id,version);
  const type=audioTypes.get(/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() || "");
  if(!type)throw new DriveError(415,"Choose an audio file.");
  return {name:file.name,embedded:await scanAudio(storage,file.object_key,type)};
}

export async function updateFlow(pool:Pool,storage:FileStorage,body:Record<string,unknown>) {
  const version=folderId(body.version,"version");
  const {rows:[row]}=await pool.query(`SELECT ${flowColumns},p.manual_fields,
    f.name AS filename,o.object_key,p.media_type ${flowRows} AND p.version_id=$1`,[version]);
  if(!row) throw new DriveError(404,"Track unavailable.");
  if(row.revision!==body.revision) throw new DriveError(409,"This song changed. Refresh before editing.");
  const current={...row,title:row.name};
  const locked=new Set<string>(row.manual_fields);
  const tags=Object.fromEntries(musicFields.map(k=>[k,cleanTag(current[k])]));
  if(body.action==="edit"){
    for(const key of musicFields){
      if(!(key in body)) continue;
      if(typeof body[key]!=="string")throw new DriveError(400,"Invalid song details.");
      const value=cleanTag(body[key]);
      if(value!==tags[key]){
        tags[key]=value;
        if(value) locked.add(key); else locked.delete(key);
      }
    }
    if(!tags.title)throw new DriveError(400,"Enter a song title.");
  }else{
    const embedded=await scanAudio(storage,row.object_key,row.media_type);
    if(body.action==="suggest")return {tags:inferMusic(row.filename,embedded)};
    Object.assign(tags,repairMusic(row.filename,current,embedded,[...locked]));
  }
  if(musicFields.every(k=>tags[k]===current[k]))return {changed:false};
  const result=await pool.query(`UPDATE flow_uploads SET title=$2,artist=$3,album=$4,genre=$5,
    album_artist=$6,track=$7,disc=$8,release_year=$9,manual_fields=$10,metadata_revision=metadata_revision+1
    WHERE version_id=$1 AND metadata_revision=$11`,
    [version,...musicFields.map(k=>tags[k]),[...locked],row.revision]);
  if(!result.rowCount)throw new DriveError(409,"This song changed. Refresh before editing.");
  return {changed:true};
}

export async function flowStream(pool: Pool, storage: FileStorage, id: string) {
  const {rows:[track]}=await pool.query(`SELECT o.object_key,p.media_type ${flowRows} AND p.version_id=$1`,[id]);
  if (!track) throw new DriveError(404,"Track unavailable.");
  return storage.mediaUrl(track.object_key,track.media_type);
}

export async function publishFlow(pool: Pool, owner: string, body: Record<string,unknown>, storage: FileStorage) {
  const version=folderId(body.version,"version");
  if(body.remove===true){
    await pool.query("DELETE FROM flow_uploads WHERE version_id=$1",[version]);
    return;
  }
  const file=await findVersion(pool,owner,folderId(body.id,"file"),version);
  const type=audioTypes.get(/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() || "");
  if(!type) throw new DriveError(415,"Choose a supported audio file.");
  const embedded=await scanAudio(storage,file.object_key,type).catch(()=>({}));
  const tags=inferMusic(file.name,embedded,cleanTag(body.folder));
  if(!tags.disc)tags.disc=cleanTag(body.folderDisc);
  if(!tags.genre)tags.genre=cleanTag(body.folderGenre);
  if(!tags.artist)tags.artist=cleanTag(body.folderArtist);
  if(!tags.albumArtist)tags.albumArtist=cleanTag(body.folderArtist);
  const manual=musicFields.filter(k=>cleanTag(body[k]));
  for(const k of manual) tags[k]=cleanTag(body[k]);
  const {rows:[stored]}=await pool.query<{content_sha256:string|null;bytes:string}>("SELECT v.content_sha256,o.bytes FROM file_versions v JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id WHERE v.id=$1",[version]);
  const duplicate=await findSongDuplicate(pool,owner,songIdentity(file.name,Number(stored?.bytes??file.bytes),stored?.content_sha256,{title:tags.title,artist:tags.artist}),{ignoreVersionId:version});
  if(duplicate?.duplicateOf==="flow") return {...duplicate, reason:"Skipped: this song is already in Flow ("+(duplicate.existing.name)+")."};
  await pool.query(`INSERT INTO flow_uploads(version_id,title,artist,album,genre,album_artist,track,disc,release_year,manual_fields,media_type)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (version_id) DO NOTHING`,
    [version,...musicFields.map(k=>tags[k]),manual,type]);
  return {ok:true};
}

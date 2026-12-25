import {createHash} from "node:crypto";
import type {Pool, PoolClient} from "pg";
import {audioTypes} from "./drive-media-types.ts";
import {embeddedMusicTags} from "./music-tags.ts";
import {inferMusic} from "./music-inference.ts";

type Db = Pool | PoolClient;

export type SongIdentity = {
  name: string;
  bytes: number;
  sha256: string | null;
  title: string;
  artist: string;
};

export type SongDuplicate = {
  skipped: true;
  duplicate: true;
  duplicateOf: "my_music" | "flow";
  matchedBy: "content" | "title_artist" | "filename";
  reason: string;
  existing: {name: string; id?: string; version_id?: string; folder_id?: string | null; bytes?: number};
  file?: {id: string; name: string; folder_id: string | null; bytes: number; version_id: string};
};

const audioExtensions = [...audioTypes.keys()];

export function isAudioFileName(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  return audioTypes.has(ext);
}

export function normalizeSongText(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ")
    : "";
}

function normalizeFileName(value: unknown): string {
  return typeof value === "string" ? value.trim().normalize("NFC").toLowerCase() : "";
}

function sha(value: unknown): string | null {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function songIdentity(name: string, bytes: number, sha256: string | null | undefined, stored: {title?: unknown; artist?: unknown} = {}, embedded: {title?: unknown; artist?: unknown} = {}): SongIdentity {
  const inferred = inferMusic(name, {title: embedded.title, artist: embedded.artist});
  const title = typeof stored.title === "string" && stored.title.trim() ? stored.title : inferred.title;
  const artist = typeof stored.artist === "string" && stored.artist.trim() ? stored.artist : inferred.artist;
  return {name, bytes: Number(bytes) || 0, sha256: sha(sha256), title: normalizeSongText(title), artist: normalizeSongText(artist)};
}

// Returns how an existing song matches the upload, or null.
// 1. Same audio bytes (SHA-256), even under a different file name.
// 2. Same normalized title and artist (both artists known), which catches re-encoded copies.
// 3. Same file name and byte size, only when a content hash is missing on either side.
export function songMatch(incoming: SongIdentity, existing: SongIdentity): SongDuplicate["matchedBy"] | null {
  if (incoming.sha256 && existing.sha256 && incoming.sha256 === existing.sha256) return "content";
  if (incoming.title && incoming.artist && existing.title && existing.artist && incoming.title === existing.title && incoming.artist === existing.artist) return "title_artist";
  if (!(incoming.sha256 && existing.sha256) && incoming.bytes > 0 && incoming.bytes === existing.bytes && normalizeFileName(incoming.name) === normalizeFileName(existing.name)) return "filename";
  return null;
}

export function duplicateReason(where: "my_music" | "flow", name: string): string {
  return where === "flow"
    ? "Skipped: this song is already in Flow (" + name + ")."
    : "Skipped: this song is already in My Music (" + name + ").";
}

const latestVersion = `JOIN LATERAL (
    SELECT v.id AS version_id, v.content_sha256, o.bytes
    FROM file_versions v JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id
    WHERE v.owner_id=f.owner_id AND v.file_id=f.id
    ORDER BY v.revision DESC NULLS LAST, v.created_at DESC, v.id DESC LIMIT 1
  ) latest ON true`;

type MusicRow = {id: string; name: string; folder_id: string | null; version_id: string; content_sha256: string | null; bytes: string; tags: Record<string, unknown> | null};
type FlowRow = {version_id: string; file_id: string; owner_id: string; name: string; folder_id: string | null; title: string; artist: string; content_sha256: string | null; bytes: string};

export async function findSongDuplicate(db: Db, owner: string, incoming: SongIdentity, options: {ignoreVersionId?: string} = {}): Promise<SongDuplicate | null> {
  const flow = await db.query<FlowRow>(`
    SELECT p.version_id, f.id AS file_id, f.owner_id, f.name, f.folder_id, p.title, p.artist, v.content_sha256, o.bytes
    FROM flow_uploads p
    JOIN file_versions v ON v.id=p.version_id
    JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id
    JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id
    WHERE f.deleted_at IS NULL AND o.provider='r2'`, []);
  for (const row of flow.rows ?? []) {
    if (options.ignoreVersionId && row.version_id === options.ignoreVersionId) continue;
    const matchedBy = songMatch(incoming, songIdentity(row.name, Number(row.bytes), row.content_sha256, {title: row.title, artist: row.artist}));
    if (!matchedBy) continue;
    const label = row.title || row.name;
    const duplicate: SongDuplicate = {skipped: true, duplicate: true, duplicateOf: "flow", matchedBy, reason: duplicateReason("flow", label), existing: {name: label}};
    if (row.owner_id === owner && row.file_id) {
      duplicate.existing = {...duplicate.existing, id: row.file_id, version_id: row.version_id, folder_id: row.folder_id, bytes: Number(row.bytes)};
      duplicate.file = {id: row.file_id, name: row.name, folder_id: row.folder_id, bytes: Number(row.bytes), version_id: row.version_id};
    }
    return duplicate;
  }
  const music = await db.query<MusicRow>(`
    SELECT f.id, f.name, f.folder_id, latest.version_id, latest.content_sha256, latest.bytes, m.tags
    FROM files f ${latestVersion}
    LEFT JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=latest.version_id
    WHERE f.owner_id=$1 AND f.deleted_at IS NULL
      AND substring(lower(f.name) FROM '[.]([a-z0-9]+)$') = ANY($2::text[])`, [owner, audioExtensions]);
  for (const row of music.rows ?? []) {
    const tags = row.tags && typeof row.tags === "object" ? row.tags : {};
    const matchedBy = songMatch(incoming, songIdentity(row.name, Number(row.bytes), row.content_sha256, {title: tags.title, artist: tags.artist}));
    if (!matchedBy) continue;
    const file = {id: row.id, name: row.name, folder_id: row.folder_id, bytes: Number(row.bytes), version_id: row.version_id};
    return {skipped: true, duplicate: true, duplicateOf: "my_music", matchedBy, reason: duplicateReason("my_music", row.name), existing: file, file};
  }
  return null;
}

export async function incomingSongIdentity(name: string, size: number, sha256: string | null | undefined, bytes?: Uint8Array): Promise<SongIdentity> {
  let embedded: Record<string, string> = {};
  if (bytes && bytes.length) {
    try { embedded = embeddedMusicTags(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 1024 * 1024))); } catch { embedded = {}; }
  }
  return songIdentity(name, size, sha256 ?? null, {}, embedded);
}

export function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// Skip only brand-new audio files. Retries of an upload ID that already created a file
// keep the existing idempotent response, and replacements create a new version of a file.
export async function skipDuplicateSongUpload(
  db: Db, owner: string, details: {id: string; name?: string; size: number; replace?: string},
  payload: {contentSha256?: string; bytes?: Uint8Array},
): Promise<SongDuplicate | null> {
  if ("replace" in details && details.replace) return null;
  if (!isAudioFileName(details.name)) return null;
  const retry = await db.query("SELECT 1 FROM files WHERE owner_id=$1 AND id=$2", [owner, details.id]);
  if (retry.rowCount) return null;
  const incoming = await incomingSongIdentity(details.name!, details.size, payload.contentSha256, "bytes" in payload ? payload.bytes : undefined);
  return findSongDuplicate(db, owner, incoming);
}

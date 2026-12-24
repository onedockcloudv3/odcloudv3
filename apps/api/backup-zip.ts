import {photoZipSources} from "./drive-files.ts";
import type {ServerResponse} from "node:http";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import type {Pool} from "pg";
import {ZipFile} from "yazl";
import {DriveError, folderId} from "./drive.ts";
import type {FileStorage} from "./drive-files.ts";

const maxEntries = 10_000;
let activeExports = 0;

function segment(input: string) {
  let value = input.normalize("NFC").replace(/[<>:"\\|?*\x00-\x1f\x7f]/g, "_").replace(/[. ]+$/, "");
  if (!value || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(value)) value = "_" + value;
  return value;
}

export async function exportBackupSet(pool: Pool, storage: FileStorage, owner: string, value: unknown, res: ServerResponse) {
  if (activeExports >= 2) throw new DriveError(503, "Backup exports are busy. Try again shortly.");
  activeExports++;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30 * 60_000)]);
  res.once("close", stop);
  try {
    const id = folderId(value, "backup set");
    const {rows: [set]} = await pool.query<{label: string}>(
      "SELECT label FROM drive_backup_sets WHERE owner_id=$1 AND id=$2", [owner, id]);
    if (!set) throw new DriveError(404, "Backup set not found.");
    const {rows} = await pool.query<{id: string; relative_path: string; object_key: string; created_at: Date; bytes: string}>(`
      SELECT DISTINCT ON (b.relative_path) b.id, b.relative_path, o.object_key, b.created_at, o.bytes
      FROM drive_backups b JOIN storage_objects o ON o.owner_id=b.owner_id AND o.id=b.object_id
      WHERE b.owner_id=$1 AND b.device_set_id=$2 AND o.provider='r2'
      ORDER BY b.relative_path, b.created_at DESC, b.id DESC LIMIT $3`, [owner, id, maxEntries + 1]);
    if (!rows.length) throw new DriveError(404, "This backup set has no saved files.");
    if (rows.length > maxEntries) throw new DriveError(409, "This backup set exceeds the ZIP export limit of 10,000 files.");
    if (signal.aborted) return;

    const zip = new ZipFile();
    const outputStream = zip.outputStream as Readable;
    zip.on("error", error => outputStream.destroy(error));
    const files = new Set<string>();
    const folders = new Map<string, string>();
    for (const row of rows) {
      const original = row.relative_path.split("/");
      const safe = original.map(segment);
      const parents = safe.slice(0, -1).map((_, index) => ({
        name: safe.slice(0, index + 1).join("/").toLowerCase(),
        original: original.slice(0, index + 1).join("/"),
      }));
      const file = safe.join("/").toLowerCase();
      const conflict = files.has(file) || folders.has(file) ||
        parents.some(parent => files.has(parent.name) || folders.has(parent.name) && folders.get(parent.name) !== parent.original);
      const archivePath = conflict ? "Conflicting paths/" + row.id + "/" + safe.at(-1) : "Files/" + safe.join("/");
      if (!conflict) {
        files.add(file);
        for (const parent of parents) folders.set(parent.name, parent.original);
      }
      zip.addReadStreamLazy(archivePath, {mtime: row.created_at, compress: false, size: Number(row.bytes)}, callback => {
        void (async () => {
          const url = await storage.downloadUrl(row.object_key);
          const response = await fetch(url, {signal, redirect: "error"});
          if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new Error("A backup file could not be read.");
          }
          callback(null, Readable.fromWeb(response.body as import("node:stream/web").ReadableStream<Uint8Array>));
        })().catch(error => callback(error, Readable.from([])));
      });
    }
    const name = "OneDock Backup - " + set.label + ".zip";
    const encoded = encodeURIComponent(name).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16));
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", "attachment; filename=\"OneDock Backup.zip\"; filename*=UTF-8''" + encoded);
    res.setHeader("Cache-Control", "private, no-store");
    const output = pipeline(outputStream, res, {signal});
    zip.end();
    try {
      await output;
    } catch {
      if (!controller.signal.aborted) console.error("OneDock could not finish streaming a backup ZIP.");
      res.destroy();
    }
  } finally {
    res.off("close", stop);
    stop();
    activeExports--;
  }
}

export async function exportPhotoZip(pool:Pool,storage:FileStorage,owner:string,query:URLSearchParams,res:ServerResponse){
 const ids=[...new Set(query.getAll("id").map(id=>folderId(id,"file")))];if(!ids.length||ids.length>100)throw new DriveError(400,"Select 1–100 media files.");
 if(activeExports>=2)throw new DriveError(503,"Exports busy.");activeExports++;
 const controller=new AbortController(),stop=()=>controller.abort(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30*60_000)]);res.once("close",stop);
 try{const rows=await photoZipSources(pool,owner,ids);const zip=new ZipFile(),output=zip.outputStream as Readable;zip.on("error",e=>output.destroy(e));
 for(const [i,row] of rows.entries())zip.addReadStreamLazy(String(i+1)+"_"+segment(row.name).replaceAll("/","_"),{compress:false,size:Number(row.bytes)},callback=>{void(async()=>{const response=await fetch(await storage.downloadUrl(row.object_key),{signal,redirect:"error"});if(!response.ok||!response.body)throw Error("Media unavailable.");callback(null,Readable.fromWeb(response.body as import("node:stream/web").ReadableStream<Uint8Array>));})().catch(e=>callback(e,Readable.from([])));});
 res.setHeader("Content-Type","application/zip");res.setHeader("Content-Disposition",'attachment; filename="OneDock-photos.zip"');res.setHeader("Cache-Control","private, no-store");const done=pipeline(output,res,{signal});zip.end();try{await done;}catch{res.destroy();}
 }finally{res.off("close",stop);stop();activeExports--;}
}

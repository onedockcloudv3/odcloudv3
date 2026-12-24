import {createHash} from "node:crypto";

export const partBytes = 16 * 1024 * 1024;
export const maxBackupBytes = 20 * 1024 ** 3;

async function readPart(file, buffer, start, length, signal) {
  let offset = 0;
  while (offset < length) {
    signal.throwIfAborted();
    const {bytesRead} = await file.read(buffer, offset, length - offset, start + offset);
    if (!bytesRead) throw new Error("The file changed during backup.");
    offset += bytesRead;
  }
  return buffer.subarray(0, length);
}

export async function hashLargeBackup(file, size, signal) {
  const buffer = Buffer.allocUnsafe(partBytes);
  const full = createHash("sha256");
  const parts = [];
  for (let start = 0; start < size; start += partBytes) {
    const data = await readPart(file, buffer, start, Math.min(partBytes, size - start), signal);
    full.update(data);
    parts.push(createHash("sha256").update(data).digest("hex"));
  }
  return {size, hash:full.digest("hex"), parts};
}

export async function uploadLargeBackup({request, file, set, path, base, hashes, signal, verify}) {
  const key = createHash("sha256").update(JSON.stringify([set, path, base ?? null, hashes])).digest("hex");
  const id = [key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20,32)].join("-");
  const send = (operation, data) => request("sync-backup-multipart?operation=" + operation, JSON.stringify(data),
    {headers:{"Content-Type":"application/json"},timeout:120_000});
  const session = await send("start", {id,set,path,base,...hashes});
  if (session.file?.id) return session.file.id;

  const copyable = new Set(session.copyable);
  const buffer = Buffer.allocUnsafe(partBytes);
  let part = session.nextPart;
  const count = hashes.parts.length;
  while (part <= count) {
    signal.throwIfAborted();
    let checkpoint;
    if (copyable.has(part)) checkpoint = await send("copy",{id,set,part});
    if (!checkpoint || checkpoint.needsUpload) {
      const start = (part - 1) * partBytes;
      const data = await readPart(file, buffer, start, Math.min(partBytes, hashes.size - start), signal);
      const query = new URLSearchParams({operation:"part",id,set,part:String(part)});
      checkpoint = await request("sync-backup-multipart?" + query, data,
        {headers:{"Content-Type":"application/octet-stream","Content-Length":String(data.length)},timeout:180_000});
    }
    if (!Number.isSafeInteger(checkpoint.nextPart) || checkpoint.nextPart <= part || checkpoint.nextPart > count+1) {
      throw new Error("Invalid backup upload checkpoint.");
    }
    part = checkpoint.nextPart;
  }
  await verify();
  const result = await send("finish",{id,set});
  return result.file.id;
}

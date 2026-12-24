import {DriveError} from "./drive.ts";

const formats = {doc:"docx", xls:"xlsx", ppt:"pptx"} as const;
const limit = 5_000_000;

export async function convertLegacyOffice(name: string, bytes: Buffer) {
  const extension = name.split(".").at(-1)?.toLowerCase();
  if (!extension || !Object.hasOwn(formats, extension)) return {name, bytes, converted:false};
  const format = extension as keyof typeof formats;
  const endpoint = process.env.OFFICE_CONVERTER_URL;
  if (!endpoint) throw new DriveError(503, "Legacy Office conversion is currently unavailable.");
  let result: Response;
  try {
    const url = new URL("/convert/" + format, endpoint);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw Error();
    result = await fetch(url, {method:"POST", body:new Uint8Array(bytes), redirect:"error",
      headers:{"Content-Type":"application/octet-stream"},signal:AbortSignal.timeout(30_000)});
  } catch {
    throw new DriveError(503, "Legacy Office conversion is temporarily unavailable.");
  }
  if (!result.ok || !result.body) {
    await result.body?.cancel().catch(() => {});
    if (result.status === 413) throw new DriveError(413, "The converted file exceeds the 5 MB Office import limit.");
    if (result.status === 422) throw new DriveError(422, "This legacy Office file could not be converted. Check that it opens and is unlocked.");
    throw new DriveError(503, "Legacy Office conversion is temporarily unavailable.");
  }
  const reader = result.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new DriveError(413, "The converted file exceeds the 5 MB Office import limit.");
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof DriveError) throw error;
    throw new DriveError(503, "Legacy Office conversion is temporarily unavailable.");
  } finally {
    await reader.cancel().catch(() => {});
  }
  const converted = Buffer.concat(parts, size);
  if (!converted.subarray(0,4).equals(Buffer.from([80,75,3,4]))) {
    throw new DriveError(502, "The converter returned an invalid Office file.");
  }
  return {name:name.slice(0,-extension.length) + formats[format],bytes:converted,converted:true};
}

import {createConnection} from "node:net";

/**
 * Scan one complete file with a local ClamAV clamd daemon using INSTREAM.
 * The upload path calls this before it creates a visible file/version record.
 */
export async function scanUploadForMalware(bytes: Uint8Array): Promise<void> {
  const host = process.env.CLAMAV_HOST?.trim();
  const port = Number(process.env.CLAMAV_PORT || "3310");
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("ClamAV scanner is not configured.");
  }
  if (bytes.byteLength > 1024 * 1024 * 1024) throw new Error("Upload exceeds scanner limit.");

  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({host, port});
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error); else resolve();
    };
    socket.setTimeout(120_000, () => finish(new Error("ClamAV scan timed out.")));
    socket.on("connect", () => {
      socket.write(Buffer.from("zINSTREAM\\0", "ascii"));
      const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < source.length; offset += chunkSize) {
        const part = source.subarray(offset, Math.min(offset + chunkSize, source.length));
        const length = Buffer.alloc(4);
        length.writeUInt32BE(part.length);
        socket.write(length);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on("data", data => {
      chunks.push(Buffer.from(data));
      const response = Buffer.concat(chunks).toString("utf8");
      if (!response.includes("\\0")) return;
      if (/\\bFOUND\\0/.test(response)) finish(new Error("ONEDOCK_MALWARE_DETECTED"));
      else if (/\\bOK\\0/.test(response)) finish();
      else finish(new Error("ClamAV returned an unrecognised scan result."));
    });
    socket.on("error", () => finish(new Error("ClamAV scanner connection failed.")));
    socket.on("end", () => {
      if (!settled) finish(new Error("ClamAV closed the scan connection without a result."));
    });
  });
}

import {createHash, createPublicKey, randomUUID, verify, type JsonWebKey} from "node:crypto";
import type {IncomingMessage, ServerResponse} from "node:http";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
import type {FileStorage} from "./drive-files.ts";

const issuer = "https://token.actions.githubusercontent.com";
const repo = "onedockcloud/odcloud";
const products = {
  "windows-drive": {table:"windows_drive_downloads", job:"desktop-windows.yml", name:"OneDock", suffix:"Setup"},
  "windows-drive-portable": {table:"windows_drive_portable_downloads", job:"desktop-windows.yml", name:"OneDock", suffix:"Portable"},
  "windows-office": {table:"windows_office_downloads", job:"office-windows.yml", name:"OneDock-Office", suffix:"Setup"},
} as const;
type Product = keyof typeof products;
const maxBytes = 250 * 1024 * 1024;
const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const shaPattern = /^[a-f0-9]{64}$/;
let keys: (JsonWebKey & {kid: string})[] = [];
let expires = 0;

async function releaseCommit(authorization: string | undefined, product: Product) {
  const audience = "zunko-" + product + "-release";
  const workflow = repo + "/.github/workflows/" + products[product].job + "@refs/heads/main";
  const rejected = new DriveError(401, "Windows release workflow authentication required.");
  const match = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authorization || "");
  if (!match || authorization!.length > 8192) throw rejected;
  const [, header, data, signature] = match;
  try {
    const {alg, kid} = JSON.parse(Buffer.from(header,"base64url").toString("utf8"));
    const claims = JSON.parse(Buffer.from(data,"base64url").toString("utf8"));
    const now = Math.floor(Date.now()/1000);
    if (alg !== "RS256" || typeof kid !== "string" || claims.iss !== issuer || claims.aud !== audience ||
        claims.repository !== repo || claims.repository_id !== "1502209195" ||
        claims.workflow_ref !== workflow.replace("@refs/heads/main", "@" + claims.ref) ||
        !(claims.ref === "refs/heads/main" || /^refs\/tags\/desktop-v\d+\.\d+\.\d+$/.test(claims.ref)) ||
        (claims.event_name !== "push" && claims.event_name !== "workflow_dispatch") ||
        typeof claims.sha !== "string" || !/^[a-f0-9]{40}$/.test(claims.sha) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
        !Number.isSafeInteger(claims.nbf) || claims.nbf > now + 30) throw rejected;
    if (Date.now() >= expires) {
      const response = await fetch(issuer + "/.well-known/jwks", {redirect:"error",signal:AbortSignal.timeout(10_000)});
      if (!response.ok) throw rejected;
      keys = (await response.json()).keys;
      expires = Date.now() + 10 * 60_000;
    }
    const jwk = keys.find(key => key.kid === kid && key.kty === "RSA");
    if (!jwk || !verify("RSA-SHA256", Buffer.from(header + "." + data),createPublicKey({key:jwk,format:"jwk"}),Buffer.from(signature,"base64url"))) throw rejected;
    return claims.sha as string;
  } catch {
    throw rejected;
  }
}

type Release = {version:string; object_key:string; commit_sha:string; sha256:string; bytes:string};

function filename(product: Product, version: string) {
  return products[product].name + "-" + version + "-x64-" + products[product].suffix + ".exe";
}

export async function latestWindowsDownload(pool: Pool, product: Product = "windows-drive") {
  const {rows:[release]} = await pool.query<Release>(`
    SELECT version,object_key,commit_sha,sha256,bytes FROM ${products[product].table}
    ORDER BY string_to_array(version,'.')::integer[] DESC LIMIT 1`);
  return release;
}

async function form(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > 2048) throw new DriveError(413,"Release metadata is too large.");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* Report invalid input below. */ }
  throw new DriveError(400,"Invalid release metadata.");
}

async function checkInstaller(storage: FileStorage, key: string, expectedSize: number, expectedHash: string) {
  const url = await storage.downloadUrl(key);
  const response = await fetch(url,{redirect:"error",signal:AbortSignal.timeout(120_000)});
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new DriveError(400,"Could not read the uploaded installer.");
  }
  const hash = createHash("sha256");
  let size = 0;
  let signature = "";
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    if (size < 2) signature += Buffer.from(part.subarray(0,2-size)).toString("ascii");
    size += part.length;
    if (size > expectedSize) throw new DriveError(400,"Download size does not match.");
    hash.update(part);
  }
  if (signature !== "MZ" || size !== expectedSize || hash.digest("hex") !== expectedHash) {
    throw new DriveError(400,"Download signature, size, or checksum does not match.");
  }
}

export async function windowsDownload(pool: Pool, storage: FileStorage, req: IncomingMessage, res: ServerResponse, pathname: string) {
  const product: Product = pathname.endsWith("/windows-office") ? "windows-office" : pathname.endsWith("/windows-drive-portable") ? "windows-drive-portable" : "windows-drive";
  const table = products[product].table;
  const metadata = pathname === "/api/downloads/" + product;
  res.setHeader("Cache-Control","no-store");
  const respond = (status: number, body: object) => {
    res.statusCode = status;
    res.setHeader("Content-Type","application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "GET" || req.method === "HEAD") {
      const release = await latestWindowsDownload(pool,product);
      if (metadata) {
        return respond(200,{release:release ? {version:release.version,bytes:Number(release.bytes),sha256:release.sha256} : null});
      }
      if (!release) throw new DriveError(404,"The Windows download is not available yet.");
      const url = await storage.downloadUrl(release.object_key,filename(product,release.version));
      res.setHeader("Referrer-Policy","no-referrer");
      res.writeHead(302,{Location:url}).end();
      return;
    }
    if (req.method !== "POST" || !metadata) throw new DriveError(405,"Method not allowed.");
    const commit = await releaseCommit(req.headers.authorization,product);
    const body = await form(req);
    const {version, bytes, sha256} = body;
    if (typeof version !== "string" || !versionPattern.test(version) ||
        typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 1024 || bytes > maxBytes ||
        typeof sha256 !== "string" || !shaPattern.test(sha256) ||
        (body.action !== "stage" && body.action !== "publish")) {
      throw new DriveError(400,"Invalid installer release details.");
    }
    const {rows:[previous]} = await pool.query<Release>(`SELECT * FROM ${table} WHERE version=$1`,[version]);
    if (previous) {
      if (previous.commit_sha !== commit) throw new DriveError(409,"This version was already released. Increment the version before publishing.");
      return respond(200,{published:true});
    }
    if (!storage.installerUploadUrl || !storage.copyInstaller) throw new DriveError(503,"Installer storage is unavailable.");
    const prefix = "downloads/" + product + "/";
    if (body.action === "stage") {
      const id = randomUUID();
      const url = await storage.installerUploadUrl(prefix + "staged/" + commit + "/" + id,bytes);
      return respond(200,{id,url});
    }
    const id = body.id;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) throw new DriveError(400,"Invalid installer upload ID.");
    const staged = prefix + "staged/" + commit + "/" + id;
    const key = prefix + version + "/" + randomUUID() + "/" + filename(product,version);
    try {
      await storage.copyInstaller(staged,key);
      await checkInstaller(storage,key,bytes,sha256);
    } catch (error) {
      await storage.remove(key).catch(() => {});
      throw error;
    }
    // Leave a verified object intact if the database commit outcome is uncertain.
    const result = await pool.query(`INSERT INTO ${table}(version,object_key,commit_sha,sha256,bytes)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT (version) DO NOTHING`,[version,key,commit,sha256,bytes]);
    await storage.remove(staged).catch(() => {});
    if (!result.rowCount) {
      await storage.remove(key).catch(() => {});
      const {rows:[existing]} = await pool.query<Release>(`SELECT * FROM ${table} WHERE version=$1`,[version]);
      if (existing?.commit_sha !== commit) throw new DriveError(409,"This version was already released.");
    }
    respond(200,{published:true});
  } catch (error) {
    if (error instanceof DriveError) return respond(error.status,{error:error.message});
    console.error("Windows installer request failed:", error instanceof Error ? {name:error.name,message:error.message,stack:error.stack} : String(error));
    respond(500,{error:"The installer could not be published or downloaded."});
  }
}

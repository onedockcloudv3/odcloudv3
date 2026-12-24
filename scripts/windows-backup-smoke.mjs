import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, mkdtemp, open, readFile, realpath, rename, rm} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {createAccounts} from "../apps/api/accounts.ts";
import {digest} from "../apps/api/account-crypto.ts";
import {startFolderBackup} from "../apps/desktop/folder-backup.mjs";
import {partBytes} from "../apps/desktop/large-backup.mjs";

const {PGlite} = await import(pathToFileURL(process.env.ZUNKO_PGLITE_PATH).href);
const db = new PGlite();
const pool = {
  async query(sql, parameters) {
    const result = await db.query(sql, parameters);
    return {rows:result.rows,rowCount:result.rows.length || result.affectedRows};
  },
  async connect() { return {...pool,release() {}}; },
};

const temp = await realpath(await mkdtemp(join(tmpdir(),"zunko-backup-")));
const folder = join(temp,"Device source");
const file = join(folder,"Nested","large.bin");
const owner = randomUUID(), device = randomUUID();
const token = "d".repeat(43), session = "s".repeat(43);
const fileSize = 1024 ** 3 + 1024;
const uploads = new Map(), objects = new Map(), blocks = new Map();
let sent = 0, copied = 0, handle, service, origin;
let requests = Promise.resolve();
const server = createServer((request,response) => {
  const path = new URL(request.url,origin).pathname;
  if (path.startsWith("/objects/")) {
    const object = objects.get(decodeURIComponent(path.slice(9)));
    if (!object) return response.writeHead(404).end();
    response.writeHead(200,{"Content-Length":object.bytes,"Content-Type":"application/octet-stream"});
    void (async () => {
      for (const data of object.parts) {
        if (response.destroyed) return;
        if (!response.write(data)) await new Promise(resolve => {
          const ready = () => { response.off("close",ready); response.off("drain",ready); resolve(); };
          response.once("drain",ready);
          response.once("close",ready);
        });
      }
      response.end();
    })().catch(() => response.destroy());
    return;
  }
  requests = requests.catch(() => {}).then(async () => {
    if (!response.destroyed) await handle(request,response,path);
  });
});
const storage = {
  async begin(key) { uploads.set(key,[]); return key; },
  async uploadPart(key,_id,number,data) {
    const hash = createHash("sha256").update(data).digest("hex");
    if (!blocks.has(hash)) blocks.set(hash,data);
    uploads.get(key)[number-1] = blocks.get(hash);
    sent++;
    return {partNumber:number,etag:hash};
  },
  async copyPart(key,_id,number,source,start,end) {
    const data = objects.get(source).parts[start/partBytes];
    assert.equal(data.length,end-start+1);
    uploads.get(key)[number-1] = data;
    copied++;
    return {partNumber:number,etag:"copied-"+number};
  },
  async complete(key) {
    const parts = uploads.get(key);
    objects.set(key,{parts,bytes:parts.reduce((total,part)=>total+part.length,0)});
    uploads.delete(key);
  },
  async size(key) { return objects.get(key)?.bytes; },
  async downloadUrl(key) { return origin + "/objects/" + encodeURIComponent(key); },
};
const waitFor = async predicate => {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve,100));
  }
  throw new Error("Backup did not reach expected state: " + JSON.stringify(service.status()));
};
const api = async (path,body) => {
  const response = await fetch(origin + "/api/account/" + path, {
    method:body ? "POST" : "GET",
    headers:{Cookie:"zunko_session="+session,Origin:origin,...(body?{"Content-Type":"application/json"}:{})},
    body:body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status,200,JSON.stringify(data));
  return data;
};

try {
  await db.exec(`
    CREATE TABLE users(id uuid PRIMARY KEY,suspended_at timestamptz,admin_read_only boolean NOT NULL DEFAULT false,admin_reset_required boolean NOT NULL DEFAULT false,admin_require_totp boolean NOT NULL DEFAULT false,totp_secret text,admin_blocked_apps text[] NOT NULL DEFAULT '{}');
    CREATE TABLE feature_flags(key text PRIMARY KEY,enabled boolean NOT NULL DEFAULT false,disabled boolean NOT NULL DEFAULT false,maintenance_message text NOT NULL DEFAULT '');
    CREATE TABLE user_profiles(user_id uuid,display_name text,username text);
    CREATE TABLE sessions(owner_id uuid,token_hash text,expires_at timestamptz);
    CREATE TABLE sync_devices(id uuid PRIMARY KEY,owner_id uuid,name text,token_hash text,revoked_at timestamptz,last_seen_at timestamptz);
    CREATE TABLE account_rate_limits(key text PRIMARY KEY,hits int,expires_at timestamptz);
    CREATE TABLE storage_quotas(owner_id uuid PRIMARY KEY,limit_bytes bigint,used_bytes bigint,override_limit_bytes bigint);
    CREATE TABLE storage_objects(owner_id uuid,id uuid DEFAULT gen_random_uuid(),bytes bigint,provider text,object_key text,PRIMARY KEY(owner_id,id));
    CREATE TABLE folders(id uuid PRIMARY KEY,owner_id uuid,parent_id uuid REFERENCES folders(id),name text);
    CREATE TABLE files(id uuid PRIMARY KEY,owner_id uuid,folder_id uuid REFERENCES folders(id),name text,deleted_at timestamptz,last_opened_at timestamptz);
    CREATE TABLE file_versions(id uuid DEFAULT gen_random_uuid(),owner_id uuid,file_id uuid,object_id uuid,content_sha256 text,revision int,created_at timestamptz DEFAULT now());
  `);
  for (const version of ["029","030","031","032","033","034"]) {
    await db.exec(await readFile(new URL("../packages/database/"+version+".sql",import.meta.url),"utf8"));
  }
  await db.query("INSERT INTO users(id) VALUES($1)",[owner]);
  await db.query("INSERT INTO sync_devices(id,owner_id,name,token_hash) VALUES($1,$2,'Windows smoke fixture',$3)",[device,owner,digest(token)]);
  await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '1 hour')",[owner,digest(session)]);
  await new Promise((resolve,reject) => {server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  origin = "http://127.0.0.1:" + server.address().port;
  handle = createAccounts({pool,origin,key:Buffer.alloc(32),storage,sendLink:async () => {},onError:error => console.error("Backup smoke-test account error:",error)});
  await mkdir(join(folder,"Nested"),{recursive:true});
  const initial = await open(file,"w");
  await initial.truncate(fileSize);
  await initial.close();

  service = await startFolderBackup({origin,token,statePath:join(temp,"backup-state.json")});
  await service.add(folder,"daily");
  await waitFor(() => service.status()[0]?.lastSuccess);
  const initialRun = service.status()[0];
  assert.equal(sent,65);
  assert.equal(copied,0);

  const disconnected = folder + "-disconnected";
  await rename(folder,disconnected);
  await service.update(initialRun.id,"run");
  await waitFor(() => service.history()[0]?.kind === "disconnected");
  assert.equal(service.status()[0].lastSuccess,initialRun.lastSuccess);
  await rename(disconnected,folder);
  const changed = await open(file,"r+");
  await changed.write(Buffer.from("edited"),0,6,partBytes+10);
  await changed.close();

  await service.update(initialRun.id,"run");
  await waitFor(() => service.status()[0].lastSuccess !== initialRun.lastSuccess);
  assert.equal(sent,66);
  assert.equal(copied,64);
  const {snapshots} = await api("backup/recovery-points?set=" + initialRun.id);
  assert.equal(snapshots.length,2);
  const old = snapshots.at(-1);
  const {files} = await api("backup/recovery-files?run=" + old.id);
  assert.deepEqual(files.map(entry => entry.relative_path),["Nested/large.bin"]);
  const restored = await api("backup/recovery-restore",{run:old.id,all:true,requestId:randomUUID()});
  assert.equal(restored.count,1);
  const {rows:[version]} = await db.query(`SELECT f.id,o.object_key,o.bytes,v.content_sha256,d.name AS directory
    FROM file_versions v JOIN files f ON f.id=v.file_id
    JOIN folders d ON d.id=f.folder_id
    JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id
    WHERE d.parent_id=$1`,[restored.folderId]);
  assert.equal(version.directory,"Nested");
  assert.equal(Number(version.bytes),fileSize);
  const fetched = await fetch(origin+"/api/account/drive/download?id="+version.id,{headers:{Cookie:"zunko_session="+session},redirect:"manual"});
  assert.equal(fetched.status,303);
  const restoredContent = await fetch(fetched.headers.get("location"));
  const expected = createHash("sha256"), actual = createHash("sha256");
  const zeros = Buffer.alloc(partBytes);
  for (let i = 0; i < fileSize; i += partBytes) expected.update(zeros.subarray(0,Math.min(partBytes,fileSize-i)));
  for await (const data of restoredContent.body) actual.update(data);
  assert.equal(actual.digest("hex"),expected.digest("hex"));
  console.log("Backed up over 1 GiB, simulated source disconnection and reconnection, transferred one changed block, and restored and downloaded the earlier version.");
} finally {
  await service?.stop();
  server.closeAllConnections();
  server.close();
  await db.close();
  await rm(temp,{recursive:true,force:true});
}

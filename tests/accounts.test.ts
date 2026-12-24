import {removeQueuedObjects, sweepExpiredTrash} from "../apps/api/drive-trash.ts";
import assert from "node:assert/strict";
import {once} from "node:events";
import {randomBytes, randomUUID} from "node:crypto";
import {createServer, type IncomingMessage} from "node:http";
import type {AddressInfo} from "node:net";
import {test} from "node:test";
import pg from "pg";
import {maxUploadBytes, readUpload, uploadDetails} from "../apps/api/drive-files.ts";
import {createZunkoServer} from "../apps/api/server.ts";
import {matchingStep, openSecret, totpAt} from "../apps/api/account-crypto.ts";

test("authenticator codes match the RFC 6238 SHA-1 test vector and reject replay", () => {
  const secret = Buffer.from("12345678901234567890");
  assert.equal(totpAt(secret, 1), "287082");
  assert.equal(matchingStep(secret, "287082", -1, 59_000), 1);
  assert.equal(matchingStep(secret, "287082", 1, 59_000), null);
});

test("a 1 GiB upload is accepted in bounded parts and one more byte is rejected", async () => {
  const partSize = 8 * 1024 * 1024;
  const id = randomUUID();
  function request(size: number) {
    return {
      url: "/api/account/drive/upload?upload=" + id,
      headers: {"content-type": "application/octet-stream", "content-length": String(size), "x-zunko-file-name": "Large.bin"},
      async *iterator() {
        const chunk = Buffer.alloc(partSize);
        for (let offset = 0; offset < size; offset += chunk.length) yield chunk;
      },
    } as unknown as IncomingMessage;
  }
  assert.throws(() => uploadDetails(request(maxUploadBytes + 1)), {status: 413});
  let received = 0;
  const storage = {
    async begin() {return "upload";},
    async uploadPart(_key: string, upload: string, partNumber: number, body: Uint8Array) {
      assert.equal(upload, "upload");
      assert.equal(body.length, partSize);
      received += body.length;
      return {partNumber, etag: "etag-" + partNumber};
    },
    async complete(_key: string, _upload: string, parts: {partNumber: number}[]) {
      assert.equal(parts.length, 128);
      assert.equal(parts.at(-1)?.partNumber, 128);
    },
    async abort() {assert.fail("Unexpected abort");},
    async remove() {assert.fail("Unexpected removal");},
  };
  const req = request(maxUploadBytes);
  const payload = await readUpload(req, storage, "test", uploadDetails(req));
  assert.equal(received, maxUploadBytes);
  assert.ok("key" in payload);
});

const database = process.env.ACCOUNT_TEST_DATABASE_URL;

test("PostgreSQL account lifecycle", {skip: !database && "Requires a migrated test database"}, async t => {
  const pool = new pg.Pool({connectionString: database});
  t.after(() => pool.end());
  const key = randomBytes(32);
  const origin = "http://localhost:3000";
  const sent: {email: string; purpose: string; url: string}[] = [];
  const objects = new Map<string, Buffer>();
  let failUpload = false;
  let failPart = false;
  const multipart = new Map<string, Buffer[]>();
  const mediaServer=createServer((req,res)=>{
    const q=new URL(req.url!,"http://localhost").searchParams;
    const body=objects.get(q.get("key")||"");
    if(!body){res.writeHead(404).end();return;}
    res.writeHead(200,{"Content-Type":q.get("contentType")||"application/octet-stream","Content-Length":body.length});
    res.end(body);
  }).listen(0,"127.0.0.1");
  t.after(()=>mediaServer.close());
  await once(mediaServer,"listening");
  const mediaBase="http://127.0.0.1:"+(mediaServer.address() as AddressInfo).port;
  const server = createZunkoServer({
    storage: {
      async upload(key, data) {
        objects.set(key, Buffer.from(data));
        if (failUpload) throw new Error("Simulated storage failure");
      },
      async begin(key) {
        multipart.set(key, []);
        return key;
      },
      async uploadPart(key, upload, partNumber, body) {
        assert.equal(upload, key);
        if (failPart) throw new Error("Simulated part failure");
        multipart.get(key)!.push(Buffer.from(body));
        return {partNumber, etag: "etag-" + partNumber};
      },
      async complete(key) {
        objects.set(key, Buffer.concat(multipart.get(key)!));
        multipart.delete(key);
      },
      async abort(key) {multipart.delete(key);},
      async remove(key) { objects.delete(key); },
      async mediaUrl(key, contentType) {
        assert.ok(objects.has(key));
        return mediaBase+"/stream?" + new URLSearchParams({contentType,key});
      },
      async downloadUrl(key, name) {
        assert.ok(objects.has(key));
        if (name?.startsWith("tier-")) {
          return mediaBase + "/stream?" + new URLSearchParams({contentType: "application/octet-stream", key});
        }
        return "https://storage.example/download?" + new URLSearchParams({name: name!, contents: objects.get(key)!.toString()});
      },
    },
    pool, origin, key,
    async sendLink(email, purpose, url) {
      sent.push({email, purpose, url});
    },
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const email = `${randomUUID()}@example.com`;
  const otherEmail = `${randomUUID()}@example.com`;
  const password = "test passphrase one";
  const newPassword = "test passphrase two";

  async function call(action: string, fields?: object, session?: string, requestOrigin = origin) {
    const headers = new Headers();
    if (fields) {
      headers.set("Origin", requestOrigin);
      headers.set("Content-Type", "application/json");
    }
    if (session) headers.set("Cookie", session);
    const response = await fetch(base + "/api/account/" + action, {
      method: fields ? "POST" : "GET",
      headers,
      body: fields && JSON.stringify(fields),
    });
    const body = await response.json();
    const sessionCookie = response.headers.get("set-cookie")?.split(";")[0];
    return {status: response.status, body, session: sessionCookie, headers: response.headers};
  }

  function emailToken(purpose: string, target = email) {
    const last = sent.filter(message => message.purpose === purpose && message.email === target).at(-1);
    assert.ok(last);
    return new URLSearchParams(new URL(last.url).hash.slice(1)).get(purpose);
  }

  assert.match(await (await fetch(base)).text(), /href="\/account"/);
  assert.equal((await fetch(base + "/account")).status, 200);
  assert.equal((await call("register", {email}, undefined, "https://other.example")).status, 403);
  assert.equal((await call("register", {email: email.toUpperCase()})).status, 200);
  assert.equal((await call("login", {email, password})).status, 401);

  const verify = emailToken("verify");
  const verifies = await Promise.all([
    call("verify", {token: verify, password}),
    call("verify", {token: verify, password}),
  ]);
  assert.deepEqual(verifies.map(result => result.status).sort(), [200, 400]);
  assert.equal((await call("session")).status, 401);

  const login = await call("login", {email, password});
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie") ?? "", /HttpOnly; SameSite=Lax/);
  assert.ok(login.session);
  const {body: {user}} = await call("session", undefined, login.session);
  assert.deepEqual(Object.keys(user).sort(), ["email", "id", "name", "twoFactorEnabled", "username"]);
  assert.equal(user.email, email);
  const {rows: [account]} = await pool.query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
  assert.match(account.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);

  await call("register", {email: otherEmail});
  await call("verify", {token: emailToken("verify", otherEmail), password});
  const other = await call("login", {email: otherEmail, password}, undefined);
  const otherSession = await call("session", undefined, other.session);
  assert.equal(otherSession.body.user.email, otherEmail);
  assert.notEqual(otherSession.body.user.id, user.id);

  await t.test("business creation opens an owner workspace and enforces paid team access", async () => {
    const name="Test Business "+randomUUID();
    const created=await call("subscription-draft",{kind:"business",name},login.session);
    assert.equal(created.status,200);
    const id=created.body.id;
    assert.equal(typeof id,"string");
    const repeated=await call("subscription-draft",{kind:"business",name},login.session);
    assert.equal(repeated.body.id,id);
    const list=await call("business",undefined,login.session);
    assert.equal(list.status,200);
    assert.ok(list.body.groups.some((g:{id:string})=>g.id===id));
    const d=await call("business-details?id="+id,undefined,login.session);
    assert.equal(d.status,200);assert.equal(d.body.role,"owner");assert.equal(d.body.active,false);
    assert.equal(d.body.members[0].role,"owner");
    assert.equal(d.body.workspaces[0].name,"General");
    const workspace=d.body.workspaces[0].id;
    assert.equal((await call("business-write",{id,operation:"note",workspace,note:"Private note"},login.session)).status,200);
    assert.equal((await call("business-write",{id,operation:"workspace",name:"Projects"},login.session)).status,200);
    assert.equal((await call("business-write",{id,operation:"rename",name:name+" Updated"},login.session)).status,200);
    const updated=await call("business-details?id="+id,undefined,login.session);
    assert.equal(updated.body.name,name+" Updated");
    assert.ok(updated.body.workspaces.some((w:{name:string})=>w.name==="Projects"));
    assert.ok(updated.body.workspaces.some((w:{notes:{body:string}[]})=>w.notes.some(n=>n.body==="Private note")));
    assert.equal((await call("business-write",{id,operation:"invite",email:otherEmail},login.session)).status,403);
    assert.equal((await call("business-details?id="+id,undefined,other.session)).status,403);
    assert.equal((await call("business-write",{id,operation:"note",workspace,note:"Unauthorised"},other.session)).status,403);
    assert.equal((await call("business-write",{id,operation:"rename",name:"Bad"},login.session,"https://other.example")).status,403);
    assert.equal((await call("business-write",{id,operation:"task-create",workspace,title:"Locked task"},login.session)).status,403);
    await pool.query("UPDATE central_subscription_groups SET status='active',seat_limit=2,valid_until=now()+interval '1 day' WHERE id=$1",[id]);
    assert.equal((await call("business-write",{id,operation:"invite",email:otherEmail},login.session)).status,200);
    assert.equal((await call("business-write",{id,operation:"invite",email:"extra@example.test"},login.session)).status,409);
    const ownerTeam=await call("business-details?id="+id,undefined,login.session);
    assert.equal(ownerTeam.body.price.minSeats,2);
    const invitation=ownerTeam.body.invites[0].id;
    assert.equal((await call("business-write",{operation:"accept",invite:invitation},other.session)).status,200);
    const teammate=otherSession.body.user.id;
    const businessQuota=await call("drive/usage",undefined,other.session);
    assert.ok(BigInt(businessQuota.body.limit_bytes)>=1073741824000n);
    assert.equal((await call("business-write",{id,operation:"task-create",workspace,title:"Prepare project",assignee:teammate},login.session)).status,200);
    const teamView=await call("business-details?id="+id,undefined,other.session);
    assert.equal(teamView.status,200);
    const task=teamView.body.tasks.find((item:{title:string})=>item.title==="Prepare project");
    assert.ok(task);
    assert.equal(teamView.body.history.length,0);
    assert.equal((await call("business-write",{id,operation:"task-status",task:task.id,status:"done"},other.session)).status,200);
    const adminView=await call("business-details?id="+id,undefined,login.session);
    assert.equal(adminView.body.tasks.find((item:{id:string})=>item.id===task.id).status,"done");
    assert.ok(adminView.body.history.some((event:{action:string})=>event.action==="task-status"));
    assert.equal((await call("business-write",{id,operation:"remove",member:teammate},login.session)).status,200);
    assert.equal((await call("business-details?id="+id,undefined,other.session)).status,403);
    await pool.query("UPDATE central_subscription_groups SET status='canceled',valid_until=now() WHERE id=$1",[id]);

  });

  await t.test("family membership grants separate storage and loses access when removed", async()=>{
    const created=await call("subscription-draft",{kind:"family",name:"Test family "+randomUUID()},login.session);
    assert.equal(created.status,200);const id=created.body.id;
    await pool.query("UPDATE central_subscription_groups SET status='active',seat_limit=6,valid_until=now()+interval '1 day' WHERE id=$1",[id]);
    assert.equal((await call("family-write",{id,operation:"invite",email:otherEmail},login.session)).status,200);
    const owned=await call("family",undefined,login.session);
    const invitation=owned.body.groups.find((g:{id:string})=>g.id===id).invites[0].id;
    assert.equal((await call("family-write",{operation:"accept",invite:invitation},other.session)).status,200);
    assert.ok(BigInt((await call("drive/usage",undefined,other.session)).body.limit_bytes)>=1073741824000n);
    assert.equal((await call("family-write",{id,operation:"remove",member:otherSession.body.user.id},login.session)).status,200);
    assert.ok(BigInt((await call("drive/usage",undefined,other.session)).body.limit_bytes)<1073741824000n);
    await pool.query("UPDATE central_subscription_groups SET status='canceled',valid_until=now() WHERE id=$1",[id]);
  });

  await t.test("the Account catalog shows public destinations and only the owner's subscriptions", async () => {
    assert.equal((await call("services")).status, 401);
    const drivePlan = "drive-" + randomUUID();
    const syncPlan = "sync-" + randomUUID();
    await pool.query("INSERT INTO plans (id, quota_bytes, service_key) VALUES ($1, 100, 'drive'), ($2, 100, 'sync')", [drivePlan, syncPlan]);
    await pool.query("INSERT INTO subscriptions (owner_id, plan_id, status) VALUES ($1, $2, 'active'), ($1, $3, 'trialing')",
      [user.id, drivePlan, syncPlan]);
    const {body: {services}} = await call("services", undefined, login.session);
    assert.equal(services.length, 12);
    const service = (key: string) => services.find((item: {key: string}) => item.key === key);
    assert.equal(service("drive").url, "/drive");
    assert.deepEqual(service("drive").subscriptions, [{planId: drivePlan, status: "active"}]);
    assert.equal(service("music").url, "/drive?view=music");
    assert.equal(service("sync").url, "/sync");
    assert.equal(service("sync").infoUrl, "/#service-sync");
    const syncPage = await fetch(base + "/sync");
    assert.equal(syncPage.status,200);
    const syncHtml=await syncPage.text();
    assert.match(syncHtml,/href="#sync-policy"[^>]*>Sync policies/);
    assert.match(syncHtml,/id="sync-policy"/);
    assert.doesNotMatch(syncHtml,/href="\/account#security-heading"/);
    const transferPage=await fetch(base+"/transfer");
    assert.equal(transferPage.status,200);
    assert.match(await transferPage.text(),/id="upload-transfer-file"/);

    assert.deepEqual(service("sync").subscriptions, [{planId: syncPlan, status: "trialing"}]);
    const otherServices = (await call("services", undefined, other.session)).body.services;
    assert.ok(otherServices.every((item: {subscriptions: unknown[]}) => !item.subscriptions.length));
    const home = await (await fetch(base)).text();
    for (const item of services) assert.ok(home.includes('id="service-' + (item.key === "backup" ? "sync" : item.key) + '"'));
    assert.equal(service("backup").url, "/sync");
    assert.equal(service("backup").infoUrl, "/#service-sync");
  });

  await t.test("Drive folders stay private and concurrent siblings cannot duplicate names", async () => {
    assert.equal((await fetch(base + "/drive")).status, 200);
    assert.equal((await call("drive/folders")).status, 401);
    assert.equal((await call("drive/create", {name: "Projects"}, login.session, "https://other.example")).status, 403);
    const creates = await Promise.all([
      call("drive/create", {name: "Projects"}, login.session),
      call("drive/create", {name: "projects"}, login.session),
    ]);
    assert.deepEqual(creates.map(result => result.status).sort(), [201, 409]);
    const parent = creates.find(result => result.status === 201)!.body.folder;
    const child = await call("drive/create", {name: "Drafts", parentId: parent.id}, login.session);
    assert.equal(child.status, 201);
    assert.equal((await call("drive/rename", {id: child.body.folder.id, name: "Final"}, login.session)).status, 200);
    const listing = await call("drive/folders?folder=" + parent.id, undefined, login.session);
    assert.deepEqual(listing.body.folders.map((folder: {name: string}) => folder.name), ["Final"]);
    assert.equal(listing.body.folder.id, parent.id);
    assert.equal((await call("drive/folders?folder=" + parent.id, undefined, other.session)).status, 404);
    assert.equal((await call("drive/create", {name: "Other", parentId: parent.id}, other.session)).status, 404);
    assert.equal((await call("drive/rename", {id: parent.id, name: "Other"}, other.session)).status, 404);
    assert.deepEqual((await call("drive/folders", undefined, other.session)).body.folders, []);
    assert.deepEqual((await call("drive/folders", undefined, login.session)).body.folders.map(
      (folder: {id: string}) => folder.id,
    ), [parent.id]);
  });

  await t.test("empty folders can be deleted without deleting children or crossing accounts", async () => {
    assert.equal((await call("drive/delete-folder", {id: randomUUID()})).status, 401);
    const create = await call("drive/create", {name: "Temporary"});
    assert.equal(create.status, 401);
    const {body: {folder}} = await call("drive/create", {name: "Temporary"}, login.session);
    const {body: {folder: child}} = await call("drive/create",
      {name: "Keep", parentId: folder.id}, login.session);
    assert.equal((await call("drive/delete-folder", {id: child.id}, other.session)).status, 404);
    assert.equal((await call("drive/delete-folder", {id: folder.id}, login.session)).status, 409);
    assert.equal((await call("drive/delete-folder", {id: child.id}, login.session)).status, 200);
    assert.equal((await call("drive/delete-folder", {id: folder.id}, login.session)).status, 200);
    assert.equal((await call("drive/folders?folder=" + folder.id, undefined, login.session)).status, 404);
  });

  await t.test("Drive file retries, private downloads, failed storage and quotas", async t => {
    async function upload(id: string, name: string, contents: string, folder?: string) {
      const query = new URLSearchParams({upload: id});
      if (folder) query.set("folder", folder);
      return fetch(base + "/api/account/drive/upload?" + query, {
        method: "POST",
        headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
          "X-Zunko-File-Name": encodeURIComponent(name)},
        body: contents,
      });
    }
    async function download(id: string, cookie: string | undefined) {
      return fetch(base + "/api/account/drive/download?" + new URLSearchParams({id}), {
        headers: cookie ? {Cookie: cookie} : {},
        redirect: "manual",
      });
    }

    const id = randomUUID();
    const {body: {folders: [folder]}} = await call("drive/folders", undefined, login.session);
    const first = await upload(id, "Notes – June.txt", "hello", folder.id);
    assert.equal(first.status, 201);
    assert.equal((await first.json()).file.bytes, "5");
    assert.equal((await upload(id, "Notes – June.txt", "hello", folder.id)).status, 200);
    const transferUsage=()=>pool.query<{used:string}>("SELECT used::text AS used FROM central_feature_usage WHERE owner_id=$1 AND feature_key='transfer.bytes' AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date",[user.id]);
    assert.equal((await transferUsage()).rows[0]?.used,"5");
    assert.equal(objects.size, 1);
    assert.equal([...objects.values()][0].toString(), "hello");
    const listing = await call("drive/files?folder=" + folder.id, undefined, login.session);
    assert.deepEqual(listing.body.files.map((file: {name: string}) => file.name), ["Notes – June.txt"]);
    assert.deepEqual((await call("drive/files", undefined, other.session)).body.files, []);
    const response = await download(id, login.session);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("cache-control"),"private, no-store");
    assert.equal((await transferUsage()).rows[0]?.used,"10");
    assert.equal(new URL(response.headers.get("location")!).searchParams.get("name"), "Notes – June.txt");
    assert.equal((await download(id, other.session)).status, 404);
    assert.equal((await download(id, undefined)).status, 401);

    await t.test("rename, Trash and restore preserve folder ownership and quota", async () => {
      const rename = await call("drive/rename-file", {id, name: "  Final notes.txt  "}, login.session);
      assert.equal(rename.status, 200);
      assert.equal(rename.body.file.name, "Final notes.txt");
      assert.equal((await call("drive/rename-file", {id, name: "Wrong owner"}, other.session)).status, 404);
      assert.equal((await call("drive/rename-file", {id, name: "bad/name"}, login.session)).status, 400);
      assert.equal((await call("drive/trash-file", {id}, other.session)).status, 404);
      assert.equal((await call("drive/trash-file", {id}, login.session, "https://other.example")).status, 403);

      const trashed = await call("drive/trash-file", {id}, login.session);
      assert.equal(trashed.status, 200);
      assert.ok(trashed.body.file.deleted_at);
      assert.equal((await call("drive/trash-file", {id}, login.session)).body.file.deleted_at, trashed.body.file.deleted_at);
      assert.equal((await call("drive/delete-folder", {id: folder.id}, login.session)).status, 409);
      assert.equal((await download(id, login.session)).status, 404);
      assert.deepEqual((await call("drive/files?folder=" + folder.id, undefined, login.session)).body.files, []);
      const trash = await call("drive/files?view=trash", undefined, login.session);
      assert.deepEqual(trash.body.files.map((file: {id: string}) => file.id), [id]);
      assert.deepEqual((await call("drive/files?view=trash", undefined, other.session)).body.files, []);
      assert.equal((await call("drive/restore-file", {id}, other.session)).status, 404);
      assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "5");
      assert.equal((await call("drive/usage", undefined, other.session)).body.used_bytes, "0");

      const restored = await call("drive/restore-file", {id}, login.session);
      assert.equal(restored.status, 200);
      assert.equal(restored.body.file.folder_id, folder.id);
      assert.equal(restored.body.file.deleted_at, null);
      assert.equal((await call("drive/restore-file", {id}, login.session)).status, 200);
      const recovered = await download(id, login.session);
      assert.equal(recovered.status, 303);
      assert.equal(new URL(recovered.headers.get("location")!).searchParams.get("name"), "Final notes.txt");
      assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "5");
      assert.equal(objects.size, 1);
    });

    await t.test("share links grant scoped, expiring access and Trash revokes them", async () => {
      const page = await fetch(base + "/share");
      assert.equal(page.status, 200);
      assert.equal(page.headers.get("referrer-policy"), "no-referrer");
      assert.match(await page.text(), /Download a shared file/);
      assert.equal((await call("drive/share", {id})).status, 401);
      assert.equal((await call("drive/share", {id}, other.session)).status, 404);
      assert.equal((await call("drive/revoke-share", {id}, other.session)).status, 404);

      async function share() {
        const result = await call("drive/share", {id}, login.session);
        assert.equal(result.status, 200);
        const url = new URL(result.body.url);
        assert.equal(url.origin, origin);
        assert.equal(url.pathname, "/share");
        assert.equal(url.search, "");
        assert.ok(Date.parse(result.body.expiresAt) > Date.now());
        return url.hash.slice(1);
      }

      const firstToken = await share();
      const {rows: [link]} = await pool.query("SELECT token_hash FROM share_links WHERE file_id = $1", [id]);
      assert.match(link.token_hash, /^[0-9a-f]{64}$/);
      assert.notEqual(link.token_hash, firstToken);
      const recipient = await call("drive/shared-download", {token: firstToken});
      assert.equal(recipient.status, 200);
      assert.equal(new URL(recipient.body.url).searchParams.get("name"), "Final notes.txt");
      assert.equal((await call("drive/shared-download", {token: firstToken}, undefined, "https://other.example")).status, 403);
      assert.equal((await call("drive/shared-download", {token: randomUUID()})).status, 404);

      const replaced = await share();
      assert.notEqual(replaced, firstToken);
      assert.equal((await call("drive/shared-download", {token: firstToken})).status, 404);
      await pool.query("UPDATE share_links SET expires_at = now() - interval '1 second' WHERE file_id = $1", [id]);
      assert.equal((await call("drive/shared-download", {token: replaced})).status, 404);

      const revoked = await share();
      const listing = await call("drive/files?folder=" + folder.id, undefined, login.session);
      assert.equal(listing.body.files[0].shared, true);
      assert.equal((await call("drive/revoke-share", {id}, login.session)).status, 200);
      assert.equal((await call("drive/shared-download", {token: revoked})).status, 404);

      const trashed = await share();
      assert.equal((await call("drive/trash-file", {id}, login.session)).status, 200);
      assert.equal((await call("drive/share", {id}, login.session)).status, 404);
      assert.equal((await call("drive/shared-download", {token: trashed})).status, 404);
      assert.equal((await call("drive/restore-file", {id}, login.session)).status, 200);
      assert.equal((await call("drive/shared-download", {token: trashed})).status, 404);
      const restored = await call("drive/files?folder=" + folder.id, undefined, login.session);
      assert.equal(restored.body.files[0].shared, false);
    });

    await t.test("moving files and folders preserves hierarchy, sharing and search boundaries", async () => {
      const createFolder = async (name: string, parentId?: string, session = login.session) => {
        const created = await call("drive/create", {name, parentId}, session);
        assert.equal(created.status, 201);
        return created.body.folder.id;
      };
      const destination = await createFolder("Archive");
      const child = await createFolder("Reports 100%", folder.id);
      const nested = await createFolder("2026", child);
      const outside = await createFolder("Hidden archive", undefined, other.session);
      const moveFolder = (id: string, parentId: string | null) => call("drive/move-folder", {id, parentId}, login.session);
      const moveFile = (parentId: string | null) => call("drive/move-file", {id, parentId}, login.session);
      assert.equal((await moveFolder(child, child.toUpperCase())).status, 409);
      assert.equal((await moveFolder(child, nested)).status, 409);
      assert.equal((await moveFolder(child, outside)).status, 404);
      assert.equal((await moveFolder(outside, destination)).status, 404);
      const duplicate = await createFolder("reports 100%", destination);
      assert.equal((await moveFolder(child, destination)).status, 409);
      assert.equal((await moveFolder(duplicate, null)).status, 200);
      assert.equal((await moveFolder(child, destination)).status, 200);
      const result = await call("drive/folders?folder=" + nested, undefined, login.session);
      assert.deepEqual(result.body.breadcrumbs.map((folder: {id: string}) => folder.id), [destination, child, nested]);

      const share = await call("drive/share", {id}, login.session);
      const token = new URL(share.body.url).hash.slice(1);
      assert.equal((await moveFile(outside)).status, 404);
      assert.equal((await call("drive/move-file", {id, parentId: outside}, other.session)).status, 404);
      assert.equal((await call("drive/move-file", {id}, login.session)).status, 400);
      assert.equal((await moveFile(child)).body.file.folder_id, child);
      const moveBatch = (ids: string[], parentId: string) =>
        call("drive/move-files", {ids, parentId}, login.session);
      assert.equal((await moveBatch([id, randomUUID()], destination)).status, 404);
      assert.deepEqual((await call("drive/files?folder=" + child, undefined, login.session)).body.files.map((file: {id: string}) => file.id), [id]);
      assert.equal((await moveBatch([id], outside)).status, 404);
      assert.equal((await moveBatch([id, id], destination)).body.count, 1);
      assert.equal((await moveBatch([id], child)).status, 200);
      assert.equal((await call("drive/shared-download", {token})).status, 200);
      assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "5");

      const search = (q: string, session = login.session, page = 1) => call("drive/search", {q, page}, session);
      assert.equal((await call("drive/search", {q: "notes"})).status, 401);
      const files = await search("nOtEs");
      assert.deepEqual(files.body.hits.map(({id, kind, parent_id}: {id: string; kind: string; parent_id: string}) =>
        [id, kind, parent_id]), [[id, "file", child]]);
      assert.deepEqual((await search("notes", other.session)).body.hits, []);
      assert.deepEqual((await search("notes", login.session, 2)).body.hits, []);
      assert.equal((await search("", login.session)).status, 400);
      assert.equal((await search("notes", login.session, 0)).status, 400);
      const literal = await search("%");
      assert.deepEqual(literal.body.hits.map(({id}: {id: string}) => id).sort(), [child, duplicate].sort());

      assert.equal((await call("drive/trash-file", {id}, login.session)).status, 200);
      assert.equal((await moveFile(null)).status, 404);
      assert.deepEqual((await search("notes")).body.hits, []);
      const restored = await call("drive/restore-file", {id}, login.session);
      assert.equal(restored.body.file.folder_id, child);
      assert.equal((await moveFile(null)).body.file.folder_id, null);
    });

    await t.test("a retry matches the original request after a rename and move", async () => {
      const received = await upload(id, "Notes – June.txt", "hello", folder.id);
      assert.equal(received.status, 200);
      const {file} = await received.json();
      assert.equal(file.name, "Final notes.txt");
      assert.equal(file.folder_id, null);
      assert.equal(Object.hasOwn(file, "upload_fingerprint"), false);
      assert.equal((await upload(id, "Notes – June.txt", "world", folder.id)).status, 409);
      assert.equal((await upload(id, "Notes – June.txt", "hello")).status, 409);
      assert.equal(objects.size, 1);
      assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "5");
    });

    const retry = randomUUID();
    failUpload = true;
    assert.equal((await upload(retry, "Empty.txt", "")).status, 500);
    assert.equal(objects.size, 1);
    failUpload = false;
    assert.equal((await upload(retry, "Empty.txt", "")).status, 201);
    await pool.query("UPDATE storage_quotas SET limit_bytes = used_bytes WHERE owner_id = $1", [user.id]);
    assert.equal((await upload(randomUUID(), "Over quota.txt", "x")).status, 409);
    const {rows: [quota]} = await pool.query("SELECT used_bytes FROM storage_quotas WHERE owner_id = $1", [user.id]);
    assert.equal(quota.used_bytes, "5");
    assert.equal(objects.size, 2);

    // Simulate counter drift: displayed usage and the next reservation must use
    // the actual stored-object ledger, not the stale cached counter.
    await pool.query("UPDATE storage_quotas SET used_bytes=999,limit_bytes=1000 WHERE owner_id=$1", [user.id]);
    assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "5");
    assert.equal((await upload(randomUUID(), "After reconciliation.txt", "x")).status, 201);
    const {rows:[reconciled]}=await pool.query("SELECT used_bytes FROM storage_quotas WHERE owner_id=$1", [user.id]);
    assert.equal(reconciled.used_bytes, "6");
  });

  await t.test("file history preserves bytes, permissions, links and quota across replacements and restores", async () => {
    const {body: {files}} = await call("drive/files", undefined, login.session);
    const file = files.find((item: {name: string}) => item.name === "Final notes.txt");
    const id = file.id;
    const history = (session = login.session) => call("drive/versions?id=" + id, undefined, session);
    const first = (await history()).body.versions[0];
    assert.ok(first.current);
    assert.equal(first.bytes, "5");
    assert.equal((await history(other.session)).status, 404);
    assert.equal((await call("drive/versions?id=" + id)).status, 401);
    await pool.query("UPDATE file_versions SET revision = NULL WHERE id = $1", [first.id]);
    await pool.query("UPDATE storage_quotas SET limit_bytes = 12 WHERE owner_id = $1", [user.id]);

    function replace(upload: string, contents: string, session = login.session) {
      const query = new URLSearchParams({upload, replace: id});
      return fetch(base + "/api/account/drive/upload?" + query, {
        method: "POST",
        headers: {Origin: origin, Cookie: session!, "Content-Type": "application/octet-stream"},
        body: contents,
      });
    }
    function download(version: string, session = login.session) {
      const query = new URLSearchParams({id, version});
      return fetch(base + "/api/account/drive/download?" + query, {
        headers: {Cookie: session!},
        redirect: "manual",
      });
    }

    const share = await call("drive/share", {id}, login.session);
    const token = new URL(share.body.url).hash.slice(1);
    async function sharedContents() {
      const result = await call("drive/shared-download", {token});
      assert.equal(result.status, 200);
      return new URL(result.body.url).searchParams.get("contents");
    }
    assert.equal(await sharedContents(), "hello");
    assert.equal((await replace(randomUUID(), "private", other.session)).status, 404);

    const requestId = randomUUID();
    const readTransferUsage=async()=>BigInt((await pool.query<{used:string}>("SELECT used::text AS used FROM central_feature_usage WHERE owner_id=$1 AND feature_key='transfer.bytes' AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date",[user.id])).rows[0]?.used??"0");
    const transferBeforeReplace=await readTransferUsage();
    failUpload = true;
    assert.equal((await replace(requestId, "updated")).status, 500);
    failUpload = false;
    assert.equal(await readTransferUsage(),transferBeforeReplace);
    assert.equal((await history()).body.versions.length, 1);
    assert.equal((await replace(requestId, "updated")).status, 201);
    const transferAfterReplace=await readTransferUsage();
    assert.equal(transferAfterReplace,transferBeforeReplace+7n);
    assert.equal((await replace(requestId, "updated")).status, 200);
    assert.equal(await readTransferUsage(),transferAfterReplace);
    assert.equal((await replace(requestId, "changed")).status, 409);
    assert.equal((await replace(randomUUID(), "x")).status, 409);
    assert.equal(await sharedContents(), "updated");

    const {body: {versions: [second, old]}} = await history();
    assert.equal(second.current, true);
    assert.equal(old.id, first.id);
    assert.equal(old.current, false);
    const previous = await download(first.id);
    assert.equal(previous.status, 303);
    assert.equal(new URL(previous.headers.get("location")!).searchParams.get("contents"), "hello");
    assert.equal((await download(first.id, other.session)).status, 404);
    assert.equal((await download(randomUUID())).status, 404);

    const restore = {id, versionId: first.id, requestId: randomUUID()};
    assert.equal((await call("drive/restore-version", restore, other.session)).status, 404);
    const result = await call("drive/restore-version", restore, login.session);
    assert.equal(result.status, 200);
    assert.equal((await call("drive/restore-version", restore, login.session)).body.versionId, result.body.versionId);
    assert.equal((await call("drive/restore-version", {...restore, versionId: second.id}, login.session)).status, 409);
    const final = (await history()).body.versions;
    assert.deepEqual(final.map((item: {id: string}) => item.id), [result.body.versionId, second.id, first.id]);
    assert.equal(final[0].current, true);
    assert.equal(await sharedContents(), "hello");
    assert.equal((await call("drive/usage", undefined, login.session)).body.used_bytes, "12");
    assert.equal(objects.size, 3);

    await call("drive/trash-file", {id}, login.session);
    assert.equal((await history()).status, 404);
    assert.equal((await download(first.id)).status, 404);
    assert.equal((await call("drive/restore-version", restore, login.session)).status, 404);
    assert.equal((await replace(randomUUID(), "updated")).status, 404);
  });

  await t.test("bulk Trash and restore are atomic and sorting applies on the server", async () => {
    const trash = await call("drive/files?view=trash", undefined, login.session);
    const id = trash.body.files.find((file: {name: string}) => file.name === "Final notes.txt").id;
    assert.equal((await call("drive/restore-files", {ids: [id]}, login.session)).status, 200);
    const share = await call("drive/share", {id}, login.session);
    const token = new URL(share.body.url).hash.slice(1);
    for (const [sort, names] of [
      ["size-desc", ["Final notes.txt", "Empty.txt"]],
      ["size-asc", ["Empty.txt", "Final notes.txt"]],
      ["name-desc", ["Final notes.txt", "Empty.txt"]],
      ["name-asc", ["Empty.txt", "Final notes.txt"]],
    ] as const) {
      const listing = await call("drive/files?sort=" + sort, undefined, login.session);
      assert.deepEqual(listing.body.files.map((file: {name: string}) => file.name), names);
    }
    const {body: {files}} = await call("drive/files", undefined, login.session);
    const ids = files.map((file: {id: string}) => file.id);
    assert.equal((await call("drive/trash-files", {ids: [id, randomUUID()]}, login.session)).status, 404);
    assert.equal((await call("drive/trash-files", {ids}, other.session)).status, 404);
    assert.equal((await call("drive/shared-download", {token})).status, 200);
    assert.equal((await call("drive/trash-files", {ids: []}, login.session)).status, 400);
    assert.equal((await call("drive/trash-files", {ids: [...ids, id.toUpperCase()]}, login.session)).body.count, 2);
    assert.equal((await call("drive/shared-download", {token})).status, 404);
    assert.deepEqual((await call("drive/files", undefined, login.session)).body.files, []);
    assert.equal((await call("drive/restore-files", {ids}, login.session)).body.count, 2);
    assert.equal((await call("drive/files", undefined, login.session)).body.files.length, 2);
    assert.equal((await call("drive/shared-download", {token})).status, 404);
  });

  await t.test("music lists and plays only the owner's active audio", async () => {
    const {body: {folders: [folder]}} = await call("drive/folders", undefined, login.session);
    await pool.query("UPDATE storage_quotas SET limit_bytes = 100 WHERE owner_id = $1", [user.id]);
    const id = randomUUID();
    const upload = await fetch(base + "/api/account/drive/upload?" + new URLSearchParams({upload: id, folder: folder.id}), {
      method: "POST",
      headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
        "X-Zunko-File-Name": "Demo.WAV"},
      body: "test audio",
    });
    assert.equal(upload.status, 201);

    const music = await call("drive/files?view=music", undefined, login.session);
    assert.deepEqual(music.body.files.map((file: {id: string; playable: boolean}) => [file.id, file.playable]), [[id, true]]);
    assert.deepEqual((await call("drive/files?view=music", undefined, other.session)).body.files, []);
    const {body: {files: [document]}} = await call("drive/files", undefined, login.session);
    assert.equal(document.playable, false);

    function listen(fileId: string, session?: string) {
      return fetch(base + "/api/account/drive/listen?" + new URLSearchParams({id: fileId}), {
        headers: session ? {Cookie: session} : {},
        redirect: "manual",
      });
    }
    assert.equal((await listen(id)).status, 401);
    assert.equal((await listen(id, other.session)).status, 404);
    assert.equal((await listen(document.id, login.session)).status, 415);
    const response = await listen(id, login.session);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    assert.equal(await response.text(), "test audio");
    assert.equal((await call("drive/trash-file", {id}, login.session)).status, 200);
    assert.equal((await listen(id, login.session)).status, 404);
    assert.deepEqual((await call("drive/files?view=music", undefined, login.session)).body.files, []);
  });

  await t.test("Videos lists only supported files and playback requires the owner", async () => {
    const {body: {folders: [folder]}} = await call("drive/folders", undefined, login.session);
    const id = randomUUID();
    const upload = await fetch(base + "/api/account/drive/upload?" + new URLSearchParams({upload: id, folder: folder.id}), {
      method: "POST",
      headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
        "X-Zunko-File-Name": "Road trip.WEBM"},
      body: "test video",
    });
    assert.equal(upload.status, 201);
    const videos = await call("drive/files?view=videos", undefined, login.session);
    assert.deepEqual(videos.body.files.map((file: {id: string; video_playable: boolean; playable: boolean}) =>
      [file.id, file.video_playable, file.playable]), [[id, true, false]]);
    assert.deepEqual((await call("drive/files?view=videos", undefined, other.session)).body.files, []);

    async function watch(fileId: string, session?: string, action = "watch") {
      return fetch(base + "/api/account/drive/" + action + "?" + new URLSearchParams({id: fileId}), {
        headers: session ? {Cookie: session} : {},
        redirect: "manual",
      });
    }
    const stream = await watch(id, login.session);
    assert.equal(stream.status, 303);
    assert.equal(new URL(stream.headers.get("location")!).searchParams.get("contentType"), "video/webm");
    assert.equal((await watch(id)).status, 401);
    assert.equal((await watch(id, other.session)).status, 404);
    assert.equal((await watch(id, login.session, "listen")).status, 415);
    const {body: {files: [document]}} = await call("drive/files", undefined, login.session);
    assert.equal((await watch(document.id, login.session)).status, 415);
    await call("drive/trash-file", {id}, login.session);
    assert.equal((await watch(id, login.session)).status, 404);
    assert.deepEqual((await call("drive/files?view=videos", undefined, login.session)).body.files, []);
  });

  await t.test("image previews issue owner-only links for raster images", async () => {
    const id = randomUUID();
    const uploaded = await fetch(base + "/api/account/drive/upload?" + new URLSearchParams({upload: id}), {
      method: "POST",
      headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
        "X-Zunko-File-Name": "Coast.PNG"},
      body: "mock raster image",
    });
    assert.equal(uploaded.status, 201);
    const {body: {files}} = await call("drive/files", undefined, login.session);
    const image = files.find((file: {id: string}) => file.id === id);
    assert.equal(image.image_preview, true);
    const otherFile = files.find((file: {id: string}) => file.id !== id);
    assert.equal(otherFile.image_preview, false);
    async function preview(fileId: string, session?: string) {
      return fetch(base + "/api/account/drive/preview?" + new URLSearchParams({id: fileId}), {
        headers: session ? {Cookie: session} : {},
        redirect: "manual",
      });
    }
    assert.equal((await preview(id)).status, 401);
    assert.equal((await preview(id, other.session)).status, 404);
    assert.equal((await preview(otherFile.id, login.session)).status, 415);
    const response = await preview(id, login.session);
    assert.equal(response.status, 303);
    assert.equal(new URL(response.headers.get("location")!).searchParams.get("contentType"), "image/png");
    await call("drive/trash-file", {id}, login.session);
    assert.equal((await preview(id, login.session)).status, 404);
  });

  await t.test("PDF previews are owner-only and use the inline PDF content type", async () => {
    const id = randomUUID();
    const upload = await fetch(base + "/api/account/drive/upload?" + new URLSearchParams({upload: id}), {
      method: "POST",
      headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
        "X-Zunko-File-Name": "Document.PDF"},
      body: "%PDF-1.7",
    });
    assert.equal(upload.status, 201);
    const {body: {files}} = await call("drive/files", undefined, login.session);
    assert.equal(files.find((file: {id: string}) => file.id === id).pdf_preview, true);
    const readPdf = (session: string, fileId = id) =>
      fetch(base + "/api/account/drive/read-pdf?" + new URLSearchParams({id: fileId}), {
        headers: {Cookie: session}, redirect: "manual",
      });
    assert.equal((await readPdf(other.session!)).status, 404);
    const otherFile = files.find((file: {id: string; pdf_preview: boolean}) => !file.pdf_preview);
    assert.equal((await readPdf(login.session!, otherFile.id)).status, 415);
    const preview = await readPdf(login.session!);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("content-type"), "application/pdf");
    assert.equal(await preview.text(), "%PDF-1.7");
    await call("drive/trash-file", {id}, login.session);
    assert.equal((await readPdf(login.session!)).status, 404);
  });

  await t.test("playlists are private, ordered, typed, and safe to edit", async () => {
    async function upload(name: string) {
      const id = randomUUID();
      const response = await fetch(base + "/api/account/drive/upload?" + new URLSearchParams({upload: id}), {
        method: "POST",
        headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream",
          "X-Zunko-File-Name": encodeURIComponent(name)},
        body: "test",
      });
      assert.equal(response.status, 201);
      return id;
    }

    const first = await upload("First.wav");
    const second = await upload("Second.mp3");
    const clip = await upload("Clip.webm");
    const later = await upload("Later.wav");
    const rejected = await call("drive/create-playlist", {kind: "audio", name: "Road trip", fileId: clip}, login.session);
    assert.equal(rejected.status, 404);
    const created = await call("drive/create-playlist", {kind: "audio", name: "Road trip", fileId: second}, login.session);
    assert.equal(created.status, 200);
    const id = created.body.playlist.id;
    const add = (fileId: string, session = login.session) => call("drive/add-playlist-file", {id, fileId}, session);
    const details = (session = login.session) => call("drive/playlist?id=" + id, undefined, session);
    assert.equal((await add(first, other.session)).status, 404);
    const batch = (fileIds: string[]) => call("drive/add-playlist-file", {id, fileIds}, login.session);
    assert.equal((await batch([first, clip])).status, 404);
    assert.equal((await details()).body.items.length, 1);
    assert.equal((await batch([first, later, first])).status, 200);
    assert.equal((await add(first)).status, 200);
    assert.equal((await add(clip)).status, 404);
    assert.equal((await details(other.session)).status, 404);
    assert.deepEqual((await call("drive/playlists?kind=audio", undefined, other.session)).body.playlists, []);
    assert.equal((await call("drive/create-playlist", {kind: "audio", name: "road trip"}, login.session)).status, 409);
    assert.equal((await call("drive/create-playlist", {kind: "video", name: "Road trip", fileId: clip}, login.session)).status, 200);

    const playlistItems=(await details()).body.items;
    for(const item of playlistItems){assert.match(item.version_id,/^[0-9a-f-]{36}$/i);assert.deepEqual(item.tags,{});}
    assert.deepEqual(playlistItems.map(({id,name,available}: {id:string;name:string;available:boolean})=>({id,name,available})), [
      {id: second, name: "Second.mp3", available: true},
      {id: first, name: "First.wav", available: true},
      {id: later, name: "Later.wav", available: true},
    ]);
    await call("drive/trash-file", {id: second}, login.session);
    assert.equal((await details()).body.items[0].available, false);
    assert.equal((await call("drive/remove-playlist-file", {id, fileId: second}, login.session)).status, 200);
    assert.equal((await details()).body.items.length, 2);
    assert.equal((await call("drive/delete-playlist", {id}, other.session)).status, 404);
    assert.equal((await call("drive/delete-playlist", {id}, login.session)).status, 200);
    const {body: {files}} = await call("drive/files?view=music", undefined, login.session);
    assert.ok(files.some((file: {id: string}) => file.id === first));
  });

  await t.test("multipart uploads retry safely and clean up after quota or storage failure", async () => {
    await pool.query("UPDATE storage_quotas SET limit_bytes = $2 WHERE owner_id = $1", [user.id, maxUploadBytes]);
    const id = randomUUID();
    const body = Buffer.alloc(8 * 1024 * 1024 + 123, 7);
    const upload = (requestId: string, replace?: string) => {
      const query = new URLSearchParams({upload: requestId});
      if (replace) query.set("replace", replace);
      return fetch(base + "/api/account/drive/upload?" + query, {
        method: "POST",
        headers: {Origin: origin, Cookie: login.session!, "Content-Type": "application/octet-stream", "X-Zunko-File-Name": "Large.bin"},
        body,
      });
    };
    const initial = objects.size;
    failPart = true;
    assert.equal((await upload(id)).status, 500);
    assert.equal(multipart.size, 0);
    failPart = false;
    const first = await upload(id);
    assert.equal(first.status, 201);
    assert.equal((await first.json()).file.bytes, String(body.length));
    assert.equal((await upload(id)).status, 200);
    assert.equal(objects.size, initial + 1);
    const requestId = randomUUID();
    assert.equal((await upload(requestId, id)).status, 201);
    assert.equal((await upload(requestId, id)).status, 200);
    assert.equal(objects.size, initial + 2);
    await pool.query("UPDATE storage_quotas SET limit_bytes = used_bytes WHERE owner_id = $1", [user.id]);
    assert.equal((await upload(randomUUID())).status, 409);
    assert.equal(objects.size, initial + 2);
    assert.equal(multipart.size, 0);
  });

  await t.test("account settings verify email changes, enforce unique usernames and revoke old sessions", async () => {
    const originalEmail = `${randomUUID()}@example.com`;
    const changedEmail = `${randomUUID()}@example.com`;
    const username = "test-" + randomUUID().slice(0, 16);
    await call("register", {email: originalEmail});
    await call("verify", {token: emailToken("verify", originalEmail), password});
    const active = await call("login", {email: originalEmail, password});
    const profile = {name: "  Jamie Smith  ", username: username.toUpperCase()};
    assert.equal((await call("update-profile", profile)).status, 401);
    const edited = await call("update-profile", profile, active.session);
    assert.equal(edited.status, 200);
    assert.equal(edited.body.user.name, "Jamie Smith");
    assert.equal(edited.body.user.username, username);
    assert.equal((await call("update-profile", profile, other.session)).status, 409);
    assert.equal((await call("update-profile", {...profile, username: "invalid name"}, active.session)).status, 400);
    const another = await call("login", {identifier: profile.username, password});
    assert.ok(another.session);

    assert.equal((await call("request-email-change", {email: changedEmail, password: "wrong password"}, active.session)).status, 401);
    assert.equal((await call("request-email-change", {email: otherEmail, password}, active.session)).status, 409);
    assert.equal((await call("request-email-change", {email: changedEmail, password}, active.session)).status, 200);
    assert.equal((await call("session", undefined, active.session)).body.user.email, originalEmail);
    assert.equal((await call("login", {email: changedEmail, password})).status, 401);
    const confirmation = emailToken("change-email", changedEmail);
    const results = await Promise.all([
      call("change-email", {token: confirmation}, active.session),
      call("change-email", {token: confirmation}, active.session),
    ]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
    const {body: {user: changed}} = await call("session", undefined, active.session);
    assert.equal(changed.id, edited.body.user.id);
    assert.equal(changed.email, changedEmail);
    assert.equal((await call("session", undefined, another.session)).status, 401);
    assert.equal((await call("login", {email: originalEmail, password})).status, 401);

    const prior = await call("login", {email: changedEmail, password});
    await call("forgot", {email: changedEmail});
    const oldReset = emailToken("reset", changedEmail);
    assert.equal((await call("change-password", {password, newPassword}, active.session)).status, 200);
    assert.equal((await call("session", undefined, active.session)).status, 200);
    assert.equal((await call("session", undefined, prior.session)).status, 401);
    assert.equal((await call("reset", {token: oldReset, password}, active.session)).status, 400);
    assert.equal((await call("login", {identifier: username, password})).status, 401);
    assert.equal((await call("login", {identifier: username, password: newPassword})).status, 200);
  });

  await t.test("Trash retention and Delete all reclaim storage only for eligible files", async () => {
    const {body: initial} = await call("drive/settings", undefined, login.session);
    assert.deepEqual(initial, {trashRetentionDays: null, filesEnabled: true});
    assert.equal((await call("drive/settings", {trashRetentionDays: 1}, login.session)).status, 400);
    assert.equal((await call("drive/settings", {trashRetentionDays: 7}, login.session)).status, 200);
    assert.equal((await call("drive/settings", undefined, login.session)).body.trashRetentionDays, 7);
    assert.equal((await call("drive/empty-trash", {confirm: false}, login.session)).status, 400);
    const accountFile = (await call("drive/files", undefined, login.session)).body.files[0];
    assert.ok(accountFile);
    const usage = BigInt((await call("drive/usage", undefined, login.session)).body.used_bytes);
    await call("drive/trash-file", {id: accountFile.id}, login.session);
    await pool.query("UPDATE files SET deleted_at = now() - interval '8 days' WHERE id = $1", [accountFile.id]);
    await sweepExpiredTrash(pool);
    assert.equal((await call("drive/restore-file", {id: accountFile.id}, login.session)).status, 404);
    assert.ok(BigInt((await call("drive/usage", undefined, login.session)).body.used_bytes) < usage);
    assert.equal((await call("drive/empty-trash", {confirm: true}, other.session)).body.count, 0);
    const deleted = await call("drive/empty-trash", {confirm: true}, login.session);
    assert.ok(deleted.body.count > 0);
    assert.deepEqual((await call("drive/files?view=trash", undefined, login.session)).body.files, []);
    await removeQueuedObjects(pool, {async remove(key) {objects.delete(key);}});
    const {rows: [pending]} = await pool.query("SELECT count(*)::int AS count FROM pending_r2_deletions");
    assert.equal(pending.count, 0);
  });

  await t.test("central admin actions require allowlisted accounts and preserve subscribed storage", async t => {
    const previous = process.env.ZUNKO_ADMIN_EMAILS;
    process.env.ZUNKO_ADMIN_EMAILS = email.toUpperCase();
    t.after(() => {
      if (previous === undefined) delete process.env.ZUNKO_ADMIN_EMAILS;
      else process.env.ZUNKO_ADMIN_EMAILS = previous;
    });
    t.after(() => pool.query("DELETE FROM feature_flags WHERE key IN ('maintenance:music','maintenance:transfer')"));
    const id = otherSession.body.user.id;
    const details = () => call("admin/account?" + new URLSearchParams({id}), undefined, login.session);
    const action = (fields: object) => call("admin/action", {id, ...fields}, login.session);
    const adminPage = await fetch(base + "/admin");
    assert.equal(adminPage.status, 200);
    const adminHtml = await adminPage.text();
    assert.match(adminHtml, /class="admin-nav"/);
    assert.doesNotMatch(adminHtml, /zunko-global-rail|zunko-bottom-nav|site-nav\.js/);
    assert.equal((await call("admin/overview")).status, 401);
    assert.equal((await call("admin/overview", undefined, other.session)).status, 403);
    assert.equal((await call("office/admin", undefined, login.session)).status, 403);
    assert.equal((await call("admin/action", {id, action:"suspend"}, login.session, "https://other.example")).status, 403);
    assert.equal((await call("admin/action", {id, action:"suspend"}, other.session)).status, 403);
    assert.equal((await call("admin/overview", undefined, login.session)).status, 200);
    assert.equal((await action({action:"account-tier",tier:"invalid"})).status,400);
    for (const tier of ["premium","ultimate","free"]) {
      assert.equal((await action({action:"account-tier",tier})).status,200);
      const {body}=await details();
      assert.equal(body.access.tier,tier);
      if(tier!=="free")assert.ok(body.access.bundles.includes(tier));
    }
    assert.equal((await action({action:"account-feature",feature:"unknown",mode:"off"})).status,400);
    for(const mode of ["off","on","default"]){
      assert.equal((await action({action:"account-feature",feature:"drive.download",mode})).status,200);
      const {body}=await details();
      assert.equal(body.access.features.find((f:{key:string})=>f.key==="drive.download").override,mode==="default"?null:mode==="on");
    }
    const {body:initial}=await details();
    const restrictions={action:"account-policy",readOnly:true,blocked:["music"],requireTotp:false,revision:initial.extras.security.admin_policy_revision};
    assert.equal((await action(restrictions)).status,200);
    assert.equal((await action(restrictions)).status,409);
    assert.equal((await call("drive/files?view=music",undefined,other.session)).status,403);
    assert.equal((await call("drive/settings",{days:30},other.session)).status,403);
    assert.equal((await action({...restrictions,readOnly:false,blocked:[],revision:restrictions.revision+1})).status,200);
    assert.equal((await action({action:"account-note",note:"Private support history"})).status,200);
    assert.equal((await details()).body.extras.notes[0].note,"Private support history");
    const {body:matches} = await call("admin/accounts?" + new URLSearchParams({q:otherEmail}), undefined, login.session);
    assert.deepEqual(matches.accounts.map((account: {id:string}) => account.id), [id]);

    const upload = await fetch(base + "/api/account/drive/upload?upload=" + randomUUID(), {
      method:"POST", headers:{Origin:origin,Cookie:other.session!,"Content-Type":"application/octet-stream","X-Zunko-File-Name":"Admin-fixture.txt"},
      body:"example",
    });
    assert.equal(upload.status, 201);
    const {file} = await upload.json();
    const transfer = await call("transfer/create", {id:file.id}, other.session);
    assert.equal(transfer.status, 200);
    const token = new URL(transfer.body.url).hash.slice(1);
    const download = () => call("drive/shared-download", {token});
    assert.equal((await download()).status, 200);
    assert.equal((await action({action:"service",service:"transfer",paused:true})).status, 200);
    assert.equal((await download()).status, 404);
    assert.equal((await action({action:"service",service:"transfer",paused:false})).status, 200);
    assert.equal((await download()).status, 200);
    assert.equal((await action({action:"revoke-transfer",transfer:transfer.body.id})).status, 200);
    assert.equal((await download()).status, 404);
    assert.equal((await action({action:"service",service:"music",paused:true})).status, 200);
    assert.equal((await call("drive/files?view=music", undefined, other.session)).status, 503);
    assert.equal((await call("drive/files", undefined, other.session)).status, 200);
    assert.equal((await action({action:"service",service:"music",paused:false})).status, 200);

    const gib = 1024 ** 3;
    assert.equal((await action({action:"quota",gib:80})).status, 200);
    await pool.query("UPDATE storage_quotas SET limit_bytes=$2 WHERE owner_id=$1", [id, 100 * gib]);
    assert.equal((await details()).body.account.limit_bytes, String(80 * gib));
    assert.equal((await call("drive/usage", undefined, other.session)).body.limit_bytes, String(80 * gib));
    assert.equal((await action({action:"quota",gib:null})).status, 200);
    assert.equal((await details()).body.account.limit_bytes, String(100 * gib));
    assert.equal((await details()).body.account.used_bytes, "7");
    assert.equal((await action({action:"office-plan",plan:"premium"})).status, 200);
    assert.equal((await details()).body.account.office_plan, "premium");

    const device = await call("sync-register", {name:"Admin fixture",platform:"windows"}, other.session);
    assert.equal(device.status, 200);
    const sync = () => fetch(base + "/api/account/sync-manifest", {headers:{Authorization:"Bearer " + device.body.token}});
    assert.equal((await sync()).status, 200);
    assert.equal((await action({action:"suspend",id:user.id})).status, 409);
    assert.equal((await action({action:"suspend"})).status, 200);
    assert.equal((await call("session", undefined, other.session)).status, 401);
    assert.equal((await call("login", {email:otherEmail,password})).status, 401);
    assert.equal((await sync()).status, 401);
    assert.equal((await action({action:"reactivate"})).status, 200);
    const renewed = await call("login", {email:otherEmail,password});
    assert.equal(renewed.status, 200);
    assert.equal((await sync()).status, 401);
    const ranked = await call("admin/accounts?sort=storage", undefined, login.session);
    assert.equal(ranked.status, 200);
    const usage = ranked.body.accounts.map((a: {used_bytes:string}) => Number(a.used_bytes));
    assert.deepEqual(usage, [...usage].sort((a,b)=>b-a));
    const emptyAudit = await call("admin/audit?q="+randomUUID(), undefined, login.session);
    assert.deepEqual(emptyAudit.body.events, []);
    const audit = await call("admin/audit?"+new URLSearchParams({q:otherEmail}), undefined, login.session);
    assert.ok(audit.body.events.some((event: {action:string}) => event.action === "admin.suspend:" + id));

    // Later lifecycle assertions still exercise an authenticated second account.
    other.session = renewed.session;
  });

  const setup = await call("totp/start", {password}, login.session);
  assert.match(setup.body.manualKey, /^[A-Z2-7]{32}$/);
  const {rows: [pending]} = await pool.query("SELECT pending_totp_secret FROM users WHERE id = $1", [user.id]);
  const secret = openSecret(pending.pending_totp_secret, key, user.id);
  const step = Math.floor(Date.now() / 30_000);
  const confirmationStep = step;
  const confirmationCode = totpAt(secret, confirmationStep);
  assert.equal((await call("totp/confirm", {password, code: confirmationCode}, login.session)).status, 200);
  assert.equal((await call("login", {email, password})).body.twoFactorRequired, true);
  assert.equal((await call("login", {email, password, code: confirmationCode})).status, 401);
  assert.equal((await call("change-password", {password, newPassword}, login.session)).status, 401);
  assert.equal((await call("request-email-change", {email: `${randomUUID()}@example.com`, password, code: confirmationCode}, login.session)).status, 401);

  assert.equal((await call("forgot", {email, next:"https://other.example"})).status, 200);
  assert.equal(new URL(sent.at(-1)!.url).search, "");
  const reset = emailToken("reset");
  await pool.query("UPDATE account_tokens SET expires_at = now() - interval '1 second' WHERE owner_id = $1", [user.id]);
  assert.equal((await call("reset", {token: reset, password: newPassword})).status, 400);
  await call("forgot", {email, next:"/admin"});
  const adminLink = new URL(sent.at(-1)!.url);
  assert.equal(adminLink.pathname, "/account");
  assert.equal(adminLink.search, "?next=%2Fadmin");
  assert.match(adminLink.hash, /^#reset=.+/);
  const validReset = emailToken("reset");
  assert.equal((await call("reset", {token: validReset, password: newPassword})).status, 200);
  assert.equal((await call("reset", {token: validReset, password})).status, 400);
  assert.equal((await call("session", undefined, login.session)).status, 401);
  assert.equal((await call("session", undefined, other.session)).status, 200);
  assert.equal((await call("login", {email, password})).status, 401);
  assert.equal((await call("login", {email, password: newPassword})).body.twoFactorRequired, true);
  const signedIn = await call("login", {email, password: newPassword, code: totpAt(secret, step + 1)});
  assert.equal(signedIn.status, 200);
  assert.ok(signedIn.session);
  assert.equal((await call("logout", {}, signedIn.session)).status, 200);
  assert.equal((await call("session", undefined, signedIn.session)).status, 401);

  for (let attempt = 0; attempt < 4; attempt++) {
    assert.equal((await call("forgot", {email: otherEmail})).status, 200);
  }
  assert.equal((await call("forgot", {email: otherEmail})).status, 429);
  await t.test("Drive transfer works for disposable Free, Starter, Plus, Premium and Ultimate accounts", async t => {
    const createdOwners: string[] = [];
    const originalObjectKeys = new Set(objects.keys());
    t.after(async () => {
      if (createdOwners.length) {
        await pool.query("DELETE FROM share_links WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM file_versions WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM files WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM storage_objects WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM storage_quotas WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM user_profiles WHERE user_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM sessions WHERE owner_id = ANY($1::uuid[])", [createdOwners]);
        await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [createdOwners]);
      }
      for (const objectKey of [...objects.keys()]) {
        if (!originalObjectKeys.has(objectKey)) objects.delete(objectKey);
      }
    });

    const plans = [
      {name: "Free", service: "drive", planKey: "free", subscription: null, allowance: 10n * 1024n ** 3n},
      {name: "Starter", service: "bundle", planKey: "plus", subscription: "bundle", allowance: 100n * 1024n ** 3n},
      {name: "Plus", service: "bundle", planKey: "premium500", subscription: "bundle", allowance: 500n * 1024n ** 3n},
      {name: "Premium", service: "bundle", planKey: "premium", subscription: "bundle", allowance: 1000n * 1024n ** 3n},
      {name: "Ultimate", service: "bundle", planKey: "ultimate", subscription: "bundle", allowance: 2000n * 1024n ** 3n},
    ] as const;

    // Seed the exact published transfer allowances into this disposable CI database.
    for (const tier of plans) {
      await pool.query(
        "INSERT INTO central_subscription_plans(service,plan_key,name,description,draft) VALUES($1,$2,$3,'CI transfer test plan',false) ON CONFLICT(service,plan_key) DO UPDATE SET draft=false",
        [tier.service, tier.planKey, "CI " + tier.name],
      );
      await pool.query(
        "INSERT INTO central_plan_features(service,plan_key,feature_key,allowed,monthly_limit) VALUES($1,$2,'transfer.bytes',true,$3) ON CONFLICT(service,plan_key,feature_key) DO UPDATE SET allowed=true,monthly_limit=EXCLUDED.monthly_limit",
        [tier.service, tier.planKey, tier.allowance.toString()],
      );
      if (tier.subscription) {
        await pool.query(
          "INSERT INTO central_bundle_entitlements(service,plan_key,application) VALUES('bundle',$1,'transfer') ON CONFLICT DO NOTHING",
          [tier.planKey],
        );
      }
    }

    let previousAllowance = 0n;
    for (const tier of plans) {
      const accountEmail = `onedock-ci-${tier.name.toLowerCase()}-${randomUUID()}@example.com`;
      assert.equal((await call("register", {email: accountEmail})).status, 200, tier.name + " registration");
      assert.equal((await call("verify", {token: emailToken("verify", accountEmail), password})).status, 200, tier.name + " verification");
      const signedIn = await call("login", {email: accountEmail, password});
      assert.equal(signedIn.status, 200, tier.name + " login");
      assert.ok(signedIn.session);
      const profile = await call("session", undefined, signedIn.session);
      const ownerId = profile.body.user.id as string;
      createdOwners.push(ownerId);

      if (tier.subscription) {
        await pool.query(
          "INSERT INTO central_bundle_subscriptions(owner_id,service,plan_key,status,source_key,source,valid_until) VALUES($1,'bundle',$2,'active',$3,'manual',now()+interval '1 day')",
          [ownerId, tier.planKey, "ci-" + tier.name + "-" + randomUUID()],
        );
      }
      await pool.query(
        "INSERT INTO storage_quotas(owner_id,limit_bytes,used_bytes) VALUES($1,1000000,0) ON CONFLICT(owner_id) DO UPDATE SET limit_bytes=1000000,used_bytes=0",
        [ownerId],
      );

      const usageInfo = await call("drive/usage", undefined, signedIn.session);
      assert.equal(usageInfo.status, 200, tier.name + " usage endpoint");
      const allowance = BigInt(String(usageInfo.body.transfer.limit_bytes));
      assert.equal(allowance, tier.allowance, tier.name + " configured transfer allowance");
      assert.ok(allowance > previousAllowance, tier.name + " allowance should increase with its plan");
      previousAllowance = allowance;

      const readTransferUsage = async () => BigInt(String((await pool.query<{used: string}>(
        "SELECT COALESCE((SELECT used::text FROM central_feature_usage WHERE owner_id=$1 AND feature_key='transfer.bytes' AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date), '0') AS used",
        [ownerId],
      )).rows[0].used));

      async function upload(uploadId: string, contents: string, replaceId?: string) {
        const query = new URLSearchParams({upload: uploadId});
        if (replaceId) query.set("replace", replaceId);
        return fetch(base + "/api/account/drive/upload?" + query, {
          method: "POST",
          headers: {
            Origin: origin,
            Cookie: signedIn.session!,
            "Content-Type": "application/octet-stream",
            "X-Zunko-File-Name": encodeURIComponent("tier-" + tier.name.toLowerCase() + ".txt"),
          },
          body: contents,
        });
      }

      const uploadId = randomUUID();
      const first = await upload(uploadId, "alpha");
      assert.equal(first.status, 201, tier.name + " initial upload");
      const firstBody = await first.json() as {file: {id: string}};
      const fileId = firstBody.file.id;
      assert.equal(await readTransferUsage(), 5n, tier.name + " initial upload metering");
      assert.equal((await upload(uploadId, "alpha")).status, 200, tier.name + " idempotent upload retry");
      assert.equal(await readTransferUsage(), 5n, tier.name + " retry must not be charged twice");

      const download = await fetch(base + "/api/account/drive/download?" + new URLSearchParams({id: fileId}), {
        headers: {Cookie: signedIn.session!},
        redirect: "manual",
      });
      assert.equal(download.status, 303, tier.name + " download redirect");
      assert.equal(download.headers.get("cache-control"), "private, no-store");
      const downloaded = await fetch(download.headers.get("location")!);
      assert.equal(downloaded.status, 200, tier.name + " storage download");
      assert.equal(await downloaded.text(), "alpha", tier.name + " downloaded bytes");
      assert.equal(await readTransferUsage(), 10n, tier.name + " download metering");

      const replacementId = randomUUID();
      const replacement = await upload(replacementId, "updated", fileId);
      assert.equal(replacement.status, 201, tier.name + " replacement upload");
      assert.equal(await readTransferUsage(), 17n, tier.name + " replacement metering");
      assert.equal((await upload(replacementId, "updated", fileId)).status, 200, tier.name + " replacement retry");
      assert.equal(await readTransferUsage(), 17n, tier.name + " replacement retry must not be charged twice");

      await pool.query(
        "INSERT INTO central_feature_usage(owner_id,feature_key,period,used) VALUES($1,'transfer.bytes',date_trunc('month',now() AT TIME ZONE 'UTC')::date,$2) ON CONFLICT(owner_id,feature_key,period) DO UPDATE SET used=EXCLUDED.used",
        [ownerId, allowance.toString()],
      );
      const beforeExhaustedUpload = objects.size;
      assert.equal((await upload(randomUUID(), "x")).status, 409, tier.name + " exhausted upload must be rejected");
      assert.equal(objects.size, beforeExhaustedUpload, tier.name + " exhausted upload must not reach storage");
      const exhaustedDownload = await fetch(base + "/api/account/drive/download?" + new URLSearchParams({id: fileId}), {
        headers: {Cookie: signedIn.session!},
        redirect: "manual",
      });
      assert.equal(exhaustedDownload.status, 409, tier.name + " exhausted download must be rejected before URL creation");
      assert.equal(await readTransferUsage(), allowance, tier.name + " exhausted allowance must remain capped");
    }
  });

});

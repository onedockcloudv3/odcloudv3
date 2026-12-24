import assert from "node:assert/strict";
import {randomBytes, randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import pg from "pg";
import {digest, token} from "../apps/api/account-crypto.ts";
import {noteContent} from "../apps/api/office-notes.ts";
import {createZunkoServer} from "../apps/api/server.ts";

const content = {
  sections: [{id:randomUUID(), heading:"Decisions", text:"Follow up on the roadmap."}],
  tasks: [{id:randomUUID(), text:"Send summary", done:true}],
};

test("Notes validates sections and checklist item IDs", () => {
  assert.deepEqual(noteContent(content), content);
  assert.throws(() => noteContent({sections:content.sections, tasks:[{...content.tasks[0], id:content.sections[0].id}]}), {status:400});
  assert.throws(() => noteContent({sections:[], tasks:[{...content.tasks[0], done:"yes"}]}), {status:400});
});

const database = process.env.ACCOUNT_TEST_DATABASE_URL;
test("Office Notes preserves notebook access, checklists, and Drive file ownership", {skip: !database && "Requires migrated PostgreSQL"}, async t => {
  const pool = new pg.Pool({connectionString:database});
  const origin = "http://localhost:3000";
  const server = createZunkoServer({
    pool, origin, key:randomBytes(32), async sendLink() {},
    storage:{
      async upload() {}, async remove() {}, async abort() {},
      async begin() {return "upload";}, async complete() {},
      async uploadPart() {return {partNumber:1, etag:"fixture"};},
      async downloadUrl() {return "https://storage.example/notes-fixture";},
      async mediaUrl() {return "https://storage.example/notes-fixture";},
    },
  }).listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
  });
  await once(server,"listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;

  async function session() {
    const {rows:[{id}]} = await pool.query<{id:string}>(
      "INSERT INTO users(email, verified_at) VALUES ($1, now()) RETURNING id", [randomUUID() + "@example.com"]);
    const value = token();
    await pool.query("INSERT INTO sessions(owner_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [id,digest(value)]);
    return {id, cookie:"zunko_session=" + value};
  }
  async function call(action: string, cookie?: string, fields?: object, from = origin) {
    const headers = new Headers();
    if (cookie) headers.set("Cookie",cookie);
    if (fields) {
      headers.set("Content-Type","application/json");
      headers.set("Origin",from);
    }
    const response = await fetch(base + "/api/account/office/notes/" + action, {
      method:fields ? "POST" : "GET", headers, body:fields && JSON.stringify(fields),
    });
    return {status:response.status, data:await response.json()};
  }
  async function upload(cookie: string, name: string) {
    const response = await fetch(base + "/api/account/drive/upload?upload=" + randomUUID(), {
      method:"POST",
      headers:{Origin:origin, Cookie:cookie, "Content-Type":"application/octet-stream", "X-Zunko-File-Name":name},
      body:"fixture",
    });
    assert.equal(response.status,201);
    return (await response.json()).file.id as string;
  }

  const owner = await session();
  const stranger = await session();
  const bookId = randomUUID();
  const createBook = {id:bookId,title:"Project notebook"};
  assert.equal((await call("notebooks")).status,401);
  assert.equal((await call("create-notebook",owner.cookie,createBook,"https://other.example")).status,403);
  const {data:{notebook}} = await call("create-notebook",owner.cookie,createBook);
  assert.equal(notebook.id,bookId);
  assert.equal((await call("create-notebook",owner.cookie,createBook)).data.notebook.id,bookId);
  assert.equal((await call("list?notebook="+bookId,stranger.cookie)).status,404);
  const renamed = await call("rename-notebook",owner.cookie,{id:bookId,revision:notebook.revision,title:"Planning"});
  assert.equal(renamed.data.notebook.title,"Planning");

  const id = randomUUID();
  const makeNote = {id,notebook:bookId,template:"meeting"};
  assert.equal((await call("create",stranger.cookie,makeNote)).status,404);
  const {data:{note}} = await call("create",owner.cookie,makeNote);
  assert.deepEqual(note.content.sections.map((section: {heading:string}) => section.heading),["Agenda","Discussion","Decisions"]);
  assert.equal((await call("create",owner.cookie,makeNote)).data.note.id,id);
  assert.equal((await call("open?id="+id,stranger.cookie)).status,404);

  const fileId = await upload(owner.cookie,"Brief.txt");
  const foreignFileId = await upload(stranger.cookie,"Private.txt");
  const changes = {id,revision:note.revision,title:"Weekly review",content,fileIds:[fileId]};
  assert.equal((await call("save",owner.cookie,{...changes,fileIds:[foreignFileId]})).status,400);
  const save = await call("save",owner.cookie,changes);
  assert.equal(save.status,200,JSON.stringify(save.data));
  assert.deepEqual(save.data.files,[{id:fileId,name:"Brief.txt"}]);
  assert.deepEqual(save.data.note.content,content);
  assert.equal((await call("save",owner.cookie,changes)).status,409);
  assert.equal((await call("list?notebook="+bookId+"&q=roadmap",owner.cookie)).data.notes[0].title,"Weekly review");
  assert.equal((await call("list?notebook="+bookId+"&q=summary",owner.cookie)).data.notes[0].id,id);

  const download = (cookie: string) => fetch(base + "/api/account/drive/download?id=" + fileId, {
    headers:{Cookie:cookie},redirect:"manual",
  });
  assert.equal((await download(owner.cookie)).status,303);
  assert.equal((await download(stranger.cookie)).status,404);
  await pool.query("UPDATE files SET deleted_at = now() WHERE owner_id = $1 AND id = $2",[owner.id,fileId]);
  assert.deepEqual((await call("open?id="+id,owner.cookie)).data.files,[{id:fileId,name:null}]);
  const retained = await call("save",owner.cookie,{...changes,revision:save.data.note.revision});
  assert.equal(retained.status,200);

  const trashed = await call("trash",owner.cookie,{id,revision:retained.data.note.revision});
  assert.equal(trashed.status,200);
  assert.deepEqual((await call("list?notebook="+bookId,owner.cookie)).data.notes,[]);
  assert.equal((await call("list?notebook="+bookId+"&trash=true",owner.cookie)).data.notes[0].id,id);
  assert.equal((await call("save",owner.cookie,{...changes,revision:trashed.data.note.revision})).status,409);
  assert.equal((await call("restore",owner.cookie,{id,revision:trashed.data.note.revision})).status,200);
  assert.equal((await call("list?notebook="+bookId,owner.cookie)).data.notes[0].id,id);
});

import assert from "node:assert/strict";
import {once} from "node:events";
import {randomBytes, randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {test} from "node:test";
import pg from "pg";
import {createZunkoServer} from "../apps/api/server.ts";

const database = process.env.ACCOUNT_TEST_DATABASE_URL;

test("Office sharing invitation lifecycle: mail, registration, acceptance, roles, expiry and revocation", {
  skip: !database && "Requires ACCOUNT_TEST_DATABASE_URL with the current database migrations applied",
}, async t => {
  const pool = new pg.Pool({connectionString: database});
  t.after(() => pool.end());
  const origin = "http://localhost:3000";
  const key = randomBytes(32);
  const accountMail: {email:string;purpose:string;url:string}[] = [];
  const officeMail: {email:string;inviter:string;title:string;role:string;link:string;expiresAt:string}[] = [];
  let failOfficeMail = false;
  const server = createZunkoServer({
    pool, origin, key,
    async sendLink(email,purpose,url) { accountMail.push({email,purpose,url}); },
    async sendOfficeInvitation(email,inviter,title,role,link,expiresAt) {
      if (failOfficeMail) throw new Error("Simulated Resend rejection");
      officeMail.push({email,inviter,title,role,link,expiresAt});
    },
  }).listen(0,"127.0.0.1");
  t.after(() => server.close());
  await once(server,"listening");
  const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;

  async function call(action:string, fields?:object, session?:string) {
    const headers = new Headers();
    if (fields) { headers.set("Origin",origin); headers.set("Content-Type","application/json"); }
    if (session) headers.set("Cookie",session);
    const response = await fetch(base+"/api/account/"+action,{
      method:fields?"POST":"GET",headers,body:fields?JSON.stringify(fields):undefined,
    });
    const body = await response.json();
    return {status:response.status,body,headers};
  }
  function tokenFor(email:string) {
    const mail = accountMail.filter(m=>m.email===email&&m.purpose==="verify").at(-1);
    assert.ok(mail,"registration verification email should be sent");
    return new URLSearchParams(new URL(mail.url).hash.slice(1)).get("verify")!;
  }
  async function register(email:string) {
    assert.equal((await call("register",{email})).status,200);
    assert.equal((await call("verify",{token:tokenFor(email),password:"Office test passphrase"})).status,200);
    const login=await call("login",{email,password:"Office test passphrase"});
    assert.equal(login.status,200);
    return login.headers.get("set-cookie")!.split(";")[0];
  }

  const ownerEmail=`office-owner-${randomUUID()}@example.com`;
  const inviteeEmail=`office-invitee-${randomUUID()}@example.com`;
  const wrongEmail=`office-wrong-${randomUUID()}@example.com`;
  const owner=await register(ownerEmail);

  const created=await call("office/create",{kind:"writer",title:"Invitation lifecycle test"},owner);
  assert.equal(created.status,200);
  const documentId=created.body.document.id;
  assert.ok(documentId);

  // Invitation email is sent after the invitation is persisted. Its raw token is
  // only present in the outbound link; the database stores a digest.
  const invited=await call("office/share",{id:documentId,email:inviteeEmail,role:"viewer"},owner);
  assert.equal(invited.status,200);
  assert.equal(invited.body.invitation.status,"sent");
  assert.equal(officeMail.length,1);
  const firstMail=officeMail[0];
  assert.equal(firstMail.email,inviteeEmail);
  assert.equal(firstMail.title,"Invitation lifecycle test");
  assert.equal(firstMail.role,"viewer");
  assert.match(firstMail.link,/\/office\/accept#token=[a-f0-9]{64}$/);
  const rawToken=new URL(firstMail.link).hash.slice("#token=".length);
  const stored=await pool.query("SELECT token_hash,status,expires_at FROM office_invitations WHERE email=$1 ORDER BY created_at DESC LIMIT 1",[inviteeEmail]);
  assert.equal(stored.rows[0].status,"sent");
  assert.notEqual(stored.rows[0].token_hash,rawToken);
  assert.equal(stored.rows[0].token_hash.length,64);

  // Account registration uses the same invited email. Merely registering does
  // not grant document access; explicit acceptance is required.
  const invitee=await register(inviteeEmail);
  assert.equal((await call("office/shared",undefined,invitee)).body.documents.length,0);
  const wrong=await register(wrongEmail);
  const wrongAccept=await call("office/accept",{token:rawToken},wrong);
  assert.equal(wrongAccept.status,403);
  const accepted=await call("office/accept",{token:rawToken},invitee);
  assert.equal(accepted.status,200);
  assert.equal(accepted.body.role,"viewer");
  assert.equal((await call("office/shared",undefined,invitee)).body.documents.length,1);
  assert.equal((await call("office/save",{id:documentId,revision:1,title:"Not allowed",content:{type:"doc",content:[]}},invitee)).status,403);
  assert.equal((await call("office/accept",{token:rawToken},invitee)).status,400);

  // A commenter may comment but cannot edit document content.
  const commenterEmail=`office-commenter-${randomUUID()}@example.com`;
  const commenter=await register(commenterEmail);
  const commenterInvite=await call("office/share",{id:documentId,email:commenterEmail,role:"commenter"},owner);
  assert.equal(commenterInvite.status,200);
  const commenterToken=new URL(officeMail.at(-1)!.link).hash.slice("#token=".length);
  assert.equal((await call("office/accept",{token:commenterToken},commenter)).status,200);
  assert.equal((await call("office/comment",{id:documentId,text:"A review comment"},commenter)).status,200);
  assert.equal((await call("office/save",{id:documentId,revision:1,title:"Blocked",content:{type:"doc",content:[]}},commenter)).status,403);

  // An editor can save, demonstrating the distinct write permission.
  const editorEmail=`office-editor-${randomUUID()}@example.com`;
  const editor=await register(editorEmail);
  assert.equal((await call("office/share",{id:documentId,email:editorEmail,role:"editor"},owner)).status,200);
  const editorToken=new URL(officeMail.at(-1)!.link).hash.slice("#token=".length);
  assert.equal((await call("office/accept",{token:editorToken},editor)).status,200);
  const editorDoc=await call("office/document?id="+documentId,undefined,editor);
  assert.equal(editorDoc.status,200);
  assert.equal((await call("office/save",{id:documentId,revision:editorDoc.body.document.revision,title:"Edited by editor",content:{type:"doc",content:[]}},editor)).status,200);

  // Failed provider delivery is represented as failed, not sent.
  failOfficeMail=true;
  const failedEmail=`office-failed-${randomUUID()}@example.com`;
  const failed=await call("office/share",{id:documentId,email:failedEmail,role:"viewer"},owner);
  assert.equal(failed.status,200);
  assert.equal(failed.body.ok,false);
  assert.equal(failed.body.invitation.status,"failed");
  failOfficeMail=false;

  // Revocation invalidates the token before it can be accepted.
  const revokedEmail=`office-revoked-${randomUUID()}@example.com`;
  const revokeInvite=await call("office/share",{id:documentId,email:revokedEmail,role:"viewer"},owner);
  const revokeToken=new URL(officeMail.at(-1)!.link).hash.slice("#token=".length);
  assert.equal((await call("office/unshare",{id:documentId,invitationId:revokeInvite.body.invitation.id},owner)).status,200);
  const revokedUser=await register(revokedEmail);
  assert.equal((await call("office/accept",{token:revokeToken},revokedUser)).status,400);

  // Expiry is enforced at acceptance, and the owner-facing member list reports it.
  const expiredEmail=`office-expired-${randomUUID()}@example.com`;
  const expiryInvite=await call("office/share",{id:documentId,email:expiredEmail,role:"viewer"},owner);
  const expiryToken=new URL(officeMail.at(-1)!.link).hash.slice("#token=".length);
  await pool.query("UPDATE office_invitations SET expires_at=now()-interval '1 minute' WHERE id=$1",[expiryInvite.body.invitation.id]);
  const expiredUser=await register(expiredEmail);
  assert.equal((await call("office/accept",{token:expiryToken},expiredUser)).status,400);
  const members=await call("office/members?id="+documentId,undefined,owner);
  assert.equal(members.status,200);
  assert.ok(members.body.invitations.some((item:{email:string;status:string})=>item.email===expiredEmail&&item.status==="expired"));
});

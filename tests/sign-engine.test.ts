import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {
 issueSignRecipientToken,signAuditHash,verifySignAuditChain,storeSignRecipientToken,
 authenticateSignRecipient,createSignRecipientSession,recipientMaySign
} from "../apps/api/sign.ts";

test("recipient bearer credentials are high entropy and stored only as SHA-256 hashes",async()=>{
 const token=issueSignRecipientToken();
 assert.match(token,/^[A-Za-z0-9_-]{40,60}$/);
 let captured:any[]=[];
 const db={query:async(sql:string,params:any[])=>{captured=[sql,params];return {rowCount:1};}};
 const expires=new Date(Date.now()+3600000);
 await storeSignRecipientToken(db as any,"recipient-id",token,expires);
 assert.equal(captured[1][0],createHash("sha256").update(token).digest("hex"));
 assert.notEqual(captured[1][0],token);
 assert.equal(captured[1][1],expires);
});

test("audit chain verifies valid events and rejects changed metadata or ordering",()=>{
 const at="2026-12-17T20:00:00.000Z",metadata={z:"last",a:"first"},key=Buffer.from("onedock-sign-test-audit-key");
 const hash=signAuditHash(key,"0".repeat(64),"envelope-id",1,"envelope.created","account","owner-id",at,null,null,metadata);
 const event={envelope_id:"envelope-id",sequence:1,event_type:"envelope.created",actor_type:"account",actor_id:"owner-id",occurred_at:at,ip_hash:null,user_agent:null,metadata,previous_hash:"0".repeat(64),event_hash:hash};
 assert.equal(verifySignAuditChain([event],key),true);
 assert.equal(verifySignAuditChain([event],Buffer.from("wrong-audit-key")),false);
 assert.equal(verifySignAuditChain([{...event,metadata:{...metadata,a:"tampered"}}],key),false);
 assert.equal(verifySignAuditChain([{...event,sequence:2}],key),false);
});

test("recipient authentication accepts hashed credentials for sent envelopes",async()=>{
 const token=issueSignRecipientToken(),expected=createHash("sha256").update(token).digest("hex");
 let seen="";
 const pool={query:async(sql:string,params:any[])=>{seen=params[0];return {rows:[{id:"recipient",name:"Signer",role:"signer",status:"ready",signing_order:1,envelope_id:"env",envelope_status:"sent",signing_mode:"sequential",token_expires_at:new Date(Date.now()+60000)}]};}};
 const recipient=await authenticateSignRecipient(pool as any,token);
 assert.equal(seen,expected);
 assert.equal(recipient?.envelope_status,"sent");
 assert.equal(await authenticateSignRecipient(pool as any,"invalid"),null);
});

test("recipient sessions consume a single-use invitation and create a separate secret",async()=>{
 const token=issueSignRecipientToken(),calls:any[]=[];
 const db={query:async(sql:string,params:any[])=>{
  calls.push({sql,params});
  if(sql.startsWith("SELECT r.id"))return {rows:[{id:"recipient",name:"Signer",role:"signer",status:"ready",signing_order:1,envelope_id:"env",envelope_status:"sent",signing_mode:"parallel",token_expires_at:new Date(Date.now()+60000)}]};
  if(sql.startsWith("INSERT INTO sign_recipient_sessions"))return {rows:[{expires_at:new Date(Date.now()+30000)}]};
  return {rowCount:1,rows:[]};
 },release:()=>{}};
 const pool={connect:async()=>db};
 const session=await createSignRecipientSession(pool as any,token);
 assert.ok(session);
 assert.match(session!.session,/^[A-Za-z0-9_-]{40,60}$/);
 assert.notEqual(session!.session,token);
 assert.ok(calls.some(x=>x.sql.includes("SET token_hash=NULL")));
 assert.notEqual(calls.find(x=>x.sql.startsWith("INSERT INTO sign_recipient_sessions"))!.params[1],token);
});

test("sequential signing blocks recipients while an earlier required signer is pending",async()=>{
 const calls:any[]=[];
 const pool={query:async(sql:string,params:any[])=>{
  calls.push({sql,params});
  if(sql.includes("SELECT r.envelope_id"))return {rows:[{envelope_id:"env",signing_order:2,role:"signer",status:"pending",signing_mode:"sequential",envelope_status:"sent",expired:false}]};
  return {rowCount:1,rows:[]};
 }};
 assert.equal(await recipientMaySign(pool as any,"recipient-id"),false);
 assert.match(calls[1].sql,/signing_order<\$2/);
});

test("signing migration uses post-legacy ordering and immutable audit controls",async()=>{
 const sql=await readFile(new URL("../packages/database/1000.sql",import.meta.url),"utf8");
 for(const table of ["sign_envelopes","sign_recipients","sign_recipient_sessions","sign_events"])assert.ok(sql.includes("CREATE TABLE "+table));
 assert.match(sql,/FOREIGN KEY\(owner_id,envelope_id\) REFERENCES sign_envelopes/);
 assert.match(sql,/CREATE TRIGGER sign_events_no_update BEFORE UPDATE OR DELETE/);
 assert.match(sql,/EXISTS\(SELECT 1 FROM users WHERE id=OLD.owner_id\)/);
 const migrator=await readFile(new URL("../packages/database/migrate.ts",import.meta.url),"utf8");
 assert.ok(migrator.includes("/^\\d{3,4}\\.sql$/"));
 assert.ok(migrator.includes("n>=1000?5000+n"));
});

test("Sign API is registered behind OneDock account sessions",async()=>{
 const server=await readFile(new URL("../apps/api/server.ts",import.meta.url),"utf8");
 const api=await readFile(new URL("../apps/api/sign.ts",import.meta.url),"utf8");
 assert.match(server,/handleSignRequest/);
 assert.match(server,/pathname\.startsWith\("\/api\/sign\/"\)/);
 assert.match(api,/sessionPolicy\(pool,requestSessionHash/);
 assert.match(api,/enforceAccount\(policy,"sign"/);
});

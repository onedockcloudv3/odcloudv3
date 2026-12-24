import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const api=await readFile(new URL("../apps/api/meeting-rooms.ts",import.meta.url),"utf8");
const ice=await readFile(new URL("../apps/api/connect-ice.ts",import.meta.url),"utf8");
const migration=await readFile(new URL("../packages/database/1201.sql",import.meta.url),"utf8");
const client=await readFile(new URL("../apps/web/meetings.js",import.meta.url),"utf8");
test("meeting rooms enforce authenticated membership and host-only termination",()=>{
 assert.match(api,/Sign in to use OneDock Meetings/);
 assert.match(api,/m\.user_id=\$2 AND m\.left_at IS NULL/);
 assert.match(api,/Only the host can end the meeting for everyone/);
});
test("meeting room persistence supports scheduled rooms, membership and scoped signalling",()=>{
 assert.match(migration,/connect_meeting_rooms/);
 assert.match(migration,/connect_meeting_members/);
 assert.match(migration,/connect_meeting_signals/);
 assert.match(migration,/CHECK\(kind IN \('offer','answer','ice','chat','leave','mute','screen'\)\)/);
});
test("meeting client includes media controls, reconnection-safe ICE queue and chat",()=>{
 assert.match(client,/getUserMedia/);
 assert.match(client,/pendingIce/);
 assert.match(client,/getDisplayMedia/);
 assert.match(client,/kind:"chat"/);
});

test("voice and video calls monitor connection quality and attempt ICE recovery",()=>{
 assert.match(client,/createOffer\(\{iceRestart:true\}\)/);
 assert.match(client,/getStats\(\)/);
 assert.match(client,/onconnectionstatechange/);
 assert.match(client,/oniceconnectionstatechange/);
 assert.match(client,/setInterval\(\(\)=>void monitorConnections\(\),5000\)/);
});
test("multi-user mesh maintains one peer connection per remote participant",()=>{
 assert.match(client,/pcMap\.has\(id\)/);
 assert.match(client,/for\(const p of participants\)/);
 assert.match(client,/pcMap\.set\(id,pc\)/);
 assert.match(client,/pcMap\.get\(s\.sender_id\)/);
});

test("TURN configuration is generated server-side and applied to peer connections",()=>{
 assert.match(ice,/TURN_URLS/);
 assert.match(ice,/TURN_SHARED_SECRET/);
 assert.match(ice,/createHmac\("sha1"/);
 assert.match(ice,/TURN_REQUIRE_RELAY/);
 assert.match(ice,/export function connectIceConfig/);
 assert.match(api,/connectIceConfig\(\)/);
 assert.match(client,/api\("\/ice-servers"\)/);
 assert.match(client,/iceTransportPolicy:iceConfig/);
});

test("one-to-one Connect calls use the same ICE config and the page allows TURN",async()=>{
 const connect=await readFile(new URL("../apps/web/connect.js",import.meta.url),"utf8");
 const secure=await readFile(new URL("../apps/api/secure-communications.ts",import.meta.url),"utf8");
 const server=await readFile(new URL("../apps/api/server.ts",import.meta.url),"utf8");
 assert.match(connect,/api\("ice-servers"\)/);
 assert.match(connect,/iceTransportPolicy:ice\.transportPolicy==="relay"\?"relay":"all"/);
 assert.match(secure,/connectIceConfig\(\)/);
 assert.match(server,/stun: turn: turns:/);
 const {connectIceConfig}=await import("../apps/api/connect-ice.ts");
 const saved={TURN_URLS:process.env.TURN_URLS,TURN_SHARED_SECRET:process.env.TURN_SHARED_SECRET,TURN_USERNAME:process.env.TURN_USERNAME,TURN_CREDENTIAL:process.env.TURN_CREDENTIAL,TURN_REQUIRE_RELAY:process.env.TURN_REQUIRE_RELAY,TURN_USERNAME_PREFIX:process.env.TURN_USERNAME_PREFIX};
 const restore=()=>{for(const [k,v] of Object.entries(saved)){if(v==null)delete process.env[k];else process.env[k]=v;}};
 try{
  delete process.env.TURN_URLS;delete process.env.TURN_SHARED_SECRET;delete process.env.TURN_USERNAME;delete process.env.TURN_CREDENTIAL;delete process.env.TURN_REQUIRE_RELAY;
  const open=connectIceConfig();
  assert.equal(open.status,200);
  assert.equal(open.body.turnConfigured,false);
  assert.equal(open.body.transportPolicy,"all");
  assert.deepEqual(open.body.iceServers,[{urls:["stun:stun.l.google.com:19302"]}]);
  process.env.TURN_URLS="turn:turn.example.com:3478";
  assert.equal(connectIceConfig().status,503);
  process.env.TURN_SHARED_SECRET="test-secret";
  process.env.TURN_REQUIRE_RELAY="true";
  process.env.TURN_USERNAME_PREFIX="onedock";
  const relay=connectIceConfig();
  assert.equal(relay.status,200);
  assert.equal(relay.body.turnConfigured,true);
  assert.equal(relay.body.transportPolicy,"relay");
  const turn=relay.body.iceServers[1];
  assert.deepEqual(turn.urls,["turn:turn.example.com:3478"]);
  assert.match(turn.username,/^\d+:onedock$/);
  assert.equal(typeof turn.credential,"string");
  assert.ok(turn.credential.length>0);
 }finally{restore();}
});

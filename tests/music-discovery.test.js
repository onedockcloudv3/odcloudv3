import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("Batch H stores a bounded, account-private listening history",()=>{
 const migration=read("packages/database/968.sql");
 assert.match(migration,/CREATE TABLE music_listening_history/);
 assert.match(migration,/owner_id uuid NOT NULL REFERENCES users\(id\) ON DELETE CASCADE/);
 assert.match(migration,/file_id uuid NOT NULL REFERENCES files\(id\) ON DELETE CASCADE/);
 assert.match(migration,/music_listening_history_owner_played_idx/);
 const api=read("apps/api/accounts.ts");
 assert.match(api,/INSERT INTO music_listening_history\(owner_id,file_id\)/);
 assert.match(api,/LIMIT 2000/);
 assert.match(api,/ORDER BY played_at DESC LIMIT 500/);
 assert.match(api,/enforceConfiguredAccess\(pool,user\.id,"music\."\+feature,units\)/);
});

test("Batch H applies the requested Limited and Premium feature split",()=>{
 const access=read("apps/api/shared-access.ts");
 for(const feature of ["discoveryRecommendations","similarArtists","similarSongs","rediscover","discoveryMixes","listeningMemories"])assert.ok(access.includes('"music.'+feature+'"'),feature);
 assert.match(access,/"music\.discoveryRecommendations":30/);
 assert.match(access,/music\.rediscover/);
 assert.match(access,/music\.discoveryMixes/);
 assert.match(access,/music\.listeningMemories/);
});

test("Music discovery UI uses metadata similarity and tier-gates Premium sections",()=>{
 const ui=read("apps/web/drive.js");
 assert.match(ui,/function discoveryData\(/);
 assert.match(ui,/const similarity=/);
 assert.match(ui,/if\(!musicAllowed\(accessKey\)\)continue/);
 assert.match(ui,/history:remote\.history\|\|\[\]/);
 assert.match(ui,/musicPrefs\.history=\[\{file_id:id,played_at:playedAt\}/);
});

test("OneDock Flow grid shows six tracks per desktop row and paginates in 24-track pages",()=>{
 const flow=read("apps/web/audius.js");
 const drive=read("apps/web/drive.js");
 assert.match(flow,/repeat\(6,minmax\(0,1fr\)\)/);
 assert.match(flow,/\.slice\(0,24\)/);
 assert.match(flow,/className="flow-pagination"/);
 assert.match(flow,/previous\.onclick/);
 assert.match(flow,/next\.onclick/);
 assert.match(flow,/aria-label","Add to playlist"/);
 assert.match(flow,/aria-label","Toggle favourite"/);
 assert.match(drive,/audius\.js\?v=flow-six-grid-pagination1/);
});

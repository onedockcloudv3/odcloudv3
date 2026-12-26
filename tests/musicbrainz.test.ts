import {test} from "node:test";
import assert from "node:assert/strict";
import {createMusicBrainzClient,musicBrainzURL} from "../apps/api/musicbrainz.ts";
const query=()=>new URLSearchParams({path:"recording",query:"Queen Radio Ga Ga"});
test("lookup restricts host, paths and parameters",()=>{const u=new URL(musicBrainzURL(query()));assert.equal(u.hostname,"musicbrainz.org");assert.equal(u.searchParams.get("limit"),"10");assert.throws(()=>musicBrainzURL(new URLSearchParams({path:"https://example.com"})));assert.throws(()=>musicBrainzURL(new URLSearchParams({path:"recording",query:""})));});
test("concurrent requests coalesce and successful responses cache",async()=>{let calls=0;const client=createMusicBrainzClient(async()=>{calls++;return Response.json({recordings:[]});},0);await Promise.all([client(query()),client(query())]);await client(query());assert.equal(calls,1);});
test("failed requests are not cached",async()=>{let calls=0;const client=createMusicBrainzClient(async()=>{calls++;return calls===1?new Response("",{status:500}):Response.json({ok:true});},0);await assert.rejects(client(query()));assert.deepEqual(await client(query()),{ok:true});assert.equal(calls,2);});
test("different queries are spaced",async()=>{const times:number[]=[];const client=createMusicBrainzClient(async()=>{times.push(Date.now());return Response.json({});},40);await Promise.all([client(query()),client(new URLSearchParams({path:"recording",query:"other"}))]);assert.ok(times[1]-times[0]>=35);});

test("rejects non-object upstream JSON",async()=>{for(const value of [null,42,"invalid",[]]){const client=createMusicBrainzClient(async()=>Response.json(value),0);await assert.rejects(client(query()),/MusicBrainz returned an invalid response/);}});

test("retries transient upstream responses",async()=>{
 let calls=0;
 const client=createMusicBrainzClient(async()=>{calls++;return calls===1?new Response("",{status:503,headers:{"Retry-After":"0"}}):Response.json({recordings:[{id:"ok"}]});},0,1);
 assert.deepEqual(await client(query()),{recordings:[{id:"ok"}]});assert.equal(calls,2);
});
test("reports permanent upstream errors",async()=>{
 const client=createMusicBrainzClient(async()=>new Response("",{status:400}),0,1);
 await assert.rejects(client(query()),/HTTP 400/);
});

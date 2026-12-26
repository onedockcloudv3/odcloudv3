import test from "node:test";
import assert from "node:assert/strict";
import {localLimits,inputLimit,checkInput,presetFields,canAccessSource,isVideoFilename} from "../apps/web/convert-plans.js";
import {convertLimits,convertStatus,cleanPreset,validateActivity,convertWrite} from "../apps/api/convert-membership.ts";
import {readFileSync} from "node:fs";
const MiB=1024**2,owner="12345678-1234-4321-aaaa-123456789abc";
test("free and premium client/server limits match, risky formats remain capped",()=>{
 for(const premium of [false,true]){const {presets,...server}=convertLimits(premium);assert.deepEqual(localLimits(premium),server);}
 for(const format of ["jpg","png","webp","bmp"])assert.equal(inputLimit(format,true),100*MiB);
 for(const format of ["mp4","mp3","pdf","tiff","7z","zip","heic"])assert.equal(inputLimit(format,true),50*MiB);
 assert.throws(()=>checkInput({size:51*MiB},"jpg",[],false),/50 MiB/);
 checkInput({size:99*MiB},"jpg",[],true);
 assert.throws(()=>checkInput({size:51*MiB},"mp4",[],true),/50 MiB/);
 const items=Array.from({length:10},()=>({file:{size:1}}));
 assert.throws(()=>checkInput({size:1},"png",items,false),/Batch limit/);
 checkInput({size:1},"png",items,true);
 assert.throws(()=>checkInput({size:100*MiB},"png",[{file:{size:101*MiB}}],true),/200 MiB/);
});
function fakeStatus(flags=[],bundles=[],active=false){return {async query(sql,args){if(sql.includes("feature_flags"))return {rows:flags.map(key=>({key}))};if(sql.includes("SELECT DISTINCT e.application"))return {rows:bundles};if(sql.includes("central_bundle_subscriptions"))return {rows:[],rowCount:active?1:0};throw Error(sql);}};}
test("membership derived from server entitlements; paused premium and Drive respected",async()=>{
 assert.equal((await convertStatus(fakeStatus(),undefined,true)).premium,false);
 assert.equal((await convertStatus(fakeStatus(),owner,true)).premium,false);
 assert.equal((await convertStatus(fakeStatus([], [{application:"office",plan_key:"premium"}]),owner,true)).premium,true);
 assert.equal((await convertStatus(fakeStatus([],[],true),owner,true)).premium,true);
 const paused=await convertStatus(fakeStatus(["maintenance:convert","maintenance:convertPremium"],[],true),owner,true);
 assert.equal(paused.premium,false);assert.equal(paused.enabled,false);assert.equal(paused.drive,false);
});
test("presets cannot store secrets or arbitrary fields, activity is size bounded",()=>{
 assert.deepEqual(cleanPreset({"format-source":"png","image-aspect":true}),{"format-source":"png","image-aspect":true});
 for(const key of presetFields)assert.doesNotThrow(()=>cleanPreset({[key]:""}));
 for(const key of ["archive-password","archive-output-password","doc-watermark","filename","__proto__"])assert.throws(()=>cleanPreset({[key]:"secret"}));
 const record={id:"12345678-1234-4234-9234-123456789abc",source:"jpg",target:"png",input:51*MiB,output:100};
 assert.throws(()=>validateActivity(record,false));assert.equal(validateActivity(record,true).input,51*MiB);
 assert.throws(()=>validateActivity({...record,source:"mp4"},true));
 assert.throws(()=>validateActivity({...record,output:51*MiB},true));
});
test("account writes are owner-scoped, premium-only preset save; unsafe names rejected",async()=>{
 const queries=[];const db={async query(sql,params){queries.push({sql,params});return {rows:[],rowCount:0};}};
 await assert.rejects(convertWrite(db,owner,{operation:"preset-save",name:"Images",settings:{}},false),/Premium/);
 await assert.rejects(convertWrite(db,owner,{operation:"preset-save",name:"__proto__",settings:{}},true),/preset name/);
 await convertWrite(db,owner,{operation:"clear"},false);
 assert.ok(queries.every(q=>q.params[0]===owner));
 assert.ok(queries.some(q=>q.sql.includes("DELETE FROM convert_activity WHERE owner_id=$1")));
 assert.ok(!queries.some(q=>q.sql.includes("DELETE FROM convert_monthly")));
});
test("account routes enforce session, same-origin and rate limit, admin uses existing audited gate",()=>{
 const api=readFileSync(new URL("../apps/api/accounts.ts",import.meta.url),"utf8");
 const branch=api.slice(api.indexOf('if(action.startsWith("convert/"))'),api.indexOf('if (action.startsWith("admin/"))'));
 assert.match(branch,/sessionUser\(pool,sessionHash\)/);assert.match(branch,/req.headers.origin!==origin/);assert.match(branch,/rateLimit\("convert-account"/);assert.match(branch,/f.owner_id=\$1/);assert.match(branch,/storage_objects/);
 const admin=readFileSync(new URL("../apps/api/admin.ts",import.meta.url),"utf8");assert.match(admin,/view==="convert"/);assert.match(admin,/admin.service:/);
});

test("video source conversion requires Premium including audio extraction, while audio files stay free",()=>{
 for(const source of ["mp4","mov","webm","mkv","avi","mpeg","3gp"]){assert.equal(canAccessSource(source,false),false);assert.equal(canAccessSource(source,true),true);assert.throws(()=>checkInput({size:1024},source,[],false),/Premium/);checkInput({size:1024},source,[],true);}
 for(const source of ["mp3","m4a","wav","png","gif","zip","pdf"]){assert.equal(canAccessSource(source,false),true);checkInput({size:1024},source,[],false);}
 assert.equal(isVideoFilename("MOVIE.M4V"),true);assert.equal(isVideoFilename("music.m4a"),false);
 const record={id:"12345678-1234-4234-9234-123456789abc",source:"mp4",target:"mp3",input:100,output:100};assert.throws(()=>validateActivity(record,false),/Premium/);assert.equal(validateActivity(record,true).source,"mp4");
});

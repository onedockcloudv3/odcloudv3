import test from "node:test";
import assert from "node:assert/strict";
import {allowancePeriod,usageKey,endpointFeature,enforceConfiguredAccess,configuredAccess} from "../apps/api/shared-access.ts";
import type {Pool} from "pg";
test("calendar periods have separate usage keys",()=>{assert.equal(allowancePeriod("day"),"day");assert.equal(allowancePeriod("week"),"week");assert.equal(allowancePeriod("bad"),"month");assert.equal(usageKey("transfer.bytes","day"),"transfer.bytes:day");assert.equal(usageKey("transfer.bytes","month"),"transfer.bytes");});
test("disabled features reject direct access",async()=>{const db={query:async()=>({rows:[{key:"access:transfer.bytes:disabled"}]})} as unknown as Pool;await assert.rejects(enforceConfiguredAccess(db,"owner","transfer.bytes",100),/Feature unavailable/);});
test("music lookup is mapped",()=>assert.equal(endpointFeature("drive/musicbrainz","GET"),"music.metadataLookup"));

test("standalone Drive subscriptions are included in configured plan tiers",async()=>{
 for(const plan of ["free","plus","premium500","premium","ultimate","ultimate3","ultimate5"]){
  const queries:string[]=[];
  const db={query:async(sql:string)=>{queries.push(sql);if(sql.includes("SELECT f.key,o.allowed"))return {rows:[{key:"access:transfer.bytes:limited:1000:month",allowed:null,rules:[{plan_key:"free",allowed:true,monthly_limit:"1000"},{plan_key:"plus",allowed:true,monthly_limit:"100000"},{plan_key:"premium500",allowed:true,monthly_limit:"500000"},{plan_key:"premium",allowed:true,monthly_limit:"1000000"},{plan_key:"ultimate",allowed:true,monthly_limit:"2000000"},{plan_key:"ultimate3",allowed:true,monthly_limit:"3000000"},{plan_key:"ultimate5",allowed:true,monthly_limit:"5000000"}]}]};if(sql.includes("central_subscription_state"))return {rows:plan==="free"?[]:[{plan_key:plan,status:"active"}]};return {rows:[]};}} as unknown as Pool;
  const policy=await configuredAccess(db,"owner","transfer.bytes");
  assert.equal(policy.allowed,true,plan+" should be entitled");
  assert.equal(policy.limit,({free:1000,plus:100000,premium500:500000,premium:1000000,ultimate:2000000,ultimate3:3000000,ultimate5:5000000} as Record<string,number>)[plan]);
  assert.ok(queries.some(q=>q.includes("central_subscription_state")));
 }
});
test("expired and canceled standalone Drive subscriptions are not queried as active tiers",async()=>{
 let seen=false;
 const db={query:async(sql:string)=>{if(sql.includes("SELECT f.key,o.allowed"))return {rows:[{key:"access:transfer.bytes:limited:1000:month",allowed:null,rules:[{plan_key:"free",allowed:true,monthly_limit:"1000"}]}]};if(sql.includes("central_subscription_state")){seen=sql.includes("status IN ('active','trialing')");return {rows:[]};}return {rows:[]};}} as unknown as Pool;
 const policy=await configuredAccess(db,"owner","transfer.bytes");
 assert.equal(policy.limit,1000);assert.equal(seen,true);
});
test("limited transfer allowance is atomic and rejects exhaustion",async()=>{
 let used=0,monthPeriodSeen=false;
 const db={query:async(sql:string,params:unknown[])=>{
  if(sql.includes("SELECT f.key,o.allowed"))return {rows:[{key:"access:transfer.bytes:limited:100:month",allowed:null}]};
  if(sql.includes("central_subscription_state"))return {rows:[]};
  if(sql.includes("INSERT INTO central_feature_usage")){monthPeriodSeen=sql.includes("date_trunc($5,now() AT TIME ZONE 'UTC')")&&params[4]==="month";const units=Number(params[2]),limit=Number(params[3]);if(used+units>limit)return {rowCount:0,rows:[]};used+=units;return {rowCount:1,rows:[{used:String(used)}]};}
  return {rows:[]};
 }} as unknown as Pool;
 await enforceConfiguredAccess(db,"owner","transfer.bytes",60);
 await enforceConfiguredAccess(db,"owner","transfer.bytes",40);
 await assert.rejects(enforceConfiguredAccess(db,"owner","transfer.bytes",1),/Feature allowance reached/);
 assert.equal(used,100);assert.equal(monthPeriodSeen,true);
});
test("month allowance uses UTC calendar period key",()=>{assert.equal(usageKey("transfer.bytes","month"),"transfer.bytes");});

test("Premium-mode transfer access recognizes standalone Drive Premium and Ultimate but not Plus",async()=>{
 for(const [plan,expected] of [["plus",false],["premium",true],["ultimate",true]] as const){
  const db={query:async(sql:string)=>{
   if(sql.includes("SELECT f.key,o.allowed"))return {rows:[{key:"access:transfer.bytes:premium",allowed:null}]};
   if(sql.includes("central_subscription_state"))return {rows:[{plan_key:plan,status:"active"}]};
   return {rows:[]};
  }} as unknown as Pool;
  assert.equal((await configuredAccess(db,"owner","transfer.bytes")).allowed,expected,plan);
 }
});

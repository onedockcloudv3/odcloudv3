import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {resolveFeaturePolicy,consumeFeature} from "../apps/api/feature-usage.ts";
test("feature policy preserves unconfigured access and chooses highest eligible allowance",()=>{
 assert.deepEqual(resolveFeaturePolicy([]),{allowed:true,limit:null});
 assert.deepEqual(resolveFeaturePolicy([{allowed:false,monthly_limit:"10"}]),{allowed:false,limit:null});
 assert.deepEqual(resolveFeaturePolicy([{allowed:true,monthly_limit:"10"},{allowed:true,monthly_limit:"20"}]),{allowed:true,limit:20});
 assert.deepEqual(resolveFeaturePolicy([{allowed:true,monthly_limit:null},{allowed:true,monthly_limit:"20"}]),{allowed:true,limit:null});
});
test("usage rejection is enforced by conditional database upsert",async()=>{
 const calls:string[]=[];
 const db={query:async(sql:string)=>{calls.push(sql);return sql.includes("account_feature_overrides")?{rows:[{rules:[{plan_key:"free",allowed:true,monthly_limit:"1"}]}]}:{rows:[],rowCount:0};}} as unknown as PoolClient;
 await assert.rejects(consumeFeature(db,"owner","photos.premiumTemplates"),/Monthly feature allowance reached/);
 assert.match(calls.at(-1)??"",/ON CONFLICT.*WHERE/);
});

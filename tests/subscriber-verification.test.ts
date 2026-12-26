import test from "node:test";
import assert from "node:assert/strict";
import type {Pool} from "pg";
import {verifySubscribers} from "../apps/api/subscriber-verification.ts";
test("subscriber verification reports discrepancies without writes",async()=>{
 for(const issues of [[],[{service:"drive",issue:"missing_state",count:1}]]){
 const calls:string[]=[];let released=false;
 const pool={connect:async()=>({query:async(sql:string)=>{calls.push(sql);return {rows:sql.includes("WITH expected")?issues:[]};},release:()=>{released=true;}})} as unknown as Pool;
 const result=await verifySubscribers(pool);assert.equal(result.passed,issues.length===0);assert.deepEqual(result.checks,issues);assert.match(calls[0],/READ ONLY/);assert.equal(calls.at(-1),"COMMIT");assert.equal(released,true);
 }
});

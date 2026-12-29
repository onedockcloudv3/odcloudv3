import {test} from "node:test";
import assert from "node:assert/strict";
import {pulsedeckRecordingEntitlement} from "../apps/api/entitlements.ts";

function db(rows:any[]){
 let queryText="";
 return {query:async(sql:string,values:unknown[])=>{queryText=sql;assert.deepEqual(values,["owner-1"]);return {rows};},get queryText(){return queryText;}};
}
test("Pulsedeck recording is granted by OneDock's active music bundle entitlement",async()=>{
 const database=db([{plan_key:"premium",status:"active",source:"subscription"}]);
 assert.deepEqual(await pulsedeckRecordingEntitlement(database as any,"owner-1"),{authenticated:true,plan:"premium",entitlements:{pulsedeck_recording:true}});
 assert.match(database.queryText,/central_bundle_entitlements/);
 assert.match(database.queryText,/application='music'/);
});
test("cancelled bundle only grants recording while its paid-through date is valid",async()=>{
 const database=db([{plan_key:"premium",status:"canceled",source:"subscription"}]);
 assert.equal((await pulsedeckRecordingEntitlement(database as any,"owner-1")).entitlements.pulsedeck_recording,true);
 assert.match(database.queryText,/b.valid_until>now\(\)/);
});
test("free or expired account remains locked",async()=>{
 const database=db([]);
 assert.deepEqual(await pulsedeckRecordingEntitlement(database as any,"owner-1"),{authenticated:true,plan:"free",entitlements:{pulsedeck_recording:false}});
});

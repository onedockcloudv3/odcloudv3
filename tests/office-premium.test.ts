import test from "node:test";
import assert from "node:assert/strict";
import type {Pool} from "pg";
import {officeRead,premiumMetadataChanged} from "../apps/api/office.ts";
test("Writer review and custom styles require entitlement",()=>{
 assert.equal(premiumMetadataChanged("writer",{}, {html:"hello",layout:{customStyles:{}}}),false);
 assert.equal(premiumMetadataChanged("writer",{}, {reviewBase:"original"}),true);
 assert.equal(premiumMetadataChanged("writer",{}, {layout:{customStyles:{heading:{color:"red"}}}}),true);
 assert.equal(premiumMetadataChanged("writer",{reviewBase:"original"},{reviewBase:"original",html:"edited"}),false);
});
test("Sheets pivot metadata is protected while cell edits remain available",()=>{
 const before={sheets:[{cells:{A1:"1"},pivots:[{mode:"sum"}]}]};
 assert.equal(premiumMetadataChanged("sheets",before,{sheets:[{cells:{A1:"2"},pivots:[{mode:"sum"}]}]}),false);
 assert.equal(premiumMetadataChanged("sheets",{sheets:[{}]},before),true);
});
test("Slides account palette assets require entitlement",()=>{
 assert.equal(premiumMetadataChanged("slides",{}, {slides:[{elements:[]}]}),false);
 assert.equal(premiumMetadataChanged("slides",{}, {paletteAsset:true,palette:{accent:"red"}}),true);
});

test("entitlements expose matching tier and feature flags",async()=>{for(const paid of [false,true]){const db={query:async(sql:string)=>({rows:paid&&sql.includes("office_subscriptions")?[{plan_id:"premium",status:"active"}]:[]})} as unknown as Pool;const result=await officeRead(db,"member","entitlements",new URLSearchParams());assert.ok("features" in result);assert.equal(result.tier,paid?"premium":"standard");assert.deepEqual(result.features,{historyLimit:paid?100:10,changeTracking:paid,customStyles:paid,pivotSummaries:paid,accountPalettes:paid});assert.equal(result.checkoutEnabled,false);}});

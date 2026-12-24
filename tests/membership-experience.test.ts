import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Script} from "node:vm";
import type {PoolClient} from "pg";
import {checkMembershipQuote,familyWrite,membershipPrice,familySeats} from "../apps/api/family.ts";
import {cancelGiftDraft,redeemGift} from "../apps/api/gifts.ts";
import {giftAmount,giftCheckoutFields,giftMonths,giftPlanKeys,giftStorageLabel} from "../apps/api/gift-catalogue.ts";

const group="a0000000-0000-0000-0000-000000000001";
const owner="owner";
const origin="https://example.test";

test("membership payment quotes require exact amount, currency and confirmation",()=>{
 const p={amount:999,currency:"usd"};
 assert.doesNotThrow(()=>checkMembershipQuote({amount:999,currency:"USD",confirm:true},p));
 for(const quote of [{amount:998,currency:"usd",confirm:true},{amount:999,currency:"gbp",confirm:true},{amount:999,currency:"usd",confirm:false}])assert.throws(()=>checkMembershipQuote(quote,p),/Price changed/);
 assert.ok(familySeats()>=2&&familySeats()<=10);
});
test("unconfigured membership price is unavailable",async()=>{
 assert.equal(await membershipPrice("ZUNKO_TEST_MISSING_PRICE"),null);
});
test("family membership changes require the owner and an active plan for invitations",async()=>{
 const db=(id:string,status:string)=>({query:async(sql:string)=>{assert.match(sql,/kind='family' FOR UPDATE/);return {rows:[{owner_id:id,status,valid_until:new Date(Date.now()+10000)}]};}} as unknown as PoolClient);
 await assert.rejects(familyWrite(db("someone-else","active"),owner,{operation:"invite",id:group,email:"person@example.test"},origin),/Only the family owner/);
 await assert.rejects(familyWrite(db(owner,"draft"),owner,{operation:"invite",id:group,email:"person@example.test"},origin),/active family subscription/);
});
test("accepting a family invitation checks capacity while holding the group lock",async()=>{
 const seen:string[]=[];
 const db={query:async(sql:string)=>{seen.push(sql);if(sql.includes("JOIN users"))return {rows:[{group_id:group}]};if(sql.includes("FOR UPDATE"))return {rows:[{id:group,owner_id:"other",seat_limit:2}]};if(sql.includes("central_group_invites"))return {rowCount:1,rows:[{}]};if(sql.includes("count(*)"))return {rows:[{n:1}]};return {rowCount:0,rows:[]};}} as unknown as PoolClient;
 await assert.rejects(familyWrite(db,owner,{operation:"accept",invite:group},origin),/No available family seats/);
 assert.ok(seen.some(s=>s.includes("FOR UPDATE")));
 assert.ok(!seen.some(s=>s.startsWith("INSERT")));
});
test("gift draft cancellation cannot discard another account's draft",async()=>{
 const db={query:async(sql:string,params:unknown[])=>{assert.match(sql,/purchaser_id=\$2 AND status='draft' FOR UPDATE/);assert.deepEqual(params,[group,owner]);return {rows:[]};}} as unknown as PoolClient;
 await assert.rejects(cancelGiftDraft(db,owner,{id:group}),/Unpaid gift draft unavailable/);
});
test("the comparison catalogue covers separate applications and does not promise unpublished AI",()=>{
 const js=readFileSync(new URL("../apps/web/account.js",import.meta.url),"utf8");
 const m=js.match(/const premiumFeatureGroups=\(\)=>(\[.*\]);/);
 assert.ok(m);const groups=JSON.parse(m[1]) as [string,string[][]][];
 assert.ok(groups.length>=19);
 assert.ok(groups.reduce((n,g)=>n+g[1].length,0)>=127);
 for(const name of ["Office Writer","Office Sheets","Office Slides","PDF editor","Forms","Notes","Music","Radio","Transfer","Backup","Sync and desktop"])assert.ok(groups.some(g=>g[0]===name));
 assert.deepEqual(groups.find(g=>g[0]==="AI")?.[1][0].slice(1),["Not published","Not published"]);
});

test("gift catalogue prices all 24 combinations and uses one-time Stripe checkout",()=>{
 const prices=[[199,1999],[499,4999],[999,9999],[1499,13999],[1999,19999],[2999,29999]];
 let count=0;
 for(const [i,planKey] of giftPlanKeys.entries()){
  const [monthly_minor,annual_minor]=prices[i];
  for(const months of giftMonths){
   const amount=giftAmount({currency:"USD",monthly_minor,annual_minor},months);
   assert.equal(amount,months===12?annual_minor:monthly_minor*months);
   assert.ok(amount);
   const fields=giftCheckoutFields({planKey,name:planKey,storage:giftStorageLabel(planKey),months,amount,currency:"usd"},group,origin);
   assert.equal(fields.mode,"payment");
   assert.equal(fields["line_items[0][price_data][unit_amount]"],String(amount));
   assert.equal(fields["metadata[plan_key]"],planKey);
   assert.equal(fields["metadata[months]"],String(months));
   assert.ok(!Object.keys(fields).some(k=>/recurring|subscription_data/.test(k)));
   count++;
  }
 }
 assert.equal(count,24);
 assert.equal(giftAmount({currency:"USD",monthly_minor:199,annual_minor:1999},2),null);
 assert.equal(giftAmount({currency:"GBP",monthly_minor:199,annual_minor:1999},3),null);
});
test("gift redemption grants the purchased tier and duration, not a fixed premium tier",async()=>{
 for(const plan_key of ["plus","premium"]){
  const endsAt=new Date("2027-03-13T00:00:00Z");
  const db={query:async(sql:string,params:unknown[])=>{
   if(sql.includes("FOR UPDATE OF g"))return {rows:[{plan_key}]};
   if(sql.includes("RETURNING access_until")){assert.deepEqual(params,[group,owner,plan_key]);assert.match(sql,/make_interval\(months=>duration_months\)/);return {rows:[{access_until:endsAt}]};}
   if(sql.startsWith("INSERT"))assert.deepEqual(params,[owner,plan_key,"gift:"+group,endsAt]);
   return {rows:[]};
  }} as unknown as PoolClient;
  assert.deepEqual(await redeemGift(db,owner,{id:group}),{ok:true,endsAt});
 }
});

import {validBusinessSeats} from "../apps/api/business.ts";
test("business paid membership requires two to one hundred whole seats",()=>{
 for(const seats of [2,3,100])assert.equal(validBusinessSeats(seats),true);
 for(const seats of [0,1,1.5,101,"2",null])assert.equal(validBusinessSeats(seats),false);
});


test("account page script parses before account, storage, family and registration routes run",()=>{
 const js=readFileSync(new URL("../apps/web/account.js",import.meta.url),"utf8");
 assert.doesNotThrow(()=>new Script(js));
});


test("storage route never stays hidden while its session request is pending and shows retry on failure",()=>{
 const js=readFileSync(new URL("../apps/web/account.js",import.meta.url),"utf8");
 const html=readFileSync(new URL("../apps/web/account.html",import.meta.url),"utf8");
 assert.match(js,/const sessionRequest = action === "session"/);
 assert.match(js,/setTimeout\(\(\) => sessionController\.abort\(\), 12000\)/);
 assert.match(js,/location\.pathname==="\/storage"[\s\S]*?retry-storage-page/);
 assert.match(html,/body\.account-loading #account-page\{visibility:visible!important/);
});


test("account session timeout covers response body parsing and all screen sizes show recovery",()=>{
 const js=readFileSync(new URL("../apps/web/account.js",import.meta.url),"utf8");
 assert.match(js,/data = await response\.json\(\);\s*\} finally \{\s*if \(sessionTimeout\) clearTimeout\(sessionTimeout\);/);
 assert.match(js,/if\(error\?\.name==="AbortError"\)\{\s*screen\("Account connection timed out"/);
 assert.doesNotMatch(js,/error\?\.name==="AbortError" && window\.matchMedia/);
});

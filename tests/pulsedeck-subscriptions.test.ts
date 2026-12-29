import {test} from "node:test";
import assert from "node:assert/strict";
import {pulsedeckSubscriptionStatus,startPulsedeckTrial,adminGrantPulsedeck} from "../apps/api/pulsedeck-subscriptions.ts";

test("PulseDeck subscription status reports free and allows one trial for a verified account",async()=>{
 const db:any={query:async()=>({rows:[{status:null,source:null,started_at:null,ends_at:null,verified_at:new Date(),suspended_at:null}]})};
 const result=await pulsedeckSubscriptionStatus(db,"user-1");
 assert.equal(result.plan,"free");
 assert.equal(result.status,"free");
 assert.equal(result.canStartTrial,true);
 assert.equal(result.trialUsed,false);
});
test("PulseDeck trial status reports an active trial and prevents another trial",async()=>{
 const end=new Date(Date.now()+14*86400000);
 const db:any={query:async()=>({rows:[{status:"trialing",source:"trial",started_at:new Date(),ends_at:end,verified_at:new Date(),suspended_at:null}]})};
 const result=await pulsedeckSubscriptionStatus(db,"user-1");
 assert.equal(result.plan,"premium");
 assert.equal(result.status,"trialing");
 assert.equal(result.canStartTrial,false);
 assert.equal(result.trialUsed,true);
});
test("PulseDeck trial activation grants exactly fourteen days",async()=>{
 let sql="";
 const db:any={query:async(text:any)=>{sql=text;return {rows:[{ends_at:new Date(Date.now()+14*86400000)}]};}};
 const result=await startPulsedeckTrial(db,"user-1");
 assert.equal(result.days,14);
 assert.equal(result.status,"trialing");
 assert.match(sql,/now\(\)\+interval '14 days'/);
 assert.match(sql,/ON CONFLICT\(owner_id\) DO NOTHING/);
});
test("admin PulseDeck upgrade creates an ongoing admin grant",async()=>{
 const calls:any[]=[];
 const db:any={query:async(text:any,values:any[])=>{calls.push({text,values});if(text.startsWith("SELECT id,email"))return {rows:[{id:"user-2",email:"dj@example.com"}]};return {rows:[]};}};
 const result=await adminGrantPulsedeck(db,"admin-1",{email:"DJ@example.com"});
 assert.equal(result.status,"active");
 assert.equal(result.email,"dj@example.com");
 assert.equal(calls.length,2);
 assert.match(calls[1].text,/source='admin'/);
 assert.match(calls[1].text,/ends_at=NULL/);
});

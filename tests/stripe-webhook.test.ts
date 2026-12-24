import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {verifyStripeWebhook} from "../apps/api/stripe-webhook.ts";
test("verifies raw bytes and rejects tampering, stale events and wrong mode",()=>{
 const now=1800000000000, stamp=now/1000, secret="whsec_example";
 const raw=Buffer.from(JSON.stringify({id:"evt_example",type:"checkout.session.completed",livemode:false}));
 const sig="t="+stamp+",v1="+createHmac("sha256",secret).update(stamp+".").update(raw).digest("hex");
 assert.equal(verifyStripeWebhook(raw,sig,secret,"test",now).id,"evt_example");
 assert.throws(()=>verifyStripeWebhook(Buffer.concat([raw,Buffer.from(" ")]),sig,secret,"test",now));
 assert.throws(()=>verifyStripeWebhook(raw,sig,secret,"live",now));
 assert.throws(()=>verifyStripeWebhook(raw,sig,secret,"test",now+301000));
});

test("subscription webhooks isolate services and retry rolled-back work", async () => {
 const {processSubscriptionWebhook} = await import("../apps/api/billing.ts");
 const env = {
  STRIPE_ENABLED:"true",STRIPE_MODE:"test",STRIPE_SECRET_KEY:"rk_test_example",
  STRIPE_WEBHOOK_SECRET:"whsec_example",STRIPE_DRIVE_WEBHOOK_SECRET:"whsec_drivetest",STRIPE_ACCOUNT_ID:"acct_example",
 };
 const restore = Object.fromEntries(Object.keys(env).map(key => [key,process.env[key]]));
 Object.assign(process.env,env);
 const signedEvent = (service:string) => {
  const raw = Buffer.from(JSON.stringify({
   id:"evt_subscription", type:"customer.subscription.updated",livemode:false,
   data:{object:{customer:"cus_example",metadata:{platform:"zunko",service}}},
  }));
  const stamp = Math.floor(Date.now()/1000);
  const signature = createHmac("sha256",env.STRIPE_DRIVE_WEBHOOK_SECRET).update(stamp+".").update(raw).digest("hex");
  return [raw,`t=${stamp},v1=${signature}`] as const;
 };
 let committed = false;
 let connections = 0;
 const pool = {async connect(){
  connections++;
  return {release(){},async query(sql:string){
   if(sql.startsWith("INSERT"))return {rowCount:committed?0:1};
   if(sql==="COMMIT")committed=true;
   return {rowCount:0};
  }};
 }} as unknown as import("pg").Pool;
 let reconciled = 0;
 const reconcile = async () => {reconciled++; if(reconciled===1) throw new Error("Provider temporarily unavailable");};
 try {
  assert.equal(await processSubscriptionWebhook(pool,...signedEvent("office"),"drive",reconcile),200);
  assert.equal(connections,0);
  await assert.rejects(processSubscriptionWebhook(pool,...signedEvent("drive"),"drive",reconcile));
  assert.equal(committed,false);
  assert.equal(await processSubscriptionWebhook(pool,...signedEvent("drive"),"drive",reconcile),200);
  assert.equal(await processSubscriptionWebhook(pool,...signedEvent("drive"),"drive",reconcile),200);
  assert.equal(reconciled,2);
 } finally {
  for (const [key,value] of Object.entries(restore)) {
   if (value===undefined) delete process.env[key];
   else process.env[key]=value;
  }
 }
});

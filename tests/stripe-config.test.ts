import {test} from "node:test";
import assert from "node:assert/strict";
import {stripeConfig, verifyStripeAccount} from "../apps/api/stripe-config.ts";
const env = {STRIPE_ENABLED:"true",STRIPE_MODE:"test",STRIPE_SECRET_KEY:"rk_test_example",STRIPE_WEBHOOK_SECRET:"whsec_example",STRIPE_ACCOUNT_ID:"acct_example"};
test("disabled by default",()=>assert.equal(stripeConfig({}),null));
test("valid restricted key",()=>assert.equal(stripeConfig(env)?.platform,"zunko"));
test("rejects wrong mode and missing webhook",()=>{
 assert.throws(()=>stripeConfig({...env,STRIPE_MODE:"live"}));
 assert.throws(()=>stripeConfig({...env,STRIPE_WEBHOOK_SECRET:""}));
 assert.throws(()=>stripeConfig({...env,STRIPE_MODE:"live",STRIPE_SECRET_KEY:"rk_live_example",RENDER_SERVICE_NAME:"preview"}));
});
test("rejects wrong Stripe account",async()=>{
 const config=stripeConfig(env)!;
 const request=async()=>new Response(JSON.stringify({id:"acct_other",charges_enabled:true}));
 await assert.rejects(verifyStripeAccount(config,request));
});

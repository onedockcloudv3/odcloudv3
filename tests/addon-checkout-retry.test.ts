import assert from "node:assert/strict";
import test from "node:test";
import {startSubscriptionCheckout} from "../apps/api/billing.ts";

function fakePool() {
  const statements:string[] = [];
  const client = {
    async query(sql:string) {
      statements.push(sql);
      if (sql.startsWith("SELECT stripe_customer")) return {rows:[{stripe_customer:"cus_retry_test"}]};
      return {rows:[]};
    },
    release() {},
  };
  return {statements, connect:async()=>client} as any;
}

for (const service of ["vault_shield","bundle"] as const) {
  test(`${service} expires an abandoned Stripe checkout and starts a fresh session`, async t => {
    const keys = {
      STRIPE_ENABLED:process.env.STRIPE_ENABLED,
      STRIPE_MODE:process.env.STRIPE_MODE,
      STRIPE_SECRET_KEY:process.env.STRIPE_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET:process.env.STRIPE_WEBHOOK_SECRET,
      STRIPE_ACCOUNT_ID:process.env.STRIPE_ACCOUNT_ID,
    };
    Object.assign(process.env, {
      STRIPE_ENABLED:"true",
      STRIPE_MODE:"test",
      STRIPE_SECRET_KEY:"sk_test_checkoutretry",
      STRIPE_WEBHOOK_SECRET:"whsec_checkoutretry",
      STRIPE_ACCOUNT_ID:"acct_checkoutretry",
    });
    t.after(() => {
      for (const [key,value] of Object.entries(keys)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    const calls:{path:string;method:string}[] = [];
    t.mock.method(globalThis,"fetch",async (input:any,init:any={}) => {
      const url = new URL(String(input));
      const path = url.pathname.replace("/v1/","");
      const method = init.method ?? "GET";
      calls.push({path,method});
      let payload:any = {};
      if (path === "checkout/sessions" && method === "GET" && url.searchParams.get("status") === "open") {
        payload = {data:[{id:"cs_abandoned",url:"https://checkout.stripe.test/old",metadata:{}}],has_more:false};
      } else if (path === "checkout/sessions" && method === "GET") {
        payload = {data:[],has_more:false};
      } else if (path === "subscriptions") {
        payload = {data:[],has_more:false};
      } else if (path === "checkout/sessions/cs_abandoned/expire") {
        payload = {id:"cs_abandoned",status:"expired"};
      } else if (path === "checkout/sessions" && method === "POST") {
        payload = {id:"cs_fresh",url:"https://checkout.stripe.test/fresh"};
      } else {
        throw new Error(`Unexpected Stripe request: ${method} ${path}`);
      }
      return {ok:true,json:async()=>payload} as Response;
    });

    const pool = fakePool();
    const result = await startSubscriptionCheckout(pool,"user_retry_test",service,"price_addon_test","https://onedock.test/account");
    assert.equal(result.url,"https://checkout.stripe.test/fresh");
    assert.deepEqual(calls.map(call=>call.path),[
      "checkout/sessions",
      "checkout/sessions",
      "checkout/sessions/cs_abandoned/expire",
      "subscriptions",
      "checkout/sessions",
    ]);
    assert.equal(calls.at(-1)?.method,"POST");
    assert.ok(pool.statements.includes("COMMIT"));
    assert.ok(!pool.statements.includes("ROLLBACK"));
  });
}

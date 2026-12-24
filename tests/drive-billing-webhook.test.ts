import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import test from "node:test";
import type {Pool} from "pg";
import {drivePlans} from "../apps/api/billing.ts";
import {processDriveWebhook} from "../apps/api/drive-billing-webhook.ts";

test("Drive webhook reconciles replays and preserves quota until cancellation takes effect", async t => {
  const env = {
    STRIPE_ENABLED: "true",
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_fixture",
    STRIPE_DRIVE_WEBHOOK_SECRET: "whsec_drivefixture",
    STRIPE_ACCOUNT_ID: "acct_fixture",
    STRIPE_PUBLISHABLE_KEY: "pk_test_fixture",
    STRIPE_PRICE_PLUS_MONTHLY: "price_driveplus",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  let status = "active";
  const events = new Set<unknown>();
  const quotas: number[] = [];
  const recordedSubscriptions = new Map<string, string>();
  const pool = {
    connect: async () => ({
      query: async (sql: string, args: unknown[] = []) => {
        if (sql.includes("INSERT INTO billing_stripe_events")) {
          if (events.has(args[1])) return {rowCount: 0};
          events.add(args[1]);
          return {rowCount: 1};
        }
        if (sql.includes("FROM drive_billing_customers")) return {rows: [{owner_id: "owner"}]};
        if (sql.startsWith("SELECT stripe_id")) {
          return {rows: Array.from(recordedSubscriptions, ([stripe_id, plan_key]) => ({stripe_id, plan_key}))};
        }
        if (sql.includes("INSERT INTO drive_billing_subscriptions")) recordedSubscriptions.set(String(args[0]), String(args[2]));
        if (sql.includes("INSERT INTO storage_quotas")) quotas.push(Number(args[1]));
        return {rows: []};
      },
      release: () => {},
    }),
  } as unknown as Pool;
  t.mock.method(globalThis, "fetch", async () => Response.json({
    data: [{id: "sub_drive", status, cancel_at_period_end: true, items: {data: [{price: {id: "price_driveplus"}}]}}],
    has_more: false,
  }));

  function event(id: string) {
    const raw = Buffer.from(JSON.stringify({
      id, type: "customer.subscription.updated", livemode: false,
      data: {object: {customer: "cus_drive"}},
    }));
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", env.STRIPE_DRIVE_WEBHOOK_SECRET).update(timestamp + ".").update(raw).digest("hex");
    return [raw, "t=" + timestamp + ",v1=" + signature] as const;
  }
  const activeEvent = event("evt_active");
  assert.equal(await processDriveWebhook(pool, activeEvent[0], ""), 400);
  assert.equal(await processDriveWebhook(pool, ...activeEvent), 200);
  assert.equal(await processDriveWebhook(pool, ...activeEvent), 200);
  status = "canceled";
  assert.equal(await processDriveWebhook(pool, ...event("evt_canceled")), 200);
  assert.deepEqual(quotas, [drivePlans[1].bytes, drivePlans[0].bytes]);
  assert.equal(recordedSubscriptions.size, 1);
});

test("Drive checkout verifies the advertised price before creating billing records", async t => {
  const {startCheckout} = await import("../apps/api/billing.ts");
  const env = {
    STRIPE_ENABLED: "true",
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_fixture",
    STRIPE_DRIVE_WEBHOOK_SECRET: "whsec_drivefixture",
    STRIPE_ACCOUNT_ID: "acct_fixture",
    STRIPE_PUBLISHABLE_KEY: "pk_test_fixture",
    STRIPE_BILLING_READY: "true",
    STRIPE_PRICE_PLUS_MONTHLY: "price_driveplus",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  let currency = "gbp";
  let billingOpened = false;
  const pool = {
    connect: async () => {
      billingOpened = true;
      return {
        query: async (sql: string) => ({
          rows: sql.startsWith("SELECT stripe_customer") ? [{stripe_customer: "cus_drive"}] : [],
        }),
        release: () => {},
      };
    },
  } as unknown as Pool;
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/v1/prices/price_driveplus") {
      return Response.json({active: true, currency, unit_amount: 299, recurring: {interval: "month", interval_count: 1}});
    }
    if (init?.method === "POST" && url.pathname === "/v1/checkout/sessions") {
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get("customer"), "cus_drive");
      assert.equal(body.get("line_items[0][price]"), "price_driveplus");
      assert.equal(body.get("subscription_data[metadata][service]"), "drive");
      return Response.json({url: "https://checkout.stripe.com/test"});
    }
    assert.ok(["/v1/checkout/sessions", "/v1/subscriptions"].includes(url.pathname));
    return Response.json({data: [], has_more: false});
  });

  await assert.rejects(startCheckout(pool, "owner", "https://example.com", "plus", "monthly"), /does not match/);
  assert.equal(billingOpened, false);
  currency = "usd";
  assert.deepEqual(await startCheckout(pool, "owner", "https://example.com", "plus", "monthly"), {
    url: "https://checkout.stripe.com/test",
  });
});

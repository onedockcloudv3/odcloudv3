import type {Pool, PoolClient} from "pg";
import {drivePlans, studentDrivePlans, stripePrice, studentDrivePrice, stripeRequest, processSubscriptionWebhook} from "./billing.ts";

type StripeSubscription = {
  id: string;
  status: string;
  metadata?: Record<string, string>;
  items: {data: Array<{price: {id: string}}>};
};

export function processDriveWebhook(pool: Pool, raw: Buffer, signature: string) {
  return processSubscriptionWebhook(pool, raw, signature, "drive", reconcileDriveCustomer);
}

export async function reconcileDriveCustomer(db: PoolClient, customer: string) {
  const {rows: [account]} = await db.query<{owner_id: string}>(
    "SELECT owner_id FROM drive_billing_customers WHERE stripe_customer = $1 FOR UPDATE", [customer],
  );
  if (account) {
    const {owner_id: owner} = account;
    const prices = new Map<string, {id:string;bytes:number}>();
    for (const plan of drivePlans) {
      for (const period of ["monthly", "annual"]) {
        const price = stripePrice(plan.id, period);
        if (price) prices.set(price, plan);
      }
    }

    for (const plan of studentDrivePlans) { const price=studentDrivePrice(plan.id); if(price) prices.set(price,plan); }

    // Read current provider state so delayed events and replays cannot restore old access.
    const subscriptions = await stripeRequest("subscriptions?" + new URLSearchParams({
      customer, status: "all", limit: "100",
    })) as {data: StripeSubscription[]; has_more: boolean};
    if (subscriptions.has_more) throw new Error("Drive subscription reconciliation requires pagination.");

    const {rows: previous} = await db.query<{stripe_id: string; plan_key: string}>(
      "SELECT stripe_id, plan_key FROM drive_billing_subscriptions WHERE owner_id = $1", [owner],
    );
    const previouslyTracked = new Map(previous.map(row => [row.stripe_id, row.plan_key]));
    let paidPlan: {bytes:number} = drivePlans[0];
    let hasDriveSubscription = false;
    for (const subscription of subscriptions.data) {
      const metadata = subscription.metadata;
      if (metadata?.platform && metadata.platform !== "zunko") continue;
      if (metadata?.service && metadata.service !== "drive") continue;
      if (metadata?.owner_id && metadata.owner_id !== owner) continue;
      const plan = subscription.items.data.map(item => prices.get(item.price.id)).find(Boolean);
      const trackedPlan = previouslyTracked.get(subscription.id);
      const grantsAccess = ["active", "trialing", "past_due"].includes(subscription.status);
      if (!plan && trackedPlan && grantsAccess) throw new Error("Unknown Drive subscription price.");
      const planKey = plan?.id ?? trackedPlan;
      if (!planKey) continue;
      hasDriveSubscription = true;
      if (plan && grantsAccess && plan.bytes > paidPlan.bytes) paidPlan = plan;
      await db.query(
        `INSERT INTO drive_billing_subscriptions (stripe_id, owner_id, plan_key, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (stripe_id) DO UPDATE SET plan_key = EXCLUDED.plan_key, status = EXCLUDED.status, updated_at = now()
         WHERE drive_billing_subscriptions.owner_id = EXCLUDED.owner_id
           AND (drive_billing_subscriptions.plan_key, drive_billing_subscriptions.status)
               IS DISTINCT FROM (EXCLUDED.plan_key, EXCLUDED.status)`,
        [subscription.id, owner, planKey, subscription.status],
      );
    }

    if (hasDriveSubscription || previous.length) {
      await db.query(
        `INSERT INTO storage_quotas (owner_id, limit_bytes, used_bytes)
         SELECT $1, $2, COALESCE(sum(bytes), 0) FROM storage_objects WHERE owner_id = $1
         ON CONFLICT (owner_id) DO UPDATE SET limit_bytes = EXCLUDED.limit_bytes`,
        [owner, paidPlan.bytes],
      );
    }
  }
}

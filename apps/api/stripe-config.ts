export function stripeConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.STRIPE_ENABLED !== "true") return null;
  const mode = env.STRIPE_MODE;
  if (mode !== "test" && mode !== "live") throw new Error("Stripe mode must be test or live");
  const secret = (env.STRIPE_SECRET_KEY ?? "").trim();
  if (!new RegExp("^(sk|rk)_" + mode + "_[A-Za-z0-9]+$").test(secret)) throw new Error("Invalid Stripe server credential or mode");
  if (mode === "live" && /staging|preview|sandbox/.test((env.RENDER_SERVICE_NAME ?? "").toLowerCase())) throw new Error("Live Stripe forbidden in non-production");
  const webhook = (env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  if (!/^whsec_[A-Za-z0-9+/=]+$/.test(webhook.trim())) throw new Error("Missing or invalid Stripe webhook credential");
  const account = (env.STRIPE_ACCOUNT_ID ?? "").trim();
  if (!/^acct_[A-Za-z0-9]+$/.test(account)) throw new Error("Missing Stripe account ID");
  const publishable = env.STRIPE_PUBLISHABLE_KEY;
  if (publishable && !publishable.startsWith("pk_" + mode + "_")) throw new Error("Stripe public credential mode mismatch");
  return {mode, secret, webhook, account, platform: "zunko", currency: "usd"} as const;
}
export async function verifyStripeAccount(config: NonNullable<ReturnType<typeof stripeConfig>>, request = fetch) {
  const response = await request("https://api.stripe.com/v1/account", {headers: {Authorization: "Bearer " + config.secret}, signal: AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error("Stripe account verification failed");
  const account = await response.json() as {id?: string; charges_enabled?: boolean};
  if (account.id !== config.account || account.charges_enabled !== true) throw new Error("Stripe account mismatch or charges disabled");
}

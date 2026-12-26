const FALLBACK_PLAN_NAMES = {
  plus: "OneDock Plus",
  premium500: "OneDock Premium 500 GB",
  premium: "OneDock Premium",
  ultimate: "OneDock Ultimate",
  ultimate3: "OneDock Ultimate Plus",
  ultimate5: "OneDock Ultimate Max"
};

const APPLICATION_NAMES = {
  ai: "AI",
  backup: "Backup",
  music: "Music",
  office: "Office",
  photos: "Photos",
  sync: "Sync",
  transfer: "Transfer",
  vault: "Vault",
  videos: "Videos"
};

export function resolvePremiumMembership(membership = {}, catalogue = {}) {
  const planKeys = [...new Set(
    (Array.isArray(membership.bundlePlans) ? membership.bundlePlans : [])
      .filter(key => typeof key === "string" && key.length > 0)
  )];
  const availablePlans = Array.isArray(catalogue.plans) ? catalogue.plans : [];
  const plans = planKeys.map(key => availablePlans.find(plan => plan.plan_key === key) || {
    plan_key: key,
    name: FALLBACK_PLAN_NAMES[key] || key
  });
  plans.sort((a, b) => Number(a.storage_bytes || 0) - Number(b.storage_bytes || 0));
  const effectivePlan = plans.at(-1) || null;
  const applications = [...new Set(
    (Array.isArray(membership.bundleApplications) ? membership.bundleApplications : [])
      .filter(key => typeof key === "string")
  )].map(key => APPLICATION_NAMES[key] || key);
  return {
    active: planKeys.length > 0,
    planKeys,
    plan: effectivePlan,
    planName: effectivePlan?.name || FALLBACK_PLAN_NAMES[effectivePlan?.plan_key] || "OneDock membership",
    applications
  };
}

function addText(document, host, tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  host.append(node);
  return node;
}

function addLink(document, host, label, href) {
  const link = document.createElement("a");
  link.className = "od-premium-cta";
  link.href = href;
  link.textContent = label;
  host.append(link);
  return link;
}

export function renderPremiumMembership(host, membership, document) {
  host.replaceChildren();
  if (membership.active) {
    addText(document, host, "h2", "Your OneDock membership");
    addText(document, host, "p", "Your membership is active.");
    addText(document, host, "p", "Plan: " + membership.planName);
    if (membership.applications.length) {
      addText(document, host, "p", "Included applications: " + membership.applications.join(", "));
    }
    addLink(document, host, "Manage billing and subscription", "/account#billing-panel");
  } else {
    addText(document, host, "h2", "No active OneDock membership");
    addText(document, host, "p", "There is no active Premium, Plus or Ultimate bundle membership on this account.");
    addLink(document, host, "View membership plans", "/storage");
  }
}

export async function checkPremiumMembership(host, fetcher = globalThis.fetch, document = globalThis.document) {
  if (!host || typeof fetcher !== "function" || !document) return;
  host.setAttribute("aria-busy", "true");
  try {
    const [membershipResponse, catalogueResponse] = await Promise.all([
      fetcher("/api/account/subscriptions", { credentials: "same-origin", cache: "no-store" }),
      fetcher("/api/account/bundle-plans", { credentials: "same-origin", cache: "no-store" }).catch(() => null)
    ]);
    if (membershipResponse.status === 401) {
      host.replaceChildren();
      addText(document, host, "h2", "Sign in to check your membership");
      addText(document, host, "p", "Your current membership status is available after you sign in.");
      addLink(document, host, "Open account", "/account");
      return;
    }
    if (!membershipResponse.ok) {
      throw new Error("Membership status request failed (" + membershipResponse.status + ").");
    }
    const membership = await membershipResponse.json();
    let catalogue = { plans: [] };
    if (catalogueResponse?.ok) {
      try {
        catalogue = await catalogueResponse.json();
      } catch {
        // The catalogue only supplies display names. Entitlements remain authoritative.
      }
    }
    renderPremiumMembership(host, resolvePremiumMembership(membership, catalogue), document);
  } catch {
    host.replaceChildren();
    addText(document, host, "h2", "Membership status unavailable");
    addText(document, host, "p", "We couldn't check your membership just now. Please refresh the page and try again.");
    addLink(document, host, "Open account", "/account");
  } finally {
    host.setAttribute("aria-busy", "false");
  }
}

if (typeof document !== "undefined") {
  const start = () => {
    const host = document.querySelector("#premium-membership-status");
    if (host) void checkPremiumMembership(host);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}

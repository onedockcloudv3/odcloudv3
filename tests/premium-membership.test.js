import test from "node:test";
import assert from "node:assert/strict";
import {parseHTML} from "linkedom";
import {checkPremiumMembership,resolvePremiumMembership} from "../apps/web/premium-membership.js";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("only active central bundle entitlements count as a OneDock membership", () => {
  const result = resolvePremiumMembership({
    subscriptions: [
      {service:"drive",plan:"2tb",status:"active"},
      {service:"office",plan:"premium",status:"active"},
      {service:"photos",plan:"premium",status:"trialing"}
    ],
    bundlePlans: [],
    bundleApplications: []
  });
  assert.equal(result.active, false);
  assert.equal(result.plan, null);
});

test("active central bundle memberships resolve a catalogue plan and applications", () => {
  const result = resolvePremiumMembership({
    bundlePlans: ["plus","premium"],
    bundleApplications: ["office","photos","music"]
  }, {
    plans: [
      {plan_key:"plus",name:"OneDock Plus",storage_bytes:100*1024**3},
      {plan_key:"premium",name:"OneDock Premium",storage_bytes:1024**4}
    ]
  });
  assert.equal(result.active, true);
  assert.equal(result.planName, "OneDock Premium");
  assert.deepEqual(result.applications, ["Office","Photos","Music"]);
});

test("membership remains detectable when the optional plan catalogue is unavailable", () => {
  const result = resolvePremiumMembership({bundlePlans:["ultimate3"],bundleApplications:["transfer"]});
  assert.equal(result.active, true);
  assert.equal(result.planName, "OneDock Ultimate Plus");
  assert.deepEqual(result.applications, ["Transfer"]);
});

test("past-due standalone subscriptions do not create active bundle access", () => {
  const result = resolvePremiumMembership({
    subscriptions: [
      {service:"bundle",plan:"premium",status:"past_due"},
      {service:"drive",plan:"premium",status:"active"}
    ],
    bundlePlans: [],
    bundleApplications: []
  });
  assert.equal(result.active, false);
});

test("Premium page displays bundle membership even when its catalogue endpoint fails", async () => {
  const {document} = parseHTML('<section id="membership"></section>');
  const host = document.querySelector("#membership");
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    if (url === "/api/account/subscriptions") {
      return {status:200,ok:true,json:async()=>({bundlePlans:["premium"],bundleApplications:["office","photos"]})};
    }
    return {status:503,ok:false,json:async()=>({})};
  };
  await checkPremiumMembership(host,fetcher,document);
  assert.match(host.textContent,/Your membership is active/);
  assert.match(host.textContent,/OneDock Premium/);
  assert.match(host.textContent,/Office, Photos/);
  assert.equal(host.querySelector("a")?.getAttribute("href"),"/account#billing-panel");
  assert.equal(calls.length,2);
});

test("Premium page gives a sign-in action for an unauthenticated session", async () => {
  const {document} = parseHTML('<section id="membership"></section>');
  const host = document.querySelector("#membership");
  await checkPremiumMembership(host,async()=>({status:401,ok:false,json:async()=>({})}),document);
  assert.match(host.textContent,/Sign in to check your membership/);
  assert.equal(host.querySelector("a")?.getAttribute("href"),"/account");
});

test("Premium page loads the dedicated membership checker instead of the fragile inline script", () => {
  const html = read("apps/web/premium.html");
  const server = read("apps/api/server.ts");
  assert.match(html, /<script type="module" src="\/premium-membership\.js"><\/script>/);
  assert.doesNotMatch(html, /fetch\("\/api\/account\/subscriptions"/);
  assert.match(server, /scripts\.set\("\/premium-membership\.js",webFile\("premium-membership\.js"\)\)/);
});

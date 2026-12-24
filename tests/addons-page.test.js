import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const readWeb=name=>readFileSync(new URL("../apps/web/"+name,import.meta.url),"utf8");
const readApi=name=>readFileSync(new URL("../apps/api/"+name,import.meta.url),"utf8");

test("Add-ons is served as its own page and does not load the Account/Storage template",()=>{
  const server=readApi("server.ts");
  const html=readWeb("addons.html");
  assert.match(server,/\["\/addons", webFile\("addons\.html"\)\]/);
  assert.match(server,/scripts\.set\("\/addons\.js",webFile\("addons\.js"\)\)/);
  assert.match(server,/\["\/addons\.css", "text\/css; charset=utf-8"\]/);
  assert.match(html,/<title>Add-ons \| OneDock<\/title>/);
  assert.match(html,/id="addons-page"/);
  assert.match(html,/id="addon-status"/);
  assert.match(html,/src="\/addons\.js\?v=/);
  assert.doesNotMatch(html,/account\.js|billing-panel|Storage &amp; memberships/);
});

test("Add-ons page loads its own session and Vault Shield actions",()=>{
  const js=readWeb("addons.js");
  assert.match(js,/api\("session"\)/);
  assert.match(js,/api\("vault-shield"\)/);
  assert.match(js,/api\("vault-shield-checkout"/);
  assert.match(js,/service:"vault_shield",operation:"manage"/);
  assert.match(js,/retry\.addEventListener\("click"/);
  assert.match(js,/for\(const button of planButtons\)button\.addEventListener/);
});

test("Storage's Add-ons link opens the OneDock dedicated page",()=>{
  const account=readWeb("account.js");
  const server=readApi("server.ts");
  assert.match(account,/href="\/addons">Add-ons/);
  assert.match(server,/item\.href==="\/addons"\?"\/addons"/);
});

test("missing optional Account forms cannot throw while binding submit listeners",()=>{
  const account=readWeb("account.js");
  assert.match(account,/const target = content\.querySelector\(selector\);\s*if \(!target\) return false;\s*target\.addEventListener\("submit"/);
});

\ntest("My Add-ons lists only separately purchased Vault Shield, not base app subscriptions",()=>{\n  const js=readWeb("my-addons.js");\n  assert.match(js,/api\\/account\\/vault-shield/);\n  assert.match(js,/shield\\.premium===true&&shield\\.plan===\"shield\"/);\n  assert.doesNotMatch(js,/api\\/account\\/subscriptions|for\\(const x of/);\n});\n
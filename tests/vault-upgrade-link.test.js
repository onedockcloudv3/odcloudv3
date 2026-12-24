import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Vault Standard upgrade is a prominent Add-ons button", () => {
  const html = read("apps/web/vault.html");
  const js = read("apps/web/vault.js");
  const css = read("apps/web/vault.css");

  assert.match(html, /<a class="vault-upgrade-button" href="\/addons">Upgrade to Vault Shield<\/a>/);
  assert.match(html, /vault\.css\?v=vaultshieldbutton1/);
  assert.match(js, /link\.href=vaultPremium\?"\/storage#addons":"\/addons"/);
  assert.match(js, /link\.classList\.toggle\("vault-upgrade-button",!vaultPremium\)/);
  assert.match(css, /\.vault \.vault-upgrade-button\{display:inline-flex/);
  assert.match(css, /background:#ffdf00;color:#101010!important/);
  assert.match(css, /\.vault \.vault-upgrade-button:focus-visible/);
});

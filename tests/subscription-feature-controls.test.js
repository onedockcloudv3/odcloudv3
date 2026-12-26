import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../apps/web/account.js", import.meta.url), "utf8");
const helper = source.slice(source.indexOf("function installFeatureGroupControls("), source.indexOf("async function loadBundles("));

class Element {
  constructor() {
    this.attrs = new Map();
    this.listeners = new Map();
    this.children = [];
    this.open = false;
  }
  setAttribute(name, value) { this.attrs.set(name, value); }
  getAttribute(name) { return this.attrs.get(name); }
  addEventListener(name, fn) { this.listeners.set(name, fn); }
  append(...children) { this.children.push(...children); }
  after(el) { this.afterElement = el; }
  fire(name) { this.listeners.get(name)?.(); }
}

test("subscription comparison controls expand, collapse and reflect individual toggles", () => {
  const heading = new Element();
  const groups = Array.from({length:8}, () => new Element());
  const comparison = {
    querySelectorAll: selector => selector === "details.feature-group" ? groups : [],
    querySelector: selector => selector === "h2" ? heading : null,
  };
  const document = {createElement: () => new Element()};
  const install = new Function("document", helper + "\nreturn installFeatureGroupControls;")(document);
  install(comparison);
  const [expand, collapse] = heading.afterElement.children;
  assert.equal(expand.type, "button");
  assert.equal(collapse.type, "button");
  assert.equal(expand.textContent, "Expand all");
  assert.equal(collapse.textContent, "Collapse all");
  assert.equal(expand.getAttribute("aria-disabled"), "false");
  assert.equal(collapse.getAttribute("aria-disabled"), "true");
  assert.equal(expand.getAttribute("aria-controls"), groups.map(g => g.id).join(" "));
  assert.equal(new Set(groups.map(g => g.id)).size, 8);
  expand.fire("click");
  assert.ok(groups.every(group => group.open));
  assert.equal(expand.getAttribute("aria-disabled"), "true");
  groups[0].open = false;
  groups[0].fire("toggle");
  assert.equal(expand.getAttribute("aria-disabled"), "false");
  collapse.fire("click");
  assert.ok(groups.every(group => !group.open));
  assert.equal(collapse.getAttribute("aria-disabled"), "true");
  groups[1].open = true;
  groups[1].fire("toggle");
  assert.equal(collapse.getAttribute("aria-disabled"), "false");
  assert.match(source, /installFeatureGroupControls\(comparison\)/);
});

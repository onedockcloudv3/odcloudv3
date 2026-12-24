import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("OneDock design tokens define light, dark and high-contrast semantic palettes",()=>{
 const css=read("apps/web/onedock-design-system.css");
 for(const token of ["--od-bg","--od-surface","--od-text","--od-border","--od-accent"])assert.ok(css.includes(token),token);
 assert.match(css,/:root\[data-theme=dark\]/);
 assert.match(css,/:root\[data-theme=contrast\]/);
 assert.match(css,/--z-bg:var\(--od-bg\)/);
});
test("shared UI primitives expose reusable card, button and page-header components",()=>{
 const js=read("apps/web/onedock-ui.js");
 for(const api of ["card","button","pageHeader","setTheme"])assert.match(js,new RegExp(api));
});
test("server injects the canonical design system and shared UI primitives on every rendered page",()=>{
 const server=read("apps/api/server.ts");
 assert.match(server,/onedock-design-system\.css\?v=1/);
 assert.match(server,/onedock-ui\.js\?v=1/);
});

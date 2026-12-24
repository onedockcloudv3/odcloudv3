import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("the page framework is loaded once as the final shared layout layer", () => {
  const server = read("apps/api/server.ts");
  const master = read("apps/web/zunko-master.css");
  const assets = server.slice(server.indexOf("const brandAssets"), server.indexOf("// Exact allowlist"));
  assert.match(server, /onedock-page-framework\\.css\\?v=6/);
  assert.match(assets, /\/onedock-page-framework\.css/);
  assert.match(assets, /\/workspace-unified\.css/);
  assert.doesNotMatch(server, /workspace-unified\.css\?v=5/);
  assert.match(master, /workspace-unified\.css/);
});

test("non-media workspace pages receive the same full-width global sidebar", () => {
  const css = read("apps/web/onedock-page-framework.css");
  const server = read("apps/api/server.ts");
  assert.match(css, /body\.zunko-workspace:not\(:has\(>\.zunko-app-dock\)\)\s*\{\s*padding-left:var\(--od-shell-sidebar-width\)!important/);
  assert.match(css, /\.zunko-global-rail:not\(\[hidden\]\)[\s\S]*?width:var\(--od-shell-sidebar-width\)!important/);
  assert.match(css, /\.zunko-global-rail nav>\.zunko-rail-group>summary/);
  assert.match(css, /body\.zunko-workspace \.zunko-main-menu-toggle\{display:none!important\}/);
  assert.match(server, /const groupActive=entries\.some\(i=>appRoute\(i\.href\)===current\)/);
});

test("Drive and Photos use the same canonical two-column geometry", () => {
  const css = read("apps/web/onedock-page-framework.css");
  assert.match(css, /:is\(\.app-shell,\.photos-workspace\)[\s\S]*?grid-template-columns:var\(--od-shell-sidebar-width\) minmax\(0,1fr\)!important/);
  assert.match(css, /\.app-shell>\.sidebar,\.photos-workspace>\.photos-sidebar/);
  assert.match(css, /--od-shell-sidebar-width:var\(--od-sidebar-width,248px\)/);
});

test("Music and Videos resolve as first-class app routes with legacy URL compatibility",()=>{
  const server=read("apps/api/server.ts");
  const drive=read("apps/web/drive.js");
  const nav=read("apps/web/site-nav.js");
  assert.match(server,/pages\.set\("\/music",\s*webFile\("drive\.html"\)\)/);
  assert.match(server,/pages\.set\("\/videos",\s*webFile\("drive\.html"\)\)/);
  assert.match(server,/const appRoute = \(href:string\) => href === "\/drive\?view=music" \? "\/music"/);
  assert.match(server,/pathname === "\/music" \|\| pathname === "\/videos"/);
  assert.match(drive,/location\.pathname==="\/music"\)params\.set\("view","music"\)/);
  assert.match(drive,/location\.pathname==="\/videos"\)params\.set\("view","videos"\)/);
  assert.match(nav,/url\.pathname==="\/drive"&&url\.searchParams\.get\("view"\)==="music"\?"\/music"/);
});

test("Drive's details rail is symmetrical on desktop and stacks below the workspace on smaller screens",()=>{
  const css=read("apps/web/onedock-page-framework.css");
  assert.match(css,/@media\(min-width:1101px\)[\s\S]*?\.app-shell\.details-open\{\s*grid-template-columns:var\(--od-shell-sidebar-width\) minmax\(0,1fr\) var\(--od-shell-sidebar-width\)!important/);
  assert.match(css,/\.app-shell\.details-open>#drive-details\{[\s\S]*?grid-column:3!important[\s\S]*?max-width:var\(--od-shell-sidebar-width\)!important/);
  assert.match(css,/@media\(min-width:701px\) and \(max-width:1100px\)[\s\S]*?grid-row:2!important/);
  assert.match(css,/@media\(max-width:700px\)[\s\S]*?#drive-details[\s\S]*?max-width:none!important/);
});

test("Office's injected sidebar shares the standard width and aligns its workspace", () => {
  const css = read("apps/web/onedock-page-framework.css");
  assert.match(css, /\.onedock-office-sidebar[\s\S]*?width:var\(--od-shell-sidebar-width\)!important/);
  assert.match(css, /body:has\(>\.onedock-office-sidebar\)>:is\(\.office-tools-header,main,\.office-workspace\)/);
  assert.match(css, /@media\(max-width:650px\)[\s\S]*?\.onedock-office-sidebar\{[\s\S]*?position:relative!important/);
});

test("nested submenus have a shared keyboard-friendly visual and layout contract", () => {
  const css = read("apps/web/onedock-page-framework.css");
  assert.match(css, /nav details>summary/);
  assert.match(css, /nav details>:is\(div,nav,ul,\[role=group\]\)/);
  assert.match(css, /nav ul ul/);
  assert.match(css, /nav details\[open\]>summary/);
  assert.match(css, /nav details:not\(\[open\]\)>:is\(div,nav,ul,\[role=group\]\)\{display:none!important\}/);
  assert.match(css, /nav \[hidden\]\{display:none!important\}/);
  assert.match(css, /:focus-visible/);
});

test("Photos mobile navigation and shared UI primitives remain parseable", () => {
  const photos = read("apps/web/photos.js");
  const ui = read("apps/web/onedock-ui.js");
  assert.match(photos, /const photoMenu=document\.createElement\("div"\)/);
  assert.match(photos, /const photoMenuToggle=document\.createElement\("button"\)/);
  assert.doesNotMatch(photos, /const photoMenu=document\.createElement\("button"\)/);
  assert.match(ui, /window\.OneDockUI/);
  assert.match(ui, /window\.OneDockUI = Object\.freeze\(\{\s*card,/s);
});

test("global navigation and app switcher use theme-aware shared surfaces", () => {
  const css = read("apps/web/onedock-page-framework.css");
  for (const token of ["--od-shell-surface","--od-shell-text","--od-shell-muted","--od-shell-active","--od-shell-accent"]) {
    assert.ok(css.includes(token), token);
  }
  assert.match(css, /\.zunko-site-header-inner/);
  assert.match(css, /\.od-top-nav/);
  assert.match(css, /\.zunko-app-dock/);
  assert.match(css, /\.zunko-global-rail/);
  assert.match(css, /\.zunko-bottom-nav/);
});

test("tablet and mobile layouts preserve the shell without desktop-width overflow", () => {
  const css = read("apps/web/onedock-page-framework.css");
  assert.match(css, /@media\(max-width:1040px\)/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(css, /overflow-x:auto/);
  assert.match(css, /@media\(max-width:650px\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});


test("app-dock workspaces cancel the legacy global-rail offset after the workspace class is applied",()=>{
  const css=read("apps/web/onedock-page-framework.css");
  assert.match(css,/body\.zunko-workspace:has\(>\.zunko-app-dock\)\{padding-left:0!important;transition:none!important\}/);
  assert.match(css,/body\.zunko-workspace:has\(>\.zunko-app-dock\)>\.zunko-global-rail\{display:none!important\}/);
});


test("mobile media workspaces override legacy desktop columns and keep one full-width canvas",()=>{
  const css=read("apps/web/onedock-page-framework.css");
  const server=read("apps/api/server.ts");
  assert.match(css,/@media screen and \(max-width:1040px\)[\s\S]*?body\.onedock-media-page \.app-shell[\s\S]*?grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(css,/body\.onedock-media-page \.app-shell>#workspace[\s\S]*?width:100%!important/);
  assert.match(css,/\.workspace-mobile-menu-toggle~\.workspace-mobile-menu-toggle/);
  assert.match(css,/body\.onedock-media-page \.zunko-app-dock[\s\S]*?overflow-x:auto!important/);
  assert.match(css,/body\.onedock-media-page #onedock-chase-launcher[\s\S]*?position:fixed!important/);
  assert.match(server,/onedock-page-framework\.css\?v=6/);
  assert.match(server,/attrs\.match\(\/\\sclass=/);
});


test("mobile menu controller captures clicks and blocks legacy double-toggle handlers",()=>{
  const nav=read("apps/web/site-nav.js");
  const server=read("apps/api/server.ts");
  const drive=read("apps/web/drive.html");
  assert.match(nav,/event\.stopImmediatePropagation\(\)/);
  assert.match(nav,/\}, true\);/);
  assert.match(nav,/aria-controls/);
  assert.match(nav,/classList\.toggle\("is-open", open\)/);
  assert.match(server,/site-nav\.js\?v=mobile-menus-capture3/);
  assert.match(drive,/drive\.js\?v=mobile-menus-capture3/);
});


test("mobile workspace failsafe forces full-width columns without relying on body classes",()=>{
  const css=read("apps/web/onedock-page-framework.css");
  const server=read("apps/api/server.ts");
  assert.match(css,/:is\\(\\.app-shell,\\.photos-workspace,\\.radio-app-shell\\)[\\s\\S]*?grid-template-columns:minmax\\(0,1fr\\)!important/);
  assert.match(css,/workspace-mobile-menu-options :is\\(a,button\\)[\\s\\S]*?writing-mode:horizontal-tb!important/);
  assert.match(server,/onedock-page-framework\\.css\\?v=mobile-column-failsafe7/);
});

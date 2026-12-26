import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("shared shell does not inject an Install Zunko prompt", () => {
  const mobile = read("apps/web/zunko-mobile.js");
  assert.doesNotMatch(mobile, /Install Zunko|zunko-install-button|beforeinstallprompt/);
});

test("light-only workspace overrides do not mask the dark theme", () => {
  const css = read("apps/web/zunko-readable.css");
  assert.doesNotMatch(css, /:root:not\(\[data-theme=contrast\]\)/);
  assert.match(css, /:root:not\(\[data-theme=dark\]\):not\(\[data-theme=contrast\]\)/);
});

test("shared brand mark is doubled on desktop and mobile", () => {
  const brand = read("apps/web/brand.css");
  const mobile = read("apps/web/zunko-mobile.css");
  assert.match(brand, /\.zunko-brand\{font-size:46px/);
  assert.match(brand, /\.zunko-brand img\{width:60px;height:60px\}/);
  assert.match(mobile, /\.zunko-brand img\{width:120px;height:46px/);
});

test("unavailable roadmap destinations are labelled Coming soon", () => {
  const server = read("apps/api/server.ts");
  const home = read("apps/web/index.html");
  const roadmap = read("apps/web/roadmap.html");
  assert.match(server, /available \? action : "Coming soon"/);
  assert.match(server, /options\?\.storage \?[^:]+: "Coming soon"/);
  assert.doesNotMatch(home, /View roadmap/);
  assert.match(roadmap, /<span class="ecosystem-action">Coming soon<\/span>/);
});

test("admin navigation uses theme-aware surface and text tokens", () => {
  const css = read("apps/web/admin.css");
  assert.match(css, /\.admin-nav[^\n]*background:var\(--z-surface\)/);
  assert.match(css, /\.admin-nav button\{background:transparent;color:var\(--z-text\)/);
  assert.doesNotMatch(css, /\.admin-nav\{[^}]*background:var\(--z-text\)/);
});


test("Roadmap is in the shared footer, not in any navbar", () => {
  const server = read("apps/api/server.ts");
  const footerCss = read("apps/web/zunko-readable.css");
  const home = read("apps/web/index.html");
  const roadmap = read("apps/web/roadmap.html");
  assert.equal(server.includes('link("/roadmap","Roadmap")'), false);
  assert.equal(server.includes('link("/roadmap","Help and roadmap")'), false);
  assert.equal(server.includes('if(item.href==="/roadmap")return false;'), true);
  assert.equal(server.includes('<footer class="zunko-legal-footer" aria-label="Site footer">'), true);
  assert.equal(server.includes('<a href="/roadmap">Roadmap</a>'), true);
  assert.equal(server.includes('<a href="/terms">Terms of Service</a>'), true);
  assert.equal(server.includes('<a href="/privacy">Privacy Notice</a>'), true);
  assert.equal(server.includes('<nav aria-label="Footer navigation">'), true);
  assert.equal(footerCss.includes(".zunko-legal-footer{display:flex;"), true);
  assert.equal(footerCss.includes("border-top:1px solid var(--z-border)"), true);
  assert.equal(footerCss.includes(".zunko-legal-footer a:hover"), true);
  assert.equal(home.includes('<footer class="wrap">'), false);
  assert.equal(roadmap.includes('<footer class="wrap">'), false);
});


test("frontend defaults to system colour mode and comfortable density", () => {
  const theme = read("apps/web/theme.js");
  const presentation = read("apps/api/presentation.ts");
  assert.match(theme, /defaultMode=document\.documentElement\.dataset\.defaultTheme\|\|"system"/);
  assert.match(theme, /dataset\.density=\["compact","comfortable","spacious"\]\.includes\(density\)\?density:"comfortable"/);
  assert.match(presentation, /theme:"system",font:"System"/);
});

test("Family membership uses a full-width two-column layout", () => {
  const account = read("apps/web/account.js");
  const styles = read("apps/web/account.html");
  assert.match(account, /classList\.add\("family-settings"\)/);
  assert.doesNotMatch(account, /d\.style\.gridColumn="1\/-1"/);
  assert.doesNotMatch(account, /gift\.hidden=true;business\.hidden=true/);
  assert.match(styles, /#family-membership\{grid-column:1;grid-row:1 \/ span 2\}/);
  assert.match(styles, /#gift-premium\{grid-column:2;grid-row:1\}/);
  assert.match(styles, /#business-membership\{grid-column:2;grid-row:2\}/);
});

test("Business and Transfer controls retain readable yellow contrast", () => {
  const business = read("apps/web/business.html");
  const transfer = read("apps/web/transfer.css");
  assert.match(business, /button:not\(\.secondary\):not\(\.danger\):not\(\.business-option\).*background:#ffdf00!important;color:#172033!important/);
  assert.match(business, /:root\[data-theme=dark\] body\.business-page/);
  assert.match(transfer, /\.transfer-upload-cta\{background:#ffdf00!important;color:#172033!important/);
  assert.match(transfer, /background:#fff8d6!important;color:#172033!important/);
  assert.match(transfer, /#source-files button\[aria-pressed=true\]\{background:#facc15!important;color:#172033!important/);
  assert.match(transfer, /html\[data-theme\] body:has\(main\.transfer\)\{background:var\(--z-bg\)!important/);
});

test("final site-wide theme layer fixes Forms and PDF contrast in light, dark and contrast modes", () => {
  const css = read("apps/web/zunko-theme-overrides.css");
  const server = read("apps/api/server.ts");
  assert.ok(server.includes("zunko-theme-overrides.css?v=4"));
  assert.ok(server.includes('pathname==="/zunko-theme-overrides.css"'));
  assert.ok(server.includes("res.end(themeOverrideStyle)"));
  assert.ok(css.includes("body.forms-page"));
  assert.ok(css.includes("forms-card"));
  assert.ok(css.includes("--forms-accent:var(--z-accent)"));
  assert.ok(css.includes("body .pdf-editor #tools"));
  assert.ok(css.includes("#canvas{background:#fff!important}"));
  assert.ok(css.includes("--z-on-warning:#422006"));
  assert.ok(css.includes(":root[data-theme=contrast]"));
  assert.ok(css.includes(".warn,.btn-warning"));
  assert.ok(css.includes("color:var(--z-on-warning)!important"));
  assert.ok(css.includes("body.music-workspace .workspace-body"));
  assert.ok(css.includes("#files[data-view=music] .file-name"));
});

test("Photos keeps its left sidebar above the narrow-phone breakpoint", () => {
  const css = read("apps/web/workspace-unified.css");
  const server = read("apps/api/server.ts");
  assert.match(css, /\.photos-workspace\{[\s\S]*?grid-template-columns:var\(--workspace-nav-width,232px\) minmax\(0,1fr\)!important/);
  assert.match(css, /\.photos-workspace>\.photos-sidebar nav\.photo-dedicated-nav>\.workspace-mobile-menu-options\{[\s\S]*?display:grid!important/);
  assert.match(css, /@media\(max-width:650px\)[\s\S]*?grid-template-columns:minmax\(0,1fr\)!important/);
  assert.ok(server.includes("onedock-page-framework.css?v=1"));
});

test("Dark theme uses the Business navy and gold design system across workspaces", () => {
  const tokens = read("apps/web/zunko-themes.css");
  const css = read("apps/web/zunko-theme-overrides.css");
  const server = read("apps/api/server.ts");
  assert.ok(tokens.includes("--z-bg:#10151e"));
  assert.ok(tokens.includes("--z-surface:#1c2634"));
  assert.ok(tokens.includes("--z-accent:#ffdf00"));
  assert.ok(tokens.includes("--z-on-accent:#172033"));
  assert.ok(css.includes("--z-muted:#c4cfdf!important"));
  assert.ok(css.includes("background:linear-gradient(115deg,#17346f,#244fa5 72%,#2264c5)!important"));
  assert.ok(css.includes(".zunko-search-trigger,.zunko-mobile-search"));
  assert.ok(css.includes(".dashboard-panel"));
  assert.ok(server.includes("zunko-theme-overrides.css?v=4"));
  const theme = read("apps/web/theme.js");
  assert.match(theme, /selection==="system"\?\(system\.matches\?"dark":"light"\)/);
});

test("Zunko Flow uses the OneDock theme instead of hard-coded white surfaces", () => {
  const flow = read("apps/web/audius.js");
  const drive = read("apps/web/drive.js");
  const html = read("apps/web/drive.html");
  assert.ok(flow.includes(".zunko-flow{background:var(--z-surface)!important;color:var(--z-text)!important"));
  assert.ok(flow.includes("background:var(--z-bg)!important;color:var(--z-text)!important"));
  assert.ok(flow.includes("border:1px solid var(--z-border)"));
  assert.ok(flow.includes("color:var(--z-muted)!important"));
  assert.ok(flow.includes(":root[data-theme=dark] .zunko-flow .flow-hero"));
  assert.ok(flow.includes("background:var(--z-accent)!important;color:var(--z-on-accent)!important"));
  assert.ok(flow.includes("body.music-workspace .music-home{background:var(--z-bg)!important"));
  assert.ok(drive.includes("./audius.js?v=flow-dark-theme2"));
  assert.ok(html.includes("/drive.js?v=media-nav-ready1"));
});

test("Dashboard follows the Business navy and gold palette in dark and System-dark modes", () => {
  const css = read("apps/web/zunko-theme-overrides.css");
  const server = read("apps/api/server.ts");
  const dashboard = read("apps/web/dashboard.html");
  assert.ok(css.includes(":root[data-theme=dark] .dashboard{"));
  assert.ok(css.includes("--z-bg:#10151e!important"));
  assert.ok(css.includes(":root[data-theme=dark] body:has(.dashboard)"));
  assert.ok(css.includes(":root[data-theme=dark] .dashboard .dashboard-apps a[data-app]"));
  assert.ok(css.includes(":root[data-theme=dark] .dashboard :is(.dashboard-heading button,.dashboard-actions a,.dashboard-features-button)"));
  assert.ok(css.includes("background:linear-gradient(115deg,#17346f,#244fa5 72%,#2264c5)!important"));
  assert.ok(server.includes("zunko-theme-overrides.css?v=4"));
  assert.ok(dashboard.includes('class="dashboard"'));
  const theme = read("apps/web/theme.js");
  assert.match(theme, /selection==="system"\?\(system\.matches\?"dark":"light"\)/);
});


test("Account, Family and Subscriptions have a dedicated single-column mobile layout", () => {
  const account = read("apps/web/account.html");
  assert.ok(account.includes('id="onedock-account-mobile-layout"'));
  assert.match(account, /@media screen and \(max-width:760px\)/);
  assert.match(account, /body\.account-settings #content\{[\s\S]*?grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(account, /body\.account-settings #content :is\(\.membership-experience,#subscription-groups\)\{[\s\S]*?grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(account, /body\.storage-settings \.compare-table[\s\S]*?overflow-x:auto!important/);
  assert.ok(account.includes("account.js?v=account-mobile-layout2"));
});


test("Help Center FAQ answers use a CSP-compatible external script", () => {
  const help = read("apps/web/help.html");
  const script = read("apps/web/help.js");
  const server = read("apps/api/server.ts");
  assert.ok(help.includes('<script src="/help.js?v=answers-csp1" defer></script>'));
  assert.ok(!help.includes("<script>"));
  assert.ok(server.includes('["/help.js", "text/javascript; charset=utf-8"]'));
  assert.ok(script.includes('button.setAttribute("aria-expanded", String(open))'));
  assert.ok(script.includes("answer.hidden = !open"));
  assert.ok(script.includes('content.addEventListener("click"'));
  assert.ok(script.includes('search.addEventListener("input", filterFaqs)'));
});


test("Features page keeps Chase's face visible in the mobile hero", () => {
  const features = read("apps/web/features.html");
  assert.match(features, /@media\(max-width:560px\)\{[\s\S]*?object-position:19% 30%/);
  assert.match(features, /@media\(max-width:560px\)\{[\s\S]*?align-items:flex-end/);
  assert.match(features, /features-hero-caption\{width:calc\(100% - 36px\)/);
  assert.ok(features.includes("Chase, the OneDock companion"));
});


test("all media app mobile submenus share one delegated disclosure controller",()=>{
 const nav=read("apps/web/site-nav.js");
 const drive=read("apps/web/drive.js");
 const photos=read("apps/web/photos.js");
 const css=read("apps/web/onedock-page-framework.css");
 const radio=read("apps/web/radio.html");
 assert.match(nav,/document\.addEventListener\("click",[\s\S]*?\.workspace-mobile-menu-toggle/);
 assert.match(drive,/className="workspace-mobile-menu-toggle"[\s\S]*?music-mobile-menu-options/);
 assert.match(drive,/drive-videos-menu-options/);
 assert.match(photos,/photoMenuToggle\.dataset\.menuLabel="Photos"/);
 assert.match(radio,/radio-mobile-menu-toggle[\s\S]*?aria-controls="radio-mobile-menu-options"/);
 assert.match(css,/\.workspace-mobile-menu-options\.is-open\{display:grid!important/);
 assert.doesNotMatch(drive,/music-mobile-menu-toggle/);
});


test("workspace navbar removes notifications and uses a one-click system/light/dark theme control", () => {
  const nav = read("apps/web/site-nav.js");
  const ui = read("apps/web/zunko-ui.js");
  const theme = read("apps/web/theme.js");
  assert.doesNotMatch(nav, /onedock-notification-trigger|bell\.onclick/);
  assert.match(nav, /announcement-promo/);
  assert.doesNotMatch(ui, /zunko-appearance-panel|Appearance settings|<select/);
  assert.match(nav, /class="zunko-theme-toggle" data-theme-toggle="true"/);
  assert.match(theme, /modes=\["light","dark","system"\]/);
  assert.match(theme, /selection==="system"\?"light":selection==="light"\?"dark":"light"/);
});


test("theme toggle is server-rendered, starts in system mode, then cycles light and dark", () => {
  const server = read("apps/api/server.ts");
  const theme = read("apps/web/theme.js");
  const css = read("apps/web/onedock-shell.css");
  assert.match(server, /class="zunko-theme-toggle" data-theme-toggle="true"/);
  assert.match(theme, /const defaultMode="system"/);
  assert.match(theme, /selection==="system"\?"light":selection==="light"\?"dark":"light"/);
  assert.match(theme, /zunko-theme-v2/);
  assert.match(css, /\.zunko-site-header-inner>\.zunko-theme-toggle/);
});

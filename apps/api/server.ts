import {recordOpen,recordFailure} from "./admin-reports.ts";
import {present,readPresentation,type Presentation} from "./presentation.ts";
import {sessionPolicy} from "./account-controls.ts";
import {oneDockSender,unsubscribePage} from "./email.ts";
import {processCentralWebhook} from "./central-billing.ts";
import {readFileSync,createReadStream,statSync} from "node:fs";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {brand} from "../../packages/shared/brand.ts";
import {windowsDownload} from "./windows-download.ts";
import {processDriveWebhook} from "./drive-billing-webhook.ts";
import {processPhotosWebhook} from "./photos-billing.ts";
import {processOfficeWebhook} from "./office-billing.ts";
import {defaultNavigation,visibleNavigation,menuGroups} from "./navigation.ts";
import {pageServices,serviceBlock,serviceFlags} from "./admin.ts";
import {createAccounts,requestSessionHash} from "./accounts.ts";
import {handleChaseRequest} from "./chase.ts";
import {handleSignRequest} from "./sign.ts";
import {handleBookingRequest} from "./booking.ts";
import {handleSupportRequest} from "./support.ts";
import {handleLifeRequest} from "./life.ts";
import {handleSecureConnect} from "./secure-communications.ts";
import {handleMeetingRequest} from "./meeting-rooms.ts";
import {publicNews} from "./news.ts";
import type {AccountOptions} from "./accounts.ts";
import {renderDrawer, renderToggle} from "./site-drawer.ts";
import {adRailImage,emptyAdRail,readAdRail,type AdRail} from "./ad-rail.ts";

function officeDownloadLink() {
  const base = process.env.OFFICE_DOWNLOAD_BASE_URL;
  if (!base || !URL.canParse(base)) return "<p>A signed Office installer is not available yet.</p>";
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    return "<p>A signed Office installer is not available yet.</p>";
  }
  url.pathname = url.pathname.replace(/\/?$/, "/") + "OneDock-Office-Windows-x64-Setup.exe";
  const href = url.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return '<a class="download" href="' + href + '">Download signed Office installer</a>';
}

function webFile(name: string) {
  return readFileSync(new URL(`../web/${name}`, import.meta.url), "utf8");
}

function escapeMarkup(value:string) {
  return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
}

function siteNavigation(pathname: string, search: string, accounts: boolean, storage: boolean, menu=defaultNavigation) {
  const view = new URLSearchParams(search).get("view");
  const current = pathname === "/home" ? "/home" :
    pathname === "/drive" && view === "music" ? "/music" :
    pathname === "/drive" && view === "videos" ? "/videos" :
    pathname.startsWith("/office/") ? "/office" : pathname;
  const appRoute = (href:string) => href === "/drive?view=music" ? "/music" :
    href === "/drive?view=videos" ? "/videos" : href;
  const link = (href: string, label: string, className = "") =>
    `<a class="zunko-nav-link${className ? " " + className : ""}" href="${href}" target="_self"${href === current ? ' aria-current="page"' : ""}>${href === "/sync" ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;vertical-align:middle;margin-right:6px"><path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/></svg>' : href === "/radio" ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" style="flex:none;margin-right:6px"><path d="' + (href === "/radio" ? "M3 10h18v10H3z M3 10l15-7 M7 15h2m5 0h4m-4 3h4" : "M9 18l1 4h4l1-4-1-6h-4z M8 15a6 6 0 1 1 8 0 M5 18a10 10 0 1 1 14 0") + '"/></svg>' : ""}${label}</a>`;
  const publicPage = ["/","/roadmap","/terms","/privacy","/help","/contact","/about","/student"].includes(pathname) || (!accounts && ["/convert","/tools"].includes(pathname));
  const homeHref = accounts && !publicPage ? "/home" : "/";
  const homeLink = `<a class="zunko-nav-link zunko-home-link" data-nav-icon="Home" href="${homeHref}" target="_self"${homeHref === current ? ' aria-current="page"' : ""}>Home</a>`;
  const items=menu.filter(item=>{
    if(item.href==="/roadmap")return false;
    if(["/tools","/convert"].includes(item.href))return true;
    if(!accounts)return false;
    return storage||!["/photos","/music","/videos","/drive?view=music","/drive?view=videos","/sync","/transfer","/radio","/dj"].includes(item.href);
  });
  items.splice(0,items.length,...items.filter(item=>item.href!=="/addons"));
  if(accounts&&!items.some(item=>item.href==="/store"))items.push({href:"/store",label:"OneDock Store",group:"More",desktop:true,mobile:true,icon:"Store",badge:"",tier:"all"});
  if(accounts&&!items.some(item=>item.href==="/status"))items.push({href:"/status",label:"System Status",group:"More",desktop:true,mobile:true,icon:"System Status",badge:"",tier:"all"});
  function menuLink(item:typeof items[number]) {
    const visibility=(item.desktop?"":" hide-desktop")+(item.mobile?"":" hide-mobile");
    const destination=item.href==="/addons"?"/addons":appRoute(item.href);
    return `<a class="zunko-nav-link${visibility}" data-nav-icon="${escapeMarkup(item.icon)}" href="${escapeMarkup(destination)}" target="_self"${destination===current?' aria-current="page"':''}>${escapeMarkup(item.label)}${item.badge?" · "+item.badge:""}</a>`;
  }
  const accountLinks = accounts ? `<a class="zunko-nav-link" data-nav-icon="Account" href="/account" target="_self">Account settings</a><div class="zunko-rail-account-links" data-zunko-account-links></div>` : "";
  function sections(surface:"rail"|"mobile"|"desktop") {
    return menuGroups(items).map(group=>{
      const entries=items.filter(i=>i.group===group&&(surface==="rail"?i.desktop||i.mobile:i[surface]));
      if(!entries.length)return "";
      const links=entries.map(menuLink).join("");
      if(surface==="mobile")return `<div class="zunko-mobile-nav-group" data-nav-group="${escapeMarkup(group)}"><span class="zunko-menu-section-title">${escapeMarkup(group)}</span>${links}</div>`;
      if(surface==="desktop")return `<details class="zunko-app-switcher" data-nav-group="${escapeMarkup(group)}"><summary>${escapeMarkup(group)}</summary><div class="zunko-app-panel">${links}</div></details>`;
      return `<div class="zunko-rail-section" data-nav-group="${escapeMarkup(group)}"><div class="zunko-rail-section-title">${escapeMarkup(group)}</div>${links}</div>`;
    }).join("");
  }
  const publicLinks=(surface:"desktop"|"mobile")=>homeLink+link("/features","Features")+link("/#ecosystem","Applications")+link("/#pricing","Pricing")+
    (accounts?link("/account","Sign In")+link("/account?mode=register","Register"):"");
  const landingPage = pathname === "/";
  const officePage = pathname === "/office" || pathname.startsWith("/office/");
  const musicPage = pathname === "/music" || pathname.startsWith("/music/") || (pathname === "/drive" && view === "music");
  const photosPage = pathname === "/photos" || pathname.startsWith("/photos/") || (pathname === "/drive" && view === "photos");
  const radioPage = pathname === "/radio" || pathname.startsWith("/radio/");
  const transferPage = pathname === "/transfer" || pathname.startsWith("/transfer/");
  const videosPage = pathname === "/videos" || pathname.startsWith("/videos/") || (pathname === "/drive" && view === "videos");
  const djPage = pathname === "/dj" || pathname.startsWith("/dj/");
  const headerLogo = landingPage
    ? `<img class="onedock-header-logo onedock-logo-light" src="/onedock-logo-clean.svg?v=logo-no-tagline-20261224" width="150" height="57" alt="OneDock"><img class="onedock-header-logo onedock-logo-dark" src="/onedock-logo-dark.svg?v=logo-no-tagline-20261224" width="150" height="57" alt="" aria-hidden="true">`
    : photosPage
      ? `<img class="onedock-header-logo onedock-logo-photos" src="/images/Onedock_Logo_photos.png" width="1672" height="941" alt="OneDock Photos">`
      : radioPage
      ? `<img class="onedock-header-logo onedock-logo-radio" src="/images/Onedock_Logo_radio.png" width="1672" height="941" alt="OneDock Radio">`
      : transferPage
      ? `<img class="onedock-header-logo onedock-logo-transfer" src="/images/Onedock_Logo_transfer.png" width="1672" height="941" alt="OneDock Transfer">`
      : djPage
      ? `<img class="onedock-header-logo onedock-logo-dj" src="/dj-logo.webp?v=dj-icon-20261224" width="768" height="768" alt="OneDock DJ">`
      : videosPage
      ? `<img class="onedock-header-logo onedock-logo-videos" src="/images/Onedock_Logo_videos.png" width="1672" height="941" alt="OneDock Videos">`
      : musicPage
      ? `<img class="onedock-header-logo onedock-logo-music" src="/images/Onedock_Logo_music.png" width="1672" height="941" alt="OneDock Music">`
      : officePage
      ? `<img class="onedock-header-logo onedock-logo-office" src="/images/Onedock_Logo_office.png" width="1672" height="941" alt="OneDock Office">`
      : `<img class="onedock-header-logo onedock-logo-main" src="/images/Onedock_Logo_Main.png" width="1672" height="941" alt="OneDock">`;
  // Public landing visitors are signed out; keep this header deliberately minimal.
  // Authenticated visitors are redirected to /home by the session guard below.
  // Navigation is now owned exclusively by the slide-in dock; keep the header logo only.
  const desktop = "";
  const mobile = "";
  const workspace = accounts && !publicPage;
  const rail = renderDrawer({current, workspace, homeHref, items, groups: menuGroups(items), accounts, appRoute});
  const appWorkspace = accounts && (pathname === "/drive" || pathname === "/music" || pathname === "/dj" || pathname === "/videos" || pathname === "/photos" || pathname === "/radio" || pathname === "/office" || pathname.startsWith("/office/") || pathname === "/life" || pathname.startsWith("/life/"));
  const appDockItems = [
    {href:"/drive",label:"Drive",icon:"Drive",path:"M3 5h7l2 3h9v12H3z",active:current==="/drive"},
    {href:"/music",label:"Music",icon:"Music",path:"M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",active:current==="/music"||pathname==="/radio"},
    {href:"/photos",label:"Photos",icon:"Photos",path:"M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M16 7h.01",active:current==="/photos"},
    {href:"/videos",label:"Videos",icon:"Videos",path:"M3 5h18v14H3z M10 9l5 3-5 3z",active:current==="/videos"},
    {href:"/office",label:"Office",icon:"Office Suite",path:"M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h8",active:current==="/office"},
    {href:"/life",label:"Life",icon:"Life",path:"M12 3 14.8 9.2 21 12l-6.2 2.8L12 21l-2.8-6.2L3 12l6.2-2.8L12 3Z",active:pathname==="/life"||pathname.startsWith("/life/")}
  ].filter(app=>items.some(item=>appRoute(item.href)===app.href));
  const appDock = "";
  const officeSidebar = "";
  const bottom = "";
  return `<div class="zunko-site-header${landingPage ? " is-public-landing" : ""}" role="banner"><div class="zunko-site-header-inner">
    <a href="/" target="_self" class="zunko-brand" aria-label="OneDock home" data-onedock-default-brand>${headerLogo}</a>
    <nav class="zunko-primary-navigation" aria-label="Primary navigation">${renderToggle()}</nav>
    <button type="button" class="zunko-theme-toggle" data-theme-toggle="true" aria-label="Switch to light mode" title="Switch to light mode"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m12 12 2 2M5 19l2-2m12-12 2-2"/></svg></button>
    ${desktop}${mobile}
  </div></div>${appDock}${officeSidebar}${rail}${appWorkspace?"":bottom}<script src="/shared-access.js?v=batchE222" defer></script><script src="/zunko-icons.js?v=nav4" defer></script><script src="/site-nav.js?v=navbar-clean-20261224-1" defer></script><script src="/menu-controller.js?v=music-click-close-20261221" defer></script><script src="/zunko-ui.js?v=theme-toggle-20261224-1" defer></script><script src="/currency.js?v=currency-same-origin1" defer></script>`;

}

function renderSitePage(html: string, pathname: string, search: string, accounts: boolean, storage: boolean, menu=defaultNavigation, authenticated=false, adRail:AdRail=emptyAdRail) {
  const publicBooking = pathname === "/book" || pathname.startsWith("/book/");
  const isMediaPage = ["/drive","/music","/photos","/videos","/radio"].includes(pathname);
  const pageHtml = isMediaPage ? html.replace(/<body\b([^>]*)>/, (_match, attrs) => { const existing = attrs.match(/\sclass=(["'])(.*?)\1/); if (existing) { const classes = existing[2].split(/\s+/); if (!classes.includes("onedock-media-page")) classes.push("onedock-media-page"); return '<body' + attrs.replace(existing[0], ' class="' + classes.join(" ") + '"') + '>'; } return '<body' + attrs + ' class="onedock-media-page">'; }) : html;
  const drawerShown = pathname !== "/" && !publicBooking && !(pathname === "/account" && !authenticated);
  const publicRoute = publicBooking || ["/","/roadmap","/terms","/privacy","/help","/contact","/about","/student"].includes(pathname) || (!accounts && ["/convert","/tools"].includes(pathname));
  // Set the layout classes on first paint so legacy menus never render before the drawer takes over.
  const bodyClasses = drawerShown ? "od-has-drawer" + (accounts && !publicRoute ? " zunko-workspace" : "") : "";
  const withClasses = bodyClasses ? pageHtml.replace(/<body\b([^>]*)>/, (_m, attrs: string) => {
    const existing = attrs.match(/\sclass=(["'])(.*?)\1/);
    return existing ? "<body" + attrs.replace(existing[0], ' class="' + existing[2] + " " + bodyClasses + '"') + ">" : "<body" + attrs + ' class="' + bodyClasses + '">';
  }) : pageHtml;
  // One compact player on every signed-in page. Drive/Music and the dashboard load it themselves.
  const sitePlayer = accounts && storage && pathname !== "/" && pathname !== "/dj" && pathname !== "/sign/recipient" && !publicBooking && !/drive-module-bootstrap|\/dashboard\.js/.test(html);
  const playerPage = sitePlayer ? withClasses.replace("</body>", '<script type="module" src="/music-global.js?v=music-rebuild-20261225-1"></script></body>') : withClasses;
  return playerPage.replace(/<link rel="stylesheet" href="\/brand\.css(?:\?[^"]*)?">/g, "").replace("</head>", '<link rel="stylesheet" href="/brand.css?v=dj-icon-20261224"><link rel="stylesheet" href="/zunko-master.css?v=dock-width-20261220-2"><script src="/theme.js?v=system-light-dark-cycle2"></script><link rel="stylesheet" href="/zunko-mobile.css?v=media-nav-fix1"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#125bc2"><link rel="stylesheet" href="/chase.css?v=player-lane-20261220"><link rel="stylesheet" href="/zunko-theme-overrides.css?v=logo-bg-20261224"><link rel="stylesheet" href="/top-nav.css?v=6"><script src="/zunko-mobile.js?v=media-nav-fix1" defer></script><link rel="stylesheet" href="/onedock-design-system.css?v=logo-bg-20261224"><link rel="stylesheet" href="/onedock-page-framework.css?v=dock-width-20261220-3"><link rel="stylesheet" href="/onedock-drawer.css?v=drawer-20261223-1"><link rel="stylesheet" href="/onedock-shell.css?v=shell-no-ad-20261224"><link rel="stylesheet" href="/onedock-dashboard-parity.css?v=photos-pro-20261224"><script src="/onedock-ui.js?v=1" defer></script></head>')
    .replace(/<button\b(?=[^>]*(?:id=["\']onedock-chase-launcher["\']|class=["\'][^"\']*\bchase-launcher\b[^"\']*["\']))[^>]*>[\s\S]*?<\/button>/gi, "")
    .replace("<!-- zunko-navigation -->", ()=>pathname === "/" || publicBooking || (pathname === "/account" && !authenticated) ? "" : siteNavigation(pathname, search, accounts, storage,menu))
    .replace("</body>", '<button type="button" id="onedock-chase-launcher" class="chase-launcher" aria-label="Chat with Chase AI"><span class="chase-orb" aria-hidden="true">C</span><span>Ask Chase</span></button><button type="button" id="onedock-back-to-top" class="onedock-back-to-top" aria-label="Back to top" title="Back to top"><span aria-hidden="true">↑</span><span>Top</span></button><footer class="landing-footer" aria-label="OneDock site footer"><div class="landing-footer-brand"><a href="/" class="wordmark"><span class="mark" aria-hidden="true">☁</span>OneDock</a><small>Digital Origin Studios · OneDock</small><small>© 2026 Digital Origin Studios. All rights reserved.</small></div><nav class="landing-footer-nav" aria-label="Footer navigation"><div class="landing-footer-group"><strong>Product</strong><a class="landing-footer-btn" href="/features">Features</a><a class="landing-footer-btn" href="/#ecosystem">Apps</a><a class="landing-footer-btn" href="/storage">Pricing</a><a class="landing-footer-btn" href="/roadmap">Roadmap</a></div><div class="landing-footer-group"><strong>Support</strong><a class="landing-footer-btn" href="/help">Help Center</a><a class="landing-footer-btn" href="/contact">Contact & Support</a></div><div class="landing-footer-group"><strong>Company</strong><a class="landing-footer-btn" href="/about">About OneDock</a><a class="landing-footer-btn" href="/terms">Terms of Service</a><a class="landing-footer-btn" href="/privacy">Privacy & Cookie Notice</a><a class="landing-footer-btn" href="/refunds">Refunds</a></div></nav><div class="landing-footer-note"><strong>Stay Updated</strong><a class="landing-footer-btn" href="/news">Latest news</a><a class="landing-footer-btn landing-footer-btn-accent" href="/account?mode=register">Create your free account</a></div></footer><script src="/chase.js?v=server-rendered-3" defer></script><script src="/cookie-consent.js?v=1" defer></script></body>');
}

export function createOneDockServer(options?: AccountOptions) {
  const accounts = options && createAccounts(options);
  let home = webFile("index.html")
    .replace("<!-- account-hero -->", accounts ? '<a class="primary-link" href="/account?mode=register">Start for Free</a>' : "");



  const ecosystemLinks = [
    ["drive", "/drive", "Open Drive", Boolean(accounts)],
    ["docs", "/office", "Open Office", Boolean(accounts)],
    ["photos", "/photos", "Open Photos", Boolean(options?.storage)],
    ["music", "/music", "Open Music", Boolean(options?.storage)],
    ["videos", "/videos", "Open Videos", Boolean(options?.storage)],
    ["sync", "/sync", "Open Backup & Sync", Boolean(options?.storage)],
    ["booking", "/booking", "Open Booking", Boolean(accounts)],
    ["transfer", "/transfer", "Open Transfer", Boolean(options?.storage)],
  ] as const;
  for (const [id, route, action, available] of ecosystemLinks) {
    home = home.replace(`{{${id}-url}}`, available ? route : "/roadmap")
      .replace(`{{${id}-action}}`, available ? action : "Coming soon");
  }
  const roadmap = webFile("roadmap.html").replace("<!-- backup-roadmap -->", options?.storage ? '<a class="text-link" href="/sync">Open Backup &amp; Sync</a>' : "Coming soon");
  const features = webFile("features.html");
  const vault = webFile("vault.html");
  const themeScript = webFile("theme.js");
  const homeStyle = webFile("home.css");
  const pages = accounts && new Map([["/offers", webFile("offers.html")], ["/memberships", webFile("memberships.html")], ["/premium", webFile("premium.html")], ["/business", webFile("business.html")], ["/booking", webFile("booking.html")], ["/client-portal",webFile("client-portal.html")], ["/sync", webFile("account.html")], ["/account", webFile("account.html")], ["/storage", webFile("account.html")], ["/addons", webFile("store-addons.html")], ["/store", webFile("store.html")], ["/store/addons", webFile("store-addons.html")], ["/store/scripts", webFile("store-scripts.html")], ["/scripts/bazunk", webFile("product-bazunk.html")], ["/scripts/nexvenue", webFile("product-nexvenue.html")], ["/scripts/marketnexa", webFile("product-marketnexa.html")], ...["home","pets","estate","motor","finance","travel","heritage","kitchen","sign","vault-shield","pos-plus"].map(slug=>["/addons/"+slug,webFile("addons.html")] as [string,string]), ["/storage/checkout", webFile("account.html")], ["/admin", webFile("admin.html")], ["/drive", webFile("drive.html")], ["/install", webFile("download.html").replace("<!-- signed-office-download -->", officeDownloadLink())]]);
  const driveStyle = accounts && webFile("drive.css");
  const themeOverrideStyle = webFile("zunko-theme-overrides.css");
  const scripts = accounts && new Map([["/business.js", webFile("business.js")], ["/booking.js", webFile("booking.js")], ["/book.js", webFile("book.js")], ["/client-portal.js",webFile("client-portal.js")], ["/account.js", webFile("account.js")], ["/admin.js", webFile("admin.js")], ["/admin-operations.js",webFile("admin-operations.js")], ["/presentation-editor.js",webFile("presentation-editor.js")], ["/drive.js", webFile("drive.js")], ["/drive-module-bootstrap.js", webFile("drive-module-bootstrap.js")], ["/drive-route-init.js", webFile("drive-route-init.js")], ["/download.js", webFile("download.js")], ["/contact.js", webFile("contact.js")]]);

if (pages && scripts) {
  pages.set("/home",webFile("dashboard.html"));
  pages.set("/status",webFile("status.html"));
  pages.set("/student",webFile("student.html"));
  pages.set("/student/portal",webFile("student-portal.html"));
  pages.set("/student/offers",webFile("student-offers.html"));
  pages.set("/student/deals",webFile("student-deals.html"));
  pages.set("/student/study",webFile("student-study.html"));
  pages.set("/student/career",webFile("student-career.html"));
  pages.set("/student/money",webFile("student-money.html"));
  scripts.set("/student-deals.js",webFile("student-deals.js"));
  scripts.set("/student-study.js",webFile("student-study.js"));
  scripts.set("/student-career.js",webFile("student-career.js"));
  scripts.set("/student-money.js",webFile("student-money.js"));
  scripts.set("/student-offers.js",webFile("student-offers.js"));
  scripts.set("/student-portal.js",webFile("student-portal.js"));
  scripts.set("/student-planner.js",webFile("student-planner.js"));
  scripts.set("/student.js",webFile("student.js"));
  scripts.set("/status.js",webFile("status.js"));
  pages.set("/sign",webFile("sign.html"));
  pages.set("/sign/recipient",webFile("sign-recipient.html"));
  scripts.set("/sign-recipient.js",webFile("sign-recipient.js"));
  pages.set("/life",webFile("life.html"));
  pages.set("/life/motor",webFile("life-motor.html"));
  pages.set("/life/finance",webFile("life-finance.html"));
  pages.set("/life/travel",webFile("life-travel.html"));
  pages.set("/life/connect",webFile("life-connect.html"));
  pages.set("/connect",webFile("connect.html"));
  pages.set("/connect/meetings",webFile("meetings.html"));
  pages.set("/life/heritage",webFile("life-heritage.html"));
  pages.set("/life/kitchen",webFile("life-kitchen.html"));
  scripts.set("/life-motor.js",webFile("life-motor.js"));
  scripts.set("/life-finance.js",webFile("life-finance.js"));
  scripts.set("/life-travel.js",webFile("life-travel.js"));
  scripts.set("/life-connect.js",webFile("life-connect.js"));
  scripts.set("/connect.js",webFile("connect.js"));
  scripts.set("/meetings.js",webFile("meetings.js"));
  scripts.set("/life-heritage.js",webFile("life-heritage.js"));
  scripts.set("/life-kitchen.js",webFile("life-kitchen.js"));
  pages.set("/life/calendar",webFile("life.html"));
  pages.set("/life/information",webFile("life.html"));
  pages.set("/life/documents",webFile("life.html"));
  pages.set("/life/household",webFile("life.html"));
  pages.set("/life/contacts",webFile("life.html"));
  pages.set("/life/emergency",webFile("life.html"));
  pages.set("/life/bills",webFile("life.html"));
  pages.set("/life/renewals",webFile("life.html"));
  pages.set("/life/dates",webFile("life.html"));
  pages.set("/life/reminders",webFile("life.html"));
  pages.set("/life/tasks",webFile("life.html"));
  pages.set("/life/estate",webFile("life.html"));
  pages.set("/life/products",webFile("life-products.html"));
  pages.set("/life/pets",webFile("life-pets.html"));
  pages.set("/life/home",webFile("life-home.html"));
  for(const product of ["home","estate","motor","pets","finance","travel","heritage","kitchen","connect"])pages.set("/life/products/"+product,webFile("life-products.html"));
  scripts.set("/life-route.js",webFile("life-route.js"));
  scripts.set("/life-colour-icons.js",webFile("life-colour-icons.js"));
  scripts.set("/life.js",webFile("life.js"));
  scripts.set("/life-estate.js",webFile("life-estate.js"));
  scripts.set("/life-home.js",webFile("life-home.js"));
  scripts.set("/life-household.js",webFile("life-household.js"));
  scripts.set("/life-emergency-bills.js",webFile("life-emergency-bills.js"));
  scripts.set("/life-renewals-dates.js",webFile("life-renewals-dates.js"));
  scripts.set("/life-reminders-tasks.js",webFile("life-reminders-tasks.js"));
  scripts.set("/life-calendar.js",webFile("life-calendar.js"));
scripts.set("/sign.js",webFile("sign.js"));
  pages.set("/my-addons",webFile("my-addons.html"));
  pages.set("/family",webFile("account.html"));
  scripts.set("/shared-access.js",webFile("shared-access.js"));
  scripts.set("/premium-membership.js",webFile("premium-membership.js"));
  scripts.set("/my-addons.js",webFile("my-addons.js"));
  scripts.set("/dashboard.js",webFile("dashboard.js"));
  scripts.set("/dashboard-entry.js",webFile("dashboard-entry.js"));
  scripts.set("/addons.js",webFile("addons.js"));
  scripts.set("/addons-sign.js",webFile("addons-sign.js"));
  for (const route of ["/office", "/office/writer", "/office/sheets", "/office/slides"]) {
    pages.set(route, webFile("docs.html"));
  }

  pages.set("/office/accept", webFile("office-accept.html"));
  pages.set("/office/pdf", webFile("pdf-editor.html"));
  pages.set("/office/forms", webFile("office-forms.html"));
  pages.set("/office/notes", webFile("office-notes.html"));
  pages.set("/forms/respond", webFile("office-form-response.html"));

  for (const name of [
    "pdf-editor",
    "office-forms",
    "office-notes",
    "office-form-response",
    "office-accept",
    "docs",
    "office-ui",
    "office-recovery",
    "office-offline",
    "office-sw",
    "office-csv",
    "office-merge",
    "office-pdf",
    "writer",
    "writer-editor",
    "writer-pages",
    "sheets",
    "sheet-csv",
    "sheet-formulas",
    "sheet-data",
    "slides",
    "slides-model",
  ]) {
    scripts.set(`/${name}.js`, webFile(`${name}.js`));
  }
}
  if (scripts) {
    for (const name of ["office-files", "office-zip", "office-media", "office-word", "office-excel", "office-powerpoint"]) {
      scripts.set(`/${name}.js`, webFile(`${name}.js`));
    }
    scripts.set("/drive-folder-tree.js", webFile("drive-folder-tree.js"));
    scripts.set("/drive-versions.js", webFile("drive-versions.js"));
    scripts.set("/drive-uploads.js", webFile("drive-uploads.js"));
    scripts.set("/drive-audio.js", webFile("drive-audio.js"));
    scripts.set("/music-global.js", webFile("music-global.js"));
    scripts.set("/dj.js", webFile("dj.js"));
    scripts.set("/audius.js", webFile("audius.js"));
    scripts.set("/flow-upload.js", webFile("flow-upload.js"));
    scripts.set("/music-metadata.js", webFile("music-metadata.js"));
    scripts.set("/music-id3.js", webFile("music-id3.js"));
    scripts.set("/drive-preview.js", webFile("drive-preview.js"));
    scripts.set("/drive-video.js", webFile("drive-video.js"));
    scripts.set("/drive-playlists.js", webFile("drive-playlists.js"));
  }
  if (options?.storage && pages && scripts) {
    pages.set("/photos", webFile("photos.html"));
    pages.set("/music", webFile("drive.html"));
    pages.set("/dj", webFile("dj.html"));
    pages.set("/videos", webFile("drive.html"));
    pages.set("/radio", webFile("radio.html"));
    scripts.set("/broadcast.js", webFile("broadcast.js"));
    pages.set("/transfer", webFile("transfer.html"));
    pages.set("/sync", webFile("backup.html"));
    scripts.set("/photos.js", webFile("photos.js"));
    scripts.set("/transfer.js", webFile("transfer.js"));
    scripts.set("/backup.js", webFile("backup.js"));
    scripts.set("/photo-exif.js", webFile("photo-exif.js"));
    pages.set("/share", webFile("share.html"));
    scripts.set("/share.js", webFile("share.js"));
  }

  const pdfLibraries = new Map([
    ["/pdf-lib.mjs", "pdf-lib/dist/pdf-lib.esm.min.js"],
    ["/pdf-renderer.mjs", "pdfjs-dist/build/pdf.mjs"],
    ["/pdf-worker.mjs", "pdfjs-dist/build/pdf.worker.mjs"],
  ]);

  // Public image assets are served from the repository-level /images directory.
  // Exact filenames are allowlisted so this route cannot read arbitrary filesystem paths.
  const imageAssets = new Map<string, string>([
    ["/images/Onedock_Logo_1D.jpeg", "image/jpeg"],
    ["/images/Onedock_Logo_Main.png", "image/png"],
    ["/images/Onedock_Logo_Main_tag.jpeg", "image/jpeg"],
    ["/images/Onedock_Logo_companion.png", "image/png"],
    ["/images/Onedock_Logo_convert.png", "image/png"],
    ["/images/Onedock_Logo_convertv2.png", "image/png"],
    ["/images/Onedock_Logo_music.png", "image/png"],
    ["/images/Onedock_Logo_office.png", "image/png"],
    ["/images/Onedock_Logo_photos.png", "image/png"],
    ["/images/Onedock_Logo_radio.png", "image/png"],
    ["/images/Onedock_Logo_transfer.png", "image/png"],
    ["/images/Onedock_Logo_videos.png", "image/png"],
    ["/images/1dsrudent-mascot01sl.jpeg", "image/jpeg"],
  ]);

  const brandAssets = new Map([
    ["/convert.css", "text/css; charset=utf-8"],
    ["/dj.css", "text/css; charset=utf-8"],
    ...["convert","convert-core","convert-worker","convert-codecs","convert-documents","convert-audio","convert-video","convert-archive","convert-plans","office-zip"].map(name=>[`/${name}.js`,"text/javascript; charset=utf-8"] as [string,string]),
    ["/brand.css", "text/css; charset=utf-8"],
    ["/drive-life-layout.css","text/css; charset=utf-8"],
    ["/onedock-app-brand.css","text/css; charset=utf-8"],
    ["/slide-in-dock.css","text/css; charset=utf-8"],
    ["/workspace-mobile-nav.js","text/javascript; charset=utf-8"],
    ["/currency.js","text/javascript; charset=utf-8"],
    ["/sign.css", "text/css; charset=utf-8"],
    ["/life.css","text/css; charset=utf-8"],
    ["/connect.css","text/css; charset=utf-8"],
    ["/meetings.css","text/css; charset=utf-8"],
    ["/connect.js","text/javascript; charset=utf-8"],
    ["/meetings.js","text/javascript; charset=utf-8"],
    ["/life.js","text/javascript; charset=utf-8"],
    ["/life-household.js","text/javascript; charset=utf-8"],
    ["/life-emergency-bills.js","text/javascript; charset=utf-8"],
    ["/life-renewals-dates.js","text/javascript; charset=utf-8"],
    ["/life-reminders-tasks.js","text/javascript; charset=utf-8"],
    ["/life-products.css","text/css; charset=utf-8"],
    ["/life-products.js","text/javascript; charset=utf-8"],
    ["/top-nav.css", "text/css; charset=utf-8"],
    ["/onedock-drawer.css", "text/css; charset=utf-8"],
    ["/onedock-shell.css", "text/css; charset=utf-8"],
    ["/onedock-dashboard-parity.css", "text/css; charset=utf-8"],
    ["/menu-controller.js", "text/javascript; charset=utf-8"],
    ["/onedock-why.css", "text/css; charset=utf-8"],
    ["/workspace-unified.css", "text/css; charset=utf-8"],
    ["/onedock-page-framework.css", "text/css; charset=utf-8"],
    ["/zunko-mobile.css","text/css; charset=utf-8"],
    ["/zunko-mobile.js","text/javascript; charset=utf-8"],
    ["/zunko-sw.js","text/javascript; charset=utf-8"],
    ["/manifest.webmanifest","application/manifest+json; charset=utf-8"],
    ["/onedock-icon.svg","image/svg+xml"],
    ["/onedock-logo.svg","image/svg+xml"],
    ["/onedock-logo-clean.svg","image/svg+xml"],
    ["/onedock-logo-dark.svg","image/svg+xml"],
    ["/onedock-light.svg","image/svg+xml"],
    ["/onedock-hero.svg","image/svg+xml"],
    ["/onedock-premium.svg","image/svg+xml"],
    ["/onedock-family.svg","image/svg+xml"],
    ["/onedock-business.svg","image/svg+xml"],
    ["/onedock-gift.svg","image/svg+xml"],
    ...["master","tokens","themes","layout","components","readable"].map(name=>[`/zunko-${name}.css`,"text/css; charset=utf-8"] as [string,string]),
    ["/zunko-ui.js","text/javascript; charset=utf-8"],
    ["/chase.css","text/css; charset=utf-8"],
    ["/chase.js","text/javascript; charset=utf-8"],
    ["/cookie-consent.js","text/javascript; charset=utf-8"],
    ["/zunko-icons.js","text/javascript; charset=utf-8"],
    ["/office-forms.css", "text/css; charset=utf-8"],
    ["/office-notes.css", "text/css; charset=utf-8"],
    ["/site-nav.js", "text/javascript; charset=utf-8"],
    ["/admin.css", "text/css; charset=utf-8"],
    ["/news.js", "text/javascript; charset=utf-8"],
    ["/help.js", "text/javascript; charset=utf-8"],
    ["/news-admin.js", "text/javascript; charset=utf-8"],
    ["/addons.css", "text/css; charset=utf-8"],
    ["/store.css", "text/css; charset=utf-8"],
    ["/business.css", "text/css; charset=utf-8"],
    ["/booking.css", "text/css; charset=utf-8"],
    ["/backup.css", "text/css; charset=utf-8"],
    ["/transfer.css", "text/css; charset=utf-8"],
    ["/upload-modal.css", "text/css; charset=utf-8"],
    ["/upload-transfer.js", "text/javascript; charset=utf-8"],
    ["/vault.css", "text/css; charset=utf-8"],
    ["/vault.js", "text/javascript; charset=utf-8"],
    ["/vault-tools.js", "text/javascript; charset=utf-8"],
    ["/vault-ocr.js", "text/javascript; charset=utf-8"],
    ["/vault-crypto.js", "text/javascript; charset=utf-8"],
    ["/download.css", "text/css; charset=utf-8"],
    ["/status.css", "text/css; charset=utf-8"],
    ["/zunko-hero.webp", "image/webp"],
    ["/zunko-premium.webp", "image/webp"],
    ["/zunko-family.webp", "image/webp"],
    ["/zunko-business.webp", "image/webp"],
    ["/zunko-gift.webp", "image/webp"],
    ["/zunko-light.webp", "image/webp"],
    ["/zunko-dark.webp", "image/webp"],
    ["/offer-100gb-intro.webp", "image/webp"],
    ["/dj-logo.webp", "image/webp"],
    ["/digital-origin-studios.webp", "image/webp"],
    ["/Chase Welcomes You to OneDock.png", "image/png"],
  ]);

  // Exact allowlist: the converter never proxies arbitrary node_modules paths.
  const codecAssets = new Map<string, [string, string]>([
    ["/convert-archive-assets/zip.js", ["@zip.js/zip.js/index.min.js", "text/javascript; charset=utf-8"]],
    ["/convert-archive-assets/zip.wasm", ["@zip.js/zip.js/dist/zip-module.wasm", "application/wasm"]],
    ["/convert-archive-assets/libarchive.js", ["libarchive.js/dist/libarchive.js", "text/javascript; charset=utf-8"]],
    ["/convert-archive-assets/worker-bundle.js", ["libarchive.js/dist/worker-bundle.js", "text/javascript; charset=utf-8"]],
    ["/convert-archive-assets/libarchive.wasm", ["libarchive.js/dist/libarchive.wasm", "application/wasm"]],
    ["/convert-archive-assets/7zz.js", ["7z-wasm/7zz.es6.js", "text/javascript; charset=utf-8"]],
    ["/convert-archive-assets/7zz.wasm", ["7z-wasm/7zz.wasm", "application/wasm"]],
    ["/convert-archive-assets/license-zip", ["@zip.js/zip.js/LICENSE", "text/plain; charset=utf-8"]],
    ["/convert-archive-assets/license-libarchive", ["libarchive.js/LICENSE", "text/plain; charset=utf-8"]],
    ["/convert-archive-assets/license-7z", ["7z-wasm/License.txt", "text/plain; charset=utf-8"]],
    ["/convert-archive-assets/license-unrar", ["7z-wasm/unRarLicense.txt", "text/plain; charset=utf-8"]],
    ["/convert-audio-assets/0.12.10/ffmpeg-core.js", ["@ffmpeg/core/dist/esm/ffmpeg-core.js", "text/javascript; charset=utf-8"]],
    ["/convert-audio-assets/0.12.10/ffmpeg-core.wasm", ["@ffmpeg/core/dist/esm/ffmpeg-core.wasm", "application/wasm"]],
    ["/convert-docs/dom.js", ["linkedom/worker.js", "text/javascript; charset=utf-8"]],
    ["/convert-docs/tesseract.js", ["tesseract.js/dist/tesseract.esm.min.js", "text/javascript; charset=utf-8"]],
    ["/convert-docs/ocr-worker.js", ["tesseract.js/dist/worker.min.js", "text/javascript; charset=utf-8"]],
    ["/convert-docs/ocr-core.wasm.js", ["tesseract.js-core/tesseract-core-lstm.wasm.js", "text/javascript; charset=utf-8"]],
    ["/convert-docs/lang/eng.traineddata.gz", ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "application/gzip"]],
    ["/convert-codecs/libheif.mjs", ["libheif-js/libheif-wasm/libheif-bundle.mjs", "text/javascript; charset=utf-8"]],
    ["/convert-codecs/pako.js", ["pako/dist/pako.min.js", "text/javascript; charset=utf-8"]],
    ["/convert-codecs/utif.js", ["utif/UTIF.js", "text/javascript; charset=utf-8"]],
    ["/convert-codecs/avif/avif_enc.js", ["@jsquash/avif/codec/enc/avif_enc.js", "text/javascript; charset=utf-8"]],
    ["/convert-codecs/avif/avif_enc.wasm", ["@jsquash/avif/codec/enc/avif_enc.wasm", "application/wasm"]],
    ["/convert-codecs/avif/avif_dec.js", ["@jsquash/avif/codec/dec/avif_dec.js", "text/javascript; charset=utf-8"]],
    ["/convert-codecs/avif/avif_dec.wasm", ["@jsquash/avif/codec/dec/avif_dec.wasm", "application/wasm"]],
    ["/convert-codecs/licence-libheif", ["libheif-js/LICENSE", "text/plain; charset=utf-8"]],
    ["/convert-codecs/licence-avif", ["@jsquash/avif/LICENSE", "text/plain; charset=utf-8"]],
    ["/convert-codecs/licence-utif", ["utif/LICENSE", "text/plain; charset=utf-8"]],
    ["/convert-codecs/licence-pako", ["pako/LICENSE", "text/plain; charset=utf-8"]],
  ]);
  return createServer({requestTimeout: 60 * 60_000}, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    const [pathname = "", search = ""] = (req.url ?? "").split("?", 2);
    if(req.method==="GET"&&pathname==="/download"){res.writeHead(308,{Location:"/install"+(search?"?"+search:"")});res.end();return;}
    if(req.method==="GET"&&pathname==="/backup"){res.writeHead(308,{Location:"/sync"+(search?"?"+search:"")});res.end();return;}
    if(req.method==="GET"&&(pathname==="/inbox"||pathname==="/life/inbox"||pathname==="/addons/inbox"||pathname==="/life/products/inbox")){res.writeHead(308,{Location:"/life"});res.end();return;}
    if(req.method==="GET"&&pathname==="/connect/"){res.writeHead(308,{Location:"/connect"+(search?"?"+search:"")});res.end();return;}
    if(req.method==="GET"&&(pathname==="/docs"||pathname.startsWith("/docs/"))){res.writeHead(308,{Location:"/office"+pathname.slice(5)+(search?"?"+search:"")});res.end();return;}

    if (req.method === "POST" && pathname === "/api/contact") {
      void (async () => {
        try {
          if (!process.env.RESEND_API_KEY || !process.env.ACCOUNT_EMAIL_FROM) {
            res.statusCode = 503;
            res.end(JSON.stringify({error:"Support messaging is temporarily unavailable. Please email support@onedock.cloud."}));
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            const data = Buffer.from(chunk);
            size += data.length;
            if (size > 12288) {
              res.statusCode = 413;
              res.end(JSON.stringify({error:"Your message is too long. Please shorten it and try again."}));
              return;
            }
            chunks.push(data);
          }
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
          const name = typeof body.name === "string" ? body.name.trim() : "";
          const email = typeof body.email === "string" ? body.email.trim() : "";
          const topic = typeof body.topic === "string" ? body.topic.trim() : "";
          const message = typeof body.message === "string" ? body.message.trim() : "";
          const website = typeof body.website === "string" ? body.website.trim() : "";
          if (website) {
            res.end(JSON.stringify({ok:true}));
            return;
          }
          if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
              !["Account and sign-in","Drive, files and storage","Photos, Music or Videos","Billing and memberships","Security and privacy","Feedback or other"].includes(topic) ||
              !message || message.length > 5000) {
            res.statusCode = 400;
            res.end(JSON.stringify({error:"Please check your name, email address, topic and message."}));
            return;
          }
          if (!options?.pool) {
            res.statusCode = 503;
            res.end(JSON.stringify({error:"Support messaging is temporarily unavailable. Please email support@onedock.cloud."}));
            return;
          }
          const identity = createHash("sha256").update(email.toLowerCase()).digest("hex");
          const ip = req.socket.remoteAddress || "unknown";
          const ipIdentity = createHash("sha256").update(ip).digest("hex");
          const limit = async (key: string) => {
            const result = await options.pool.query<{hits:number}>(`
              INSERT INTO account_rate_limits(key,hits,expires_at)
              VALUES($1,1,now()+interval '15 minutes')
              ON CONFLICT(key) DO UPDATE SET
                hits=CASE WHEN account_rate_limits.expires_at<=now() THEN 1
                  ELSE LEAST(account_rate_limits.hits+1,6) END,
                expires_at=CASE WHEN account_rate_limits.expires_at<=now()
                  THEN EXCLUDED.expires_at ELSE account_rate_limits.expires_at END
              RETURNING hits`,[key]);
            return result.rows[0]?.hits ?? 6;
          };
          const [emailHits,ipHits] = await Promise.all([
            limit("contact:email:"+identity),limit("contact:ip:"+ipIdentity)
          ]);
          if (emailHits > 5 || ipHits > 20) {
            res.statusCode = 429;
            res.end(JSON.stringify({error:"You’ve sent several messages recently. Please wait a little before trying again."}));
            return;
          }
          const safe = (value:string) => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
          const response = await fetch("https://api.resend.com/emails", {
            method:"POST",
            headers:{"Authorization":"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},
            body:JSON.stringify({
              from:oneDockSender(process.env.ACCOUNT_EMAIL_FROM!),
              to:["support@onedock.cloud"],
              reply_to:email,
              subject:"[OneDock Support] "+topic,
              text:"New OneDock support request\n\nName: "+name+"\nEmail: "+email+"\nTopic: "+topic+"\n\n"+message,
              html:"<h2>New OneDock support request</h2><p><strong>Name:</strong> "+safe(name)+"</p><p><strong>Email:</strong> "+safe(email)+"</p><p><strong>Topic:</strong> "+safe(topic)+"</p><hr><p style=\"white-space:pre-wrap\">"+safe(message)+"</p>"
            }),
            signal:AbortSignal.timeout(10000)
          });
          const deliveryDetails = await response.text();
          if (!response.ok) {
            // Keep provider diagnostics in server logs; never expose them to the public form.
            console.error("OneDock support email delivery failed", JSON.stringify({
              status: response.status,
              details: deliveryDetails.slice(0, 1200)
            }));
            res.statusCode = 502;
            res.end(JSON.stringify({error:"We couldn’t send your message right now. Please try again or email support@onedock.cloud."}));
            return;
          }
          res.end(JSON.stringify({ok:true}));
        } catch (error) {
          console.error("OneDock contact request failed", error);
          res.statusCode = 502;
          res.end(JSON.stringify({error:"We couldn’t send your message right now. Please try again or email support@onedock.cloud."}));
        }
      })();
      return;
    }
    if (options && pathname === "/unsubscribe") {
      void unsubscribePage(req, res, search, options.pool, options.key);
      return;
    }
    if (req.method === "GET" && pathname === "/ready") {
      void (async () => {
        try {
          if (!options?.pool) throw new Error("Database unavailable");
          await options.pool.query("SELECT 1");
          res.end(JSON.stringify({service:"onedock",status:"ready"}));
        } catch {
          res.statusCode=503;
          res.end(JSON.stringify({service:"onedock",status:"unavailable"}));
        }
      })();
      return;
    }
    if (req.method === "GET" && pathname === "/api/news") {
      void (async()=>{try{if(!options?.pool)throw new Error("News database unavailable");res.end(JSON.stringify(await publicNews(options.pool)));}catch{res.statusCode=503;res.end(JSON.stringify({error:"News is temporarily unavailable."}));}})();
      return;
    }
    if (req.method === "POST" && options?.pool &&
        (pathname === "/api/subscriptions/stripe-webhook" || pathname === "/api/photos/stripe-webhook" || pathname === "/api/office/stripe-webhook" || pathname === "/api/billing/stripe-webhook")) {
      const pool = options.pool;
      const processWebhook = pathname === "/api/subscriptions/stripe-webhook" ? processCentralWebhook : pathname === "/api/photos/stripe-webhook" ? processPhotosWebhook : pathname === "/api/office/stripe-webhook" ? processOfficeWebhook : processDriveWebhook;
      void (async () => {
        try {
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            const data = Buffer.from(chunk);
            size += data.length;
            if (size > 262144) {
              res.statusCode = 413;
              res.end();
              return;
            }
            chunks.push(data);
          }
          const signature = req.headers["stripe-signature"];
          res.statusCode = await processWebhook(pool, Buffer.concat(chunks), typeof signature === "string" ? signature : "");
          res.end(JSON.stringify({received: res.statusCode === 200}));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({error: "Webhook processing failed"}));
        }
      })();
      return;
    }
    if (options?.storage && ["/api/downloads/windows-drive", "/download/windows-drive", "/api/downloads/windows-office", "/download/windows-office", "/api/downloads/windows-drive-portable", "/download/windows-drive-portable"].includes(pathname)) {
      try {
        const policy=await sessionPolicy(options.pool,requestSessionHash(req,options.origin));
        const block=policy?.admin_blocked_apps.includes("downloads")?{status:403,message:"Downloads suspended."}:serviceBlock(await serviceFlags(options.pool),["downloads"]);
        if(block){
          res.statusCode=block.status;
          res.end(JSON.stringify({error:block.message}));
          return;
        }
      } catch {
        res.statusCode=503;
        res.end(JSON.stringify({error:"Download settings unavailable."}));
        return;
      }
      void windowsDownload(options.pool, options.storage, req, res, pathname);
      return;
    }
    if (req.method==="GET"&&pathname==="/api/currency-rates") {
      try {
        const upstream=await fetch("https://api.frankfurter.app/latest?from=USD&to=GBP,EUR",{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(8000)});
        if(!upstream.ok)throw new Error("Exchange rate provider unavailable");
        const data=await upstream.json() as {rates?:{GBP?:number;EUR?:number};date?:string};
        if(!data.rates?.GBP||!data.rates?.EUR)throw new Error("Exchange rates incomplete");
        res.setHeader("Content-Type","application/json; charset=utf-8");
        res.setHeader("Cache-Control","public, max-age=1800, stale-while-revalidate=3600");
        res.end(JSON.stringify({rates:data.rates,date:data.date}));
      } catch {
        res.statusCode=503;
        res.setHeader("Content-Type","application/json; charset=utf-8");
        res.setHeader("Cache-Control","no-store");
        res.end(JSON.stringify({error:"Live exchange rates are temporarily unavailable."}));
      }
      return;
    }
    if (pathname.startsWith("/api/connect/meetings/") || pathname.startsWith("/api/connect/")) {
      if(!options?.pool){res.statusCode=503;res.end(JSON.stringify({error:"OneDock Connect is unavailable."}));return;}
      const block=serviceBlock(await serviceFlags(options.pool),["connect"]);
      if(block){res.statusCode=block.status;res.end(JSON.stringify({error:block.message}));return;}
      if(pathname.startsWith("/api/connect/meetings/")){void handleMeetingRequest(req,res,pathname,{pool:options.pool,origin:options.origin});return;}
      void handleSecureConnect(req,res,pathname,{pool:options.pool,origin:options.origin});
      return;
    }
    if (pathname.startsWith("/api/life/")) {
      if(!options?.pool){res.statusCode=503;res.end(JSON.stringify({error:"OneDock Life is unavailable."}));return;}
      void handleLifeRequest(req,res,pathname,{pool:options.pool,origin:options.origin,key:options.key});
      return;
    }
    if (pathname.startsWith("/api/support/")) {
      if(!options?.pool){res.statusCode=503;res.end(JSON.stringify({error:"Support tickets are unavailable."}));return;}
      void handleSupportRequest(req,res,pathname,{pool:options.pool,origin:options.origin});
      return;
    }
    if (pathname.startsWith("/api/booking")) {
      if(!options?.pool){res.statusCode=503;res.end(JSON.stringify({error:"OneDock Booking is unavailable."}));return;}
      const block=serviceBlock(await serviceFlags(options.pool),["booking"]);
      if(block){res.statusCode=block.status;res.end(JSON.stringify({error:block.message}));return;}
      void handleBookingRequest(req,res,pathname,{pool:options.pool,origin:options.origin});
      return;
    }
    if (pathname.startsWith("/api/sign/")) {
      if(!options?.pool){res.statusCode=503;res.end(JSON.stringify({error:"OneDock Sign is unavailable."}));return;}
      void handleSignRequest(req,res,pathname,{pool:options.pool,storage:options.storage,origin:options.origin,auditKey:options.key,sendSignInvitation:options.sendSignInvitation});
      return;
    }
    if (pathname.startsWith("/api/chase/")) {
      void handleChaseRequest(req,res,options);
      return;
    }
    if (accounts && pathname === "/api/account/student-workspace") {
      void (async () => {
        try {
          if (!options?.pool) throw new Error("Student storage is unavailable.");
          const policy = await sessionPolicy(options.pool, requestSessionHash(req, options.origin));
          if (!policy?.owner_id) { res.statusCode = 401; res.end(JSON.stringify({error:"Sign in to sync your student workspace."})); return; }
          const url = new URL(req.url ?? "/", options.origin);
          const tool = url.searchParams.get("tool") ?? "";
          if (!/^(planner|career|money|study)$/.test(tool)) { res.statusCode = 400; res.end(JSON.stringify({error:"Invalid student workspace."})); return; }
          await options.pool.query("CREATE TABLE IF NOT EXISTS student_workspace_data (owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, tool text NOT NULL, data jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id, tool))");
          res.setHeader("Content-Type","application/json; charset=utf-8");
          res.setHeader("Cache-Control","private, no-store");
          if (req.method === "GET") {
            const result = await options.pool.query("SELECT data, updated_at FROM student_workspace_data WHERE owner_id=$1 AND tool=$2",[policy.owner_id,tool]);
            res.end(JSON.stringify({data:result.rows[0]?.data ?? null,updatedAt:result.rows[0]?.updated_at ?? null})); return;
          }
          if (req.method === "PUT") {
            if (req.headers.origin !== options.origin) { res.statusCode=403; res.end(JSON.stringify({error:"Same-origin request required."})); return; }
            const chunks:Buffer[]=[]; let size=0;
            for await (const chunk of req) { const part=Buffer.from(chunk); size+=part.length; if(size>1048576){res.statusCode=413;res.end(JSON.stringify({error:"Student workspace data is too large."}));return;} chunks.push(part); }
            let body:any; try { body=JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { res.statusCode=400;res.end(JSON.stringify({error:"Invalid JSON."}));return; }
            if (!body || typeof body.data !== "object" || body.data === null || Array.isArray(body.data)) { res.statusCode=400;res.end(JSON.stringify({error:"Invalid student workspace data."}));return; }
            const result=await options.pool.query("INSERT INTO student_workspace_data(owner_id,tool,data,updated_at) VALUES($1,$2,$3::jsonb,now()) ON CONFLICT(owner_id,tool) DO UPDATE SET data=EXCLUDED.data,updated_at=now() RETURNING updated_at",[policy.owner_id,tool,JSON.stringify(body.data)]);
            res.end(JSON.stringify({ok:true,updatedAt:result.rows[0].updated_at})); return;
          }
          res.statusCode=405;res.setHeader("Allow","GET, PUT");res.end(JSON.stringify({error:"Method not allowed."}));
        } catch (error) { res.statusCode=500;res.end(JSON.stringify({error:"Student workspace sync is temporarily unavailable."})); }
      })();
      return;
    }
    if (accounts && pathname.startsWith("/api/account/")) {
      if(options)res.once("finish",()=>{
        if(res.statusCode>=400)void recordFailure(options.pool,pathname,res.statusCode).catch(()=>{});
      });
      void accounts(req, res, pathname);
      return;
    }
    const page = pathname === "/book" || pathname.startsWith("/book/") ? webFile("book.html") : pathname === "/tools" ? webFile("tools.html") : pathname === "/convert" ? webFile("convert.html") : pathname === "/terms" ? webFile("terms.html") : pathname === "/help" ? webFile("help.html") : pathname === "/contact" ? webFile("contact.html") : pathname === "/about" ? webFile("about.html") : pathname === "/news" ? webFile("news.html") : pathname === "/privacy" ? webFile("privacy.html") : pathname === "/refunds" ? webFile("refunds.html") : pathname === "/vault" ? vault : pages && pages.get(pathname);
    const imageSlot=/^\/site-image\/(logo|favicon|hero)$/.exec(pathname);
    if(req.method==="GET"&&options&&imageSlot){
      try{
        const {rows:[asset]}=await options.pool.query("SELECT image FROM site_images WHERE slot=$1",[imageSlot[1]]);
        if(!asset){res.statusCode=404;res.end();return;}
        res.setHeader("Content-Type","image/png");
        res.setHeader("Content-Security-Policy","default-src 'none'");
        res.end(asset.image);
      }catch{res.statusCode=503;res.end();}
      return;
    }
    if(options&&req.method==="GET"&&pathname==="/ad-rail-image"){
      try{
        const ad=await adRailImage(options.pool);
        if(!ad){res.statusCode=404;res.end();return;}
        res.setHeader("Content-Type",ad.type);
        res.setHeader("X-Content-Type-Options","nosniff");
        res.setHeader("Content-Security-Policy","default-src 'none'");
        res.setHeader("Cache-Control","public, max-age=3600");
        res.end(ad.bytes);
      }catch{res.statusCode=503;res.end();}
      return;
    }
    let site:Presentation={};
    let authenticated=false;
    let menu=defaultNavigation;
    let adRail:AdRail=emptyAdRail;
    if(options&&req.method==="GET"&&pathname!=="/admin"&&(page||pathname==="/"||pathname==="/roadmap"||pathname==="/features")) {
      try {
        const hash=requestSessionHash(req,options.origin);
        const [flags,items,policy,pagesConfig,adConfig]=await Promise.all([serviceFlags(options.pool),visibleNavigation(options.pool,hash),sessionPolicy(options.pool,hash),readPresentation(options.pool),readAdRail(options.pool)]);
        adRail=adConfig;
        // Route authenticated visitors directly to their workspace instead of briefly rendering the public landing page.
        if(pathname==="/"&&policy?.owner_id){
          res.writeHead(302,{Location:"/home","Cache-Control":"no-store"});
          res.end();
          return;
        }
        site=pagesConfig;
        authenticated=Boolean(policy?.owner_id);
        if(pathname==="/sign"&&policy?.owner_id){
          const {rows:[signSub]}=await options.pool.query("SELECT 1 FROM life_sign_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[policy.owner_id]);
          if(!signSub){res.writeHead(302,{Location:"/addons#onedock-sign", "Cache-Control":"no-store"});res.end();return;}
        }
        if(policy?.admin_require_totp&&!policy.enrolled&&!["/account","/privacy","/terms","/refunds"].includes(pathname)){
          res.writeHead(302,{Location:"/account"});res.end();return;
        }
        const blocked=(path:string)=>pageServices(path).some(app=>policy?.admin_blocked_apps.includes(app))?
          {status:403,message:"This application is suspended for your account."}:serviceBlock(flags,pageServices(path));
        const block=blocked(pathname+"?"+search);
        if(block){
          res.statusCode=block.status;
          res.setHeader("Content-Type","text/html; charset=utf-8");
          if(block.status===503)res.setHeader("Retry-After","300");
          res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>OneDock</title><main style="font:18px system-ui;max-width:36rem;margin:12vh auto;padding:24px"><h1>${block.status===503?"Under maintenance":"Application unavailable"}</h1><p>${escapeMarkup(block.message)}</p><a href="/home">Back to OneDock</a></main>`);
          return;
        }
        menu=items.filter(item=>blocked(item.href)?.status!==403);
        const app=pageServices(pathname+"?"+search).at(-1)??(pathname==="/home"?"dashboard":null);
        if(policy?.owner_id&&app)void recordOpen(options.pool,policy.owner_id,app).catch(()=>{});
      } catch {
        res.statusCode=503;
        res.end(JSON.stringify({error:"Application settings unavailable."}));
        return;
      }
    }
    const script = scripts && scripts.get(pathname);
    const pdfLibrary = pdfLibraries.get(pathname);
    const assetPath = pathname.replaceAll("%20", " ");
    const brandType = brandAssets.get(assetPath);
    const imageType = imageAssets.get(assetPath);
    const codecAsset = codecAssets.get(pathname);
    const pdfResource = /^\/convert-docs\/(fonts|cmaps|wasm)\/([a-zA-Z0-9_.-]+)$/.exec(pathname);
    if (req.method === "GET" && pdfResource && ![".",".."].includes(pdfResource[2])) {
      const dir=pdfResource[1]==="fonts"?"standard_fonts":pdfResource[1];
      try {const data=readFileSync(new URL(`../../node_modules/pdfjs-dist/${dir}/${pdfResource[2]}`, import.meta.url));res.setHeader("Content-Type",pathname.endsWith(".wasm")?"application/wasm":pathname.endsWith(".js")?"text/javascript; charset=utf-8":"application/octet-stream");res.setHeader("Cache-Control","public, max-age=3600");res.end(data);}catch{res.statusCode=404;res.end("Not found");}
    } else if (req.method === "GET" && codecAsset) {
      if(pathname==="/convert-docs/ocr-worker.js"||pathname==="/convert-archive-assets/worker-bundle.js")res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
      res.setHeader("Content-Type", codecAsset[1]);
      res.setHeader("Cache-Control", pathname.startsWith("/convert-audio-assets/0.12.10/")?"public, max-age=31536000, immutable":"public, max-age=3600");
      const assetUrl=new URL(`../../node_modules/${codecAsset[0]}`, import.meta.url);
      if(pathname==="/convert-audio-assets/0.12.10/ffmpeg-core.wasm"){
        try {res.setHeader("Content-Length",statSync(assetUrl).size);const stream=createReadStream(assetUrl);stream.on("error",()=>res.destroy());res.on("close",()=>stream.destroy());stream.pipe(res);}catch{res.statusCode=404;res.removeHeader("Content-Length");res.end("Audio engine unavailable");}
      }else res.end(readFileSync(assetUrl));
    } else if (req.method === "GET" && pathname === "/convert-codecs/licence-ffmpeg") {
      res.setHeader("Content-Type","text/plain; charset=utf-8");res.end(webFile("convert-ffmpeg-license.txt"));
    } else if (req.method === "GET" && pathname === "/convert-codecs/notices") {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(webFile("convert-codecs-notices.txt"));
    } else if (req.method === "GET" && imageType) {
      res.setHeader("Content-Type", imageType);
      res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      res.end(readFileSync(new URL(`../../images/${assetPath.slice("/images/".length)}`, import.meta.url)));
    } else if (req.method === "GET" && brandType) {
      if(pathname === "/convert-worker.js") res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'");
      res.setHeader("Content-Type", brandType);
      res.setHeader("Cache-Control", pathname.endsWith(".css") || pathname.endsWith(".js") ? "no-cache" : "public, max-age=3600");
      res.end(readFileSync(new URL(`../web${assetPath}`, import.meta.url)));
    } else if (req.method === "GET" && (pathname === "/" || pathname === "/roadmap" || pathname === "/features")) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(present(renderSitePage(pathname === "/" ? home : pathname === "/features" ? features : roadmap, pathname, search, Boolean(accounts), Boolean(options?.storage),menu,authenticated,adRail),pathname,site));
    } else if (req.method === "GET" && pathname === "/theme.js") {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.end(themeScript);
    } else if (req.method === "GET" && pathname === "/home.css") {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.end(homeStyle);
    } else if (req.method === "GET" && pathname === "/health") {
      res.end(JSON.stringify({service: "onedock", status: "ok", stage: "foundation"}));
    } else if (req.method === "GET" && pathname === "/api/brand") {
      res.end(JSON.stringify(brand));
    } else if (req.method === "GET" && pathname === "/terms.pdf") {
      void import("pdf-lib").then(async ({PDFDocument, StandardFonts, rgb}) => {
        const doc = await PDFDocument.create();
        doc.setTitle("OneDock Terms of Service");
        const regular = await doc.embedFont(StandardFonts.Helvetica);
        const bold = await doc.embedFont(StandardFonts.HelveticaBold);
        const html = webFile("terms.html");
        const decode = (value: string) => value.replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");
        const sections = [...html.matchAll(/<section id="terms-\d+"><h2>(.*?)<\/h2><p>(.*?)<\/p><\/section>/gs)];
        if (sections.length !== 102) throw new Error("Incomplete terms document");
        let sheet = doc.addPage([595.28,841.89]);
        let y = 780;
        const newPage = () => { sheet = doc.addPage([595.28,841.89]); y = 780; };
        const write = (value: string, size: number, heading = false) => {
          const font = heading ? bold : regular;
          let line = "";
          for (const word of value.split(/\s+/)) {
            const next = line ? line + " " + word : word;
            if (line && font.widthOfTextAtSize(next,size)>495) {
              if(y<60)newPage();
              sheet.drawText(line,{x:50,y,size,font,color:rgb(.08,.15,.24)});
              y-=size*1.5;line=word;
            } else line=next;
          }
          if(line){if(y<60)newPage();sheet.drawText(line,{x:50,y,size,font,color:rgb(.08,.15,.24)});y-=size*1.5;}
        };
        write("OneDock - Terms of Service",22,true);
        write("Effective date: 14 December 2026",11);y-=20;
        for(const match of sections){if(y<110)newPage();write(decode(match[1]!),13,true);y-=4;write(decode(match[2]!),10.5);y-=14;}
        const all=doc.getPages();all.forEach((p,i)=>p.drawText("OneDock | "+(i+1)+" / "+all.length,{x:50,y:30,size:9,font:regular}));
        const bytes=await doc.save();
        res.setHeader("Content-Type","application/pdf");
        res.setHeader("Content-Disposition",'attachment; filename="OneDock-Terms-of-Service-2026-12-14.pdf"');
        res.setHeader("Cache-Control","no-cache");
        res.end(Buffer.from(bytes));
      }).catch(()=>{res.statusCode=500;res.end("Unable to generate terms PDF. Please try again.");});
    } else if (req.method === "GET" && pathname === "/student-mascot.webp") {
      // Serve the Student Hub hero as binary WebP; webFile() is text-only and corrupts image bytes.
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(readFileSync(new URL("../web/student-mascot.webp", import.meta.url)));

    } else if (req.method === "GET" && pathname === "/student-mascot.jpeg") {
      // Serve the JPEG as binary data: webFile() reads UTF-8 text and must not be used for images.
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(readFileSync(new URL("../web/student-mascot.jpeg", import.meta.url)));
    } else if (req.method === "GET" && page) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Referrer-Policy", "no-referrer");
      const mediaPage = (pathname === "/home" || pathname === "/drive" || pathname === "/music" || pathname === "/videos" || pathname === "/photos" || pathname === "/radio") && options?.storage;
      const mediaPolicy = pathname === "/convert" ? "; img-src 'self' data: blob:; media-src 'self' https: blob:" : pathname === "/dj" ? "; img-src 'self' data:; media-src 'self' https: blob:" : pathname === "/sign/recipient" ? "; img-src 'self' blob: data:; frame-src blob:" : (pathname === "/connect" || pathname === "/connect/meetings") ? "; media-src 'self' https: blob:; img-src 'self' data:" : mediaPage ? "; media-src 'self' https:; img-src 'self' https: blob: data:; frame-src 'self' https:" : "; img-src 'self' data:; media-src 'self' https:";
      res.setHeader("Content-Security-Policy", "default-src 'none'; manifest-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'" + ((pathname === "/connect" || pathname === "/connect/meetings") ? " stun: turn: turns:" : "") + (["/drive","/music","/videos","/convert","/radio","/photos"].includes(pathname) ? " https:" : "") + "; form-action 'none'; base-uri 'none'; frame-ancestors " + (["/login", "/register", "/drive", "/dj", "/sign/recipient", "/admin"].includes(pathname) ? "'none'" : "'self'") + mediaPolicy + (mediaPolicy.includes("frame-src") ? "" : "; frame-src 'self'") + (pathname.startsWith("/office") ? "; worker-src 'self'" : pathname === "/convert" ? "; worker-src 'self'" : ""));
      // Office editor tabs are full screen: no site navigation, footer or assistant around them.
      const officeEditor=/^\/office\/(writer|sheets|slides)$/.test(pathname)&&["id","new","source","template"].some(k=>new URLSearchParams(search).has(k));
      const rendered=officeEditor?page.replace("<body>",'<body class="office-app">').replace("</head>",'<script src="/theme.js?v=system-light-dark-cycle2"></script></head>'):present(renderSitePage(page, pathname, search, Boolean(accounts), Boolean(options?.storage),menu,authenticated,adRail),pathname,site);
      res.end(rendered);
    } else if(req.method==="GET"&&pathname==="/zunko-theme-overrides.css"){res.setHeader("Content-Type","text/css; charset=utf-8");res.setHeader("Cache-Control","public, max-age=300");res.end(themeOverrideStyle);
    } else if(req.method==="GET"&&pathname==="/onedock-design-system.css"){res.setHeader("Content-Type","text/css; charset=utf-8");res.setHeader("Cache-Control","public, max-age=300");res.end(webFile("onedock-design-system.css"));
    } else if(req.method==="GET"&&pathname==="/onedock-ui.js"){res.setHeader("Content-Type","text/javascript; charset=utf-8");res.setHeader("Cache-Control","public, max-age=300");res.end(webFile("onedock-ui.js"));
    } else if(req.method==="GET"&&pathname==="/docs.css"){res.setHeader("Content-Type","text/css; charset=utf-8");res.end(webFile("docs.css"));
    } else if(req.method==="GET"&&pathname==="/sign.css"){res.setHeader("Content-Type","text/css; charset=utf-8");res.end(webFile("sign.css"));
    } else if (req.method === "GET" && pathname === "/photos.css" && options?.storage) {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.end(webFile("photos.css"));
    } else if (req.method === "GET" && pathname === "/drive.css" && driveStyle) {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.end(driveStyle);
    } else if (req.method === "GET" && pathname === "/pdf-editor.css" && accounts) {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.end(webFile("pdf-editor.css"));
    } else if (req.method === "GET" && pdfLibrary) {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.end(readFileSync(new URL(`../../node_modules/${pdfLibrary}`, import.meta.url)));
    } else if (req.method === "GET" && script) {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      if(pathname==="/office-sw.js")res.setHeader("Service-Worker-Allowed","/office");
      res.end(script);
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({error: "Not found"}));
    }
  });
}

// Backward-compatible export for existing API entry points and test suites.
export const createZunkoServer = createOneDockServer;

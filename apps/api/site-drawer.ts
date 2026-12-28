// Server-rendered slide-in main menu shared by every page.
// Pure string rendering (no I/O) so it can be unit tested and reused.

export type DrawerItem = {href: string; label: string; group: string; desktop?: boolean; mobile?: boolean; icon?: string; badge?: string};

export type DrawerOptions = {
  /** Normalised current route, e.g. "/drive", "/music", "/office". */
  current: string;
  /** Signed-in workspace pages get the full app menu; public pages get the marketing menu. */
  workspace: boolean;
  homeHref: string;
  items: DrawerItem[];
  groups: string[];
  accounts: boolean;
  appRoute: (href: string) => string;
};

type Child = [href: string, label: string];

/** Vertical submenus that are known statically. Page-specific tools (Drive views, Photos
 *  albums, Vault categories...) are added at runtime by menu-controller.js. */
const children: Record<string, Child[]> = {
  "/office": [["/office", "Office home"], ["/office/writer", "Writer"], ["/office/sheets", "Sheets"], ["/office/slides", "Slides"],
    ["/office/notes", "Notes"], ["/office/forms", "Forms"], ["/office/pdf", "PDF editor"]],
  "/life": [["/life", "Dashboard"], ["/life/calendar", "Calendar"], ["/life/tasks", "Tasks & To-do Lists"], ["/life/reminders", "Reminders"],
    ["/life/information", "My Information"], ["/life/documents", "Documents"],
    ["/life/household", "My Household"], ["/life/contacts", "Contacts"], ["/life/connect", "Life Connections"],
    ["/life/emergency", "Emergency Information"], ["/life/bills", "Bills & Payments"], ["/life/renewals", "Renewals"],
    ["/life/dates", "Important Dates"], ["/life/products", "Explore features"]],
  "/connect": [["/connect", "Secure conversations"], ["/connect/meetings", "Meetings"]],
};

const publicChildren: Record<string, Child[]> = {
  "/help": [["/help", "Help Center"], ["/contact", "Contact & Support"]],
  "/terms": [["/terms", "Terms of Service"], ["/privacy", "Privacy & Cookie Notice"]],
};

export function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const chevron = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const closeIcon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>';

function slug(href: string) {
  return href.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "home";
}

export function renderToggle() {
  return '<a class="od-header-home" href="/" target="_self" aria-label="Go to OneDock home" title="Go Home">' +
    '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true"><path d="M3.2 10.7 12 3.4l8.8 7.3a1 1 0 0 1-1.3 1.5l-.5-.4v7.1a1.7 1.7 0 0 1-1.7 1.7h-3.1v-5.4h-4.4v5.4H6.7A1.7 1.7 0 0 1 5 18.9v-7.1l-.5.4a1 1 0 1 1-1.3-1.5Z"/></svg></a>' +
    '<button type="button" class="od-menu-toggle" aria-controls="od-drawer" aria-expanded="false" aria-label="Open menu" title="Open menu">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Menu</span></button>';
}

export function renderDrawer(options: DrawerOptions) {
  const {current, workspace, homeHref, items, accounts, appRoute} = options;
  const isCurrent = (href: string) => href === current;

  const link = (href: string, label: string, icon = "", extra = "", target = "_self") =>
    `<a class="od-link" href="${escapeHtml(href)}" target="${target}"${target === "_blank" ? ' rel="noopener noreferrer"' : ""}${icon ? ` data-nav-icon="${escapeHtml(icon)}"` : ""}${isCurrent(href) ? ' aria-current="page"' : ""}${extra}>${escapeHtml(label)}</a>`;

  function row(href: string, label: string, icon = "", badge = "", target = "_self") {
    const badgeMarkup = badge ? `<span class="od-nav-badge" aria-label="${escapeHtml(badge)}">${escapeHtml(badge)}</span>` : "";
    return `<div class="od-item" data-od-app="${escapeHtml(href)}"><div class="od-row">${link(href, label, icon, "", target)}${badgeMarkup}</div></div>`;
  }

  const byHref = new Map<string, DrawerItem>(items.map(item => [appRoute(item.href), item] as const));
  const app = (href: string, label: string, icon = label, target = "_self") => {
    const item = byHref.get(href);
    if (!item || !(item.desktop || item.mobile)) return "";
    return row(target === "_blank" ? "https://pulsedeck.onedock.cloud" : href, label, item.icon || icon, item.badge || "", target);
  };
  const sectionTitle = (label: string) =>
    `<summary class="od-section-title"><span>${escapeHtml(label)}</span><span class="od-section-chevron" aria-hidden="true">${chevron}</span></summary>`;

  let body = "";
  let accountDock = "";
  if (workspace) {
    // Core workspace is deliberately ungrouped and always visible.
    body += '<section class="od-section od-core" aria-label="Core and daily workspace"><div class="od-section-title od-section-heading">Core / Daily Workspace</div>' +
      row(homeHref, "Home", "Home") +
      app("/drive", "Drive") +
      app("/office", "Office Suite") +
      app("/sign", "Sign") +
      app("/sync", "Backup & Sync") +
      app("/vault", "Vault") +
      "</section>";

    // Creative and occasional-use apps stay available without dominating the menu.
    const media = [
      app("/photos", "Photos"), app("/music", "Music"), app("/videos", "Videos"),
      app("/radio", "Radio"), app("/dj", "PulseDeck", "DJ Studio", "_blank")
    ].join("");
    if (media) body += `<details class="od-section od-collapsible" data-nav-group="Media & Studio">${sectionTitle("Media & Studio")}${media}</details>`;

    const utilities = [
      app("/tools", "Tools"), app("/convert", "Convert"), app("/transfer", "Transfer"),
      app("/booking", "Booking"), app("/life", "Life")
    ].join("");
    if (utilities) body += `<details class="od-section od-collapsible" data-nav-group="Utilities & Tools">${sectionTitle("Utilities & Tools")}${utilities}</details>`;

    // Plans and perks are always visible; Students is a permanent discovery link.
    body += '<section class="od-section od-plans" aria-label="Plans and perks">' +
      '<div class="od-section-title od-section-heading">Plans &amp; Perks</div>' +
      row("/student", "Students", "GraduationCap", "SAVE") +
      row("/family", "Family", "Users") +
      row("/business", "Business", "Briefcase") +
      row("/store", "OneDock Store", "Store") +
      row("/storage", "Subscriptions", "Database") +
      row("/my-addons", "My Add-ons", "Puzzle") +
      "</section>";

    // System and support stay in the same scrollable navigation flow as Plans & Perks.
    body += '<section class="od-section od-support" aria-label="System and support">' +
      '<div class="od-section-title od-section-heading">System &amp; Support</div>' +
      row("/install", "Install OneDock", "Download") +
      row("/status", "System Status", "Activity") +
      row("/help", "Help Center", "CircleHelp") +
      "</section>";
    if (accounts) {
      accountDock = '<div class="od-account-dock"><details class="od-account-menu" data-nav-group="Account">' +
        '<summary class="od-account-trigger"><span class="od-account-avatar" aria-hidden="true">♙</span><span class="od-account-label">My Account</span><span class="od-account-chevron" aria-hidden="true">' + chevron + '</span></summary>' +
        '<div class="od-account-links" data-zunko-account-links></div></details></div>';
    }
  } else {
    const entries: Array<[string, string, string]> = [[homeHref, "Home", "Home"], ["/features", "Features", ""], ["/#ecosystem", "Applications", ""], ["/#pricing", "Pricing", ""], ["/news", "News", ""]];
    body += '<div class="od-section">' + entries.map(([h, l, i]) => row(h, l, i)).join("") + "</div>";
    body += '<div class="od-section"><div class="od-section-title">Support</div>' +
      row("/help", "Help Center", "CircleHelp") + row("/about", "About OneDock") +
      row("/terms", "Legal") + "</div>";
    if (accounts) {
      body += '<div class="od-section od-account"><div class="od-section-title">Account</div>' +
        row("/account", "Sign In", "Account") + row("/account?mode=register", "Create free account") + "</div>";
    }
  }

  const storage = workspace && accounts
    ? '<div class="od-drawer-foot zunko-rail-storage"><strong>Storage</strong><progress max="100" value="0" hidden></progress><small>Loading…</small></div>'
    : "";

  return `<div class="od-scrim" data-od-scrim hidden></div>` +
    `<aside class="od-drawer" id="od-drawer" aria-label="Main menu" data-workspace="${workspace}" aria-hidden="true" inert>` +
    `<div class="od-drawer-head"><a class="od-drawer-home" href="${escapeHtml(homeHref)}" target="_self" aria-label="Go Home" title="Go Home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg></a><a class="od-drawer-brand" href="/" target="_self">OneDock</a><button type="button" class="od-drawer-close" aria-label="Close menu">${closeIcon}</button></div>` +
    `<nav class="od-drawer-nav" aria-label="Main menu">${body}<div class="od-section od-page-section" data-od-page-section hidden></div></nav>${accountDock}${storage}</aside>`;
}

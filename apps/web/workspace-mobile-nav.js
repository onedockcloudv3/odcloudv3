/* Shared mobile app submenu for Drive, Music, Videos and Radio. */
(() => {
  const nav = document.querySelector(".od-mobile-workspace-nav");
  if (!nav) return;
  const url = new URL(window.location.href);
  const path = url.pathname.replace(/\/$/, "") || "/";
  let active = "drive";
  if (path === "/radio") active = "radio";
  else if (path === "/music" || (path === "/drive" && url.searchParams.get("view") === "music")) active = "music";
  else if (path === "/videos" || (path === "/drive" && url.searchParams.get("view") === "videos")) active = "videos";
  nav.querySelectorAll("[data-workspace-app]").forEach(link => {
    const selected = link.dataset.workspaceApp === active;
    if (selected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
})();

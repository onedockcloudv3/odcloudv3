/**
 * Recent + Starred for OneDock Sign.
 * Uses localStorage for stars and sorts envelopes by updated_at.
 */
import {Discovery} from "./discovery.js";

const STAR_KEY = "sign-starred";

export function attachSignDiscovery(state, renderView) {
  // Inject filter bar into the requests view
  const originalRequests = window.requestsMarkup;
  // We'll hook after render by observing or by patching the render function.
  // Simple approach: add a filter state and re-render.
  if (!state.discovery) state.discovery = "all";

  function applyFilter(items) {
    if (state.discovery === "starred") return Discovery.starred(items, STAR_KEY);
    if (state.discovery === "recent") return Discovery.recent(items, 30);
    return items;
  }

  // Patch requestRows if available, otherwise provide a wrapper.
  const origRequestRows = window.requestRows;
  if (typeof origRequestRows === "function") {
    window.requestRows = function (items) {
      return origRequestRows(applyFilter(items || state.envelopes));
    };
  }

  // Add star buttons and filter bar on each render.
  const observer = new MutationObserver(() => {
    const root = document.getElementById("sign-content");
    if (!root || state.view !== "requests") return;
    if (root.querySelector(".discovery-tabs")) return;

    const bar = Discovery.filterBar(state.discovery, filter => {
      state.discovery = filter;
      renderView();
    });
    const heading = root.querySelector(".sign-view-heading");
    if (heading) heading.after(bar);

    // Add star toggles to each row
    root.querySelectorAll("[data-envelope]").forEach(btn => {
      const id = btn.dataset.envelope;
      if (!id || btn.previousElementSibling?.classList.contains("sign-star")) return;
      const star = document.createElement("button");
      star.type = "button";
      star.className = "sign-star";
      star.textContent = Discovery.starredIds(STAR_KEY).has(id) ? "★" : "☆";
      star.title = "Star";
      star.onclick = e => {
        e.stopPropagation();
        Discovery.toggleStar(STAR_KEY, id);
        renderView();
      };
      btn.before(star);
    });
  });
  observer.observe(document.body, {childList: true, subtree: true});
}

/**
 * Shared Recent + Starred discovery helpers.
 * Provides consistent labeling, localStorage starring, and recent sorting
 * across Drive, Office and Sign.
 */
export const Discovery = {
  /** Sort items by updated_at / created_at descending (most recent first). */
  recent(items, limit = 50) {
    return [...items]
      .sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))
      .slice(0, limit);
  },

  /** Read starred IDs for a given product key from localStorage. */
  starredIds(key) {
    try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); }
    catch { return new Set(); }
  },

  /** Toggle a star and persist. Returns the new starred state. */
  toggleStar(key, id) {
    const set = this.starredIds(key);
    if (set.has(id)) set.delete(id); else set.add(id);
    localStorage.setItem(key, JSON.stringify([...set]));
    return set.has(id);
  },

  /** Filter items to only those whose id is starred. */
  starred(items, key) {
    const set = this.starredIds(key);
    return items.filter(i => set.has(i.id));
  },

  /** Render a consistent filter bar (Recent | Starred | All). */
  filterBar(active, onChange) {
    const bar = document.createElement("nav");
    bar.className = "discovery-tabs";
    bar.setAttribute("aria-label", "Recent and Starred");
    for (const [id, label] of [["all", "All"], ["recent", "Recent"], ["starred", "Starred"]]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.dataset.filter = id;
      btn.setAttribute("aria-pressed", String(active === id));
      if (active === id) btn.classList.add("active");
      btn.onclick = () => onChange(id);
      bar.append(btn);
    }
    return bar;
  }
};

// Minimal shared styles for the filter bar.
const style = document.createElement("style");
style.textContent = `
  .discovery-tabs{display:flex;gap:4px;margin:8px 0 12px;flex-wrap:wrap}
  .discovery-tabs button{padding:6px 12px;border:1px solid #c5d4e8;border-radius:8px;background:#fff;cursor:pointer;font:inherit}
  .discovery-tabs button.active,.discovery-tabs button[aria-pressed="true"]{background:#087de7;color:#fff;border-color:#087de7}
  .discovery-tabs button:hover:not(.active){background:#f0f6fc}
`;
document.head.append(style);

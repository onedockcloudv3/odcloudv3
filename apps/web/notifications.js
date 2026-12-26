/**
 * OneDock Notification Centre
 * Bell icon + panel for mentions, shares, Sign events, and offline sync status.
 */
(function () {
  const style = document.createElement("style");
  style.textContent = `
    .od-notify-bell{position:relative;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border:1px solid rgba(40,135,255,.55);border-radius:12px;background:linear-gradient(145deg,rgba(14,91,190,.88),rgba(7,42,92,.78));color:#f7faff;cursor:pointer;font-size:18px}
    .od-notify-bell:hover{border-color:#2da9ff}
    .od-notify-badge{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#e5484d;color:#fff;font-size:10px;font-weight:800;display:grid;place-items:center}
    .od-notify-panel{position:absolute;top:calc(100% + 8px);right:0;z-index:900;width:min(360px,92vw);max-height:70vh;overflow:auto;padding:12px;border:1px solid rgba(52,145,255,.48);border-radius:16px;background:linear-gradient(155deg,rgba(15,29,52,.98),rgba(5,16,34,.99));box-shadow:0 20px 50px rgba(0,0,0,.5);color:#f3f7ff}
    .od-notify-panel h3{margin:0 0 8px;font-size:15px}
    .od-notify-item{display:block;padding:10px 8px;border-radius:10px;text-decoration:none;color:inherit;border-bottom:1px solid rgba(120,160,210,.12)}
    .od-notify-item:hover{background:rgba(0,128,255,.18)}
    .od-notify-item strong{display:block;font-size:13px}
    .od-notify-item small{color:#9bb6d6;font-size:12px}
    .od-notify-empty{padding:16px;text-align:center;color:#9bb6d6;font-size:13px}
    .od-notify-sync{margin-top:8px;padding:8px;border-radius:8px;background:rgba(0,160,255,.1);font-size:12px}
  `;
  document.head.append(style);

  function mount() {
    const header = document.querySelector(".zunko-site-header-inner, .od-top-utilities, header");
    if (!header || document.querySelector(".od-notify-bell")) return;

    const wrap = document.createElement("div");
    wrap.style.position = "relative";
    wrap.style.marginLeft = "8px";

    const bell = document.createElement("button");
    bell.className = "od-notify-bell";
    bell.type = "button";
    bell.setAttribute("aria-label", "Notifications");
    bell.innerHTML = "●";
    const badge = document.createElement("span");
    badge.className = "od-notify-badge";
    badge.hidden = true;
    bell.append(badge);

    const panel = document.createElement("div");
    panel.className = "od-notify-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Notifications");

    wrap.append(bell, panel);
    header.append(wrap);

    let open = false;
    async function load() {
      try {
        const r = await fetch("/api/account/notifications-centre", {credentials: "same-origin", cache: "no-store"});
        if (!r.ok) throw Error();
        const data = await r.json();
        const items = data.notifications || [];
        const unread = items.filter(n => !n.read_at).length;
        badge.hidden = unread === 0;
        badge.textContent = unread > 9 ? "9+" : String(unread);

        panel.innerHTML = "<h3>Notifications</h3>";
        if (!items.length) {
          panel.innerHTML += '<div class="od-notify-empty">No new notifications</div>';
        } else {
          for (const n of items.slice(0, 20)) {
            const a = document.createElement("a");
            a.className = "od-notify-item";
            a.href = n.link || "#";
            a.innerHTML = `<strong>${escapeHTML(n.title)}</strong><small>${escapeHTML(n.body || "")} · ${new Date(n.created_at).toLocaleString()}</small>`;
            a.onclick = async e => {
              if (n.kind === "mention" || n.kind === "system" || n.kind === "sync") {
                e.preventDefault();
                await fetch("/api/account/notifications-centre/read", {
                  method: "POST", credentials: "same-origin",
                  headers: {"Content-Type": "application/json"},
                  body: JSON.stringify({id: n.id, kind: n.kind})
                });
                if (n.link) location.href = n.link;
              }
            };
            panel.append(a);
          }
        }

        // Offline sync status
        const sync = document.createElement("div");
        sync.className = "od-notify-sync";
        const offline = !navigator.onLine;
        const dirty = localStorage.getItem("office-offline-dirty") === "1";
        sync.textContent = offline
          ? "Offline — changes will sync when you reconnect."
          : dirty
            ? "Sync pending — offline edits waiting to upload."
            : "All documents synced.";
        panel.append(sync);
      } catch {
        panel.innerHTML = '<div class="od-notify-empty">Notifications unavailable</div>';
      }
    }

    bell.onclick = () => {
      open = !open;
      panel.hidden = !open;
      if (open) load();
    };
    document.addEventListener("click", e => {
      if (!wrap.contains(e.target)) { open = false; panel.hidden = true; }
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && open) { open = false; panel.hidden = true; }
    });

    // Initial badge load
    load();
    setInterval(() => { if (!document.hidden && open) load(); }, 30000);
    window.addEventListener("online", () => load());
    window.addEventListener("offline", () => load());
  }

  function escapeHTML(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();

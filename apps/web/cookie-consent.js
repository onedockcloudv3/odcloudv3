/* Sitewide cookie consent. Necessary cookies stay on; optional cookies wait for Accept. */
(() => {
  "use strict";
  const KEY = "onedock-cookie-choice";
  if (document.getElementById("onedock-cookie-banner")) return;
  let choice = "";
  try { choice = localStorage.getItem(KEY) || ""; } catch (_) {}
  if (choice === "accepted" || choice === "rejected") return;

  const css = document.createElement("style");
  css.textContent = "#onedock-cookie-banner{position:fixed;z-index:80;left:16px;right:16px;bottom:16px;display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;max-width:920px;margin:0 auto;padding:16px 18px;border:1px solid rgba(23,110,208,.35);border-radius:16px;background:#0d2244;color:#f4f8ff;box-shadow:0 16px 40px rgba(0,0,0,.28);font:500 14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}#onedock-cookie-banner p{margin:0;max-width:560px}#onedock-cookie-banner a{color:#9fd0ff}#onedock-cookie-actions{display:flex;gap:8px;flex:none}#onedock-cookie-banner button{border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:700;cursor:pointer}#onedock-cookie-accept{background:#176ed0;color:#fff}#onedock-cookie-reject{background:transparent;color:#f4f8ff;border:1px solid rgba(255,255,255,.35)!important}@media(max-width:640px){#onedock-cookie-banner{left:10px;right:10px;bottom:10px}#onedock-cookie-actions{width:100%}#onedock-cookie-banner button{flex:1}}";
  document.head.append(css);

  const bar = document.createElement("aside");
  bar.id = "onedock-cookie-banner";
  bar.setAttribute("role", "dialog");
  bar.setAttribute("aria-label", "Cookie choices");
  bar.innerHTML = '<p>We use necessary cookies to keep you signed in and remember settings. Optional cookies are off until you accept. <a href="/privacy">Privacy & cookies</a></p><div id="onedock-cookie-actions"><button type="button" id="onedock-cookie-reject">Reject optional</button><button type="button" id="onedock-cookie-accept">Accept optional</button></div>';
  document.body.append(bar);

  function save(value) {
    try { localStorage.setItem(KEY, value); } catch (_) {}
    bar.remove();
    document.dispatchEvent(new CustomEvent("onedock-cookie-choice", {detail: value}));
  }
  document.getElementById("onedock-cookie-accept").addEventListener("click", () => save("accepted"));
  document.getElementById("onedock-cookie-reject").addEventListener("click", () => save("rejected"));
})();

const {webFrame, ipcRenderer} = require("electron");

if (location.pathname === "/drive" && new URLSearchParams(location.search).get("view") === "music") {
  webFrame.insertCSS(`
    .app-shell { display: grid !important; grid-template-columns: minmax(125px, 180px) minmax(0, 1fr) !important; }
    .desktop-music-nav { padding: 18px 10px; background: #fff; border-inline-end: 1px solid #dce4f0; color: #172441; }
    .desktop-music-nav button { display: block; width: 100%; text-align: start; margin-top: 8px; color: inherit; background: #fff; border-color: #dce4f0; }
    .desktop-music-nav strong { display: block; padding: 5px 8px; color: #2451e6; }
    .desktop-add-music { background: #2451e6 !important; color: #fff !important; }
    .sidebar, #search-form, #folder-section, #breadcrumbs, #upload-form,
    #upload-dropzone, #upload-panel, #bulk-controls, .file-shortcuts > :not([title="Add to playlist"]),
    .file-selection input, .file-selection > .icon, .file-size,
    #files .file-actions > a { display: none !important; }
    .music-player { left: 10px !important; }
    .music-library-filter { margin: 8px 0 14px; }
    .music-library-filter label { display: block; color: var(--muted); margin-bottom: 4px; }
    .music-library-filter input { width: min(100%, 340px); }
    .music-library-filter p { margin: 5px 0; color: var(--muted); }
  `, {cssOrigin: "user"});

  // The shared page can accept dropped files even when its upload controls are hidden.
  for (const type of ["dragover", "drop"]) {
    window.addEventListener(type, event => {
      if (Array.from(event.dataTransfer?.types ?? []).includes("Files")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }

  ipcRenderer.on("music:library-updated", () => window.dispatchEvent(new Event("zunko-music-library-updated")));
  window.addEventListener("DOMContentLoaded", () => {
    const shell = document.querySelector(".app-shell");
    if (shell) {
      const nav = document.createElement("nav");
      nav.className = "desktop-music-nav";
      nav.setAttribute("aria-label", "OneDock Music sources");
      const title = document.createElement("strong");
      title.textContent = "Cloud library";
      title.setAttribute("aria-current", "page");
      const local = document.createElement("button");
      local.type = "button";
      local.textContent = "Browse local";
      local.onclick = () => ipcRenderer.send("music:open-local", "browse");
      const add = document.createElement("button");
      add.type = "button";
      add.className = "desktop-add-music";
      add.textContent = "Add music";
      add.onclick = () => ipcRenderer.send("music:open-local", "upload");
      const logo = document.createElement("img");
      logo.src = "/onedock-logo.svg";
      logo.alt = "OneDock Music";
      logo.width = 108;
      logo.height = 72;
      nav.append(logo, title, local);
      shell.prepend(nav);
      document.querySelector(".page-heading .heading-actions")?.append(add);
    }
    const tracks = document.querySelector("#files");
    if (!tracks) return;
    const controls = document.createElement("div");
    controls.className = "music-library-filter";
    const label = document.createElement("label");
    label.htmlFor = "music-filter";
    label.textContent = "Filter tracks on this page";
    const query = document.createElement("input");
    query.type = "search";
    query.id = label.htmlFor;
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    controls.append(label, query, status);
    tracks.before(controls);

    function filterTracks() {
      const term = query.value.trim().toLocaleLowerCase();
      let matches = 0;
      for (const row of tracks.children) {
        const name = row.querySelector(".file-name")?.textContent ?? "";
        row.hidden = !name.toLocaleLowerCase().includes(term);
        if (!row.hidden) matches++;
      }
      status.textContent = !term ? "" : matches ? `${matches} matching tracks` : "No matching tracks on this page.";
    }

    query.addEventListener("input", filterTracks);
    new MutationObserver(filterTracks).observe(tracks, {childList: true});
  }, {once: true});
}

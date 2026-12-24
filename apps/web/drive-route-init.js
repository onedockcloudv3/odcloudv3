(() => {
  const path = location.pathname;
  const view = path === "/music" || path === "/radio" ? "music" : path === "/videos" ? "videos" : "";
  if (!view) return;
  document.documentElement.dataset.initialWorkspace = view;
  document.title = view === "music" ? "Music | OneDock" : "Videos | OneDock";
})();

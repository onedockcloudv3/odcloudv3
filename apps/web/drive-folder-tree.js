export function folderTree({request, driveLink, icon, bindFileDestination}) {
  const root = document.querySelector("#folder-tree");
  const rootToggle = document.querySelector("#folder-tree-toggle");
  const expanded = new Set();
  const links = new Map();
  let path = [];
  let inDrive = true;
  let generation = 0;
  let loaded = false;

  function toggleBranch(button, list, open) {
    button.setAttribute("aria-expanded", String(open));
    list.hidden = !open;
  }

  function markCurrent() {
    for (const [id, link] of links) {
      if (inDrive && path.at(-1)?.id === id) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  function pageButton(label, click) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "folder-tree-more";
    button.textContent = label;
    button.addEventListener("click", click);
    return button;
  }

  async function load(list, parentId, depth, page = 1) {
    const revision = generation;
    const status = document.createElement("li");
    status.className = "folder-tree-status";
    status.setAttribute("role", "status");
    status.textContent = "Loading folders…";
    list.append(status);
    try {
      const query = new URLSearchParams({page});
      if (parentId) query.set("folder", parentId);
      const {folders, hasMore} = await request("folders?" + query);
      if (revision !== generation) return;
      status.remove();
      for (const folder of folders) list.append(folderRow(folder, depth));
      if (!folders.length && !hasMore && page === 1) {
        status.textContent = "No folders";
        list.append(status);
      }
      if (hasMore) {
        const more = document.createElement("li");
        more.append(pageButton("More folders", () => {
          more.remove();
          void load(list, parentId, depth, page + 1);
        }));
        list.append(more);
      }
      markCurrent();
    } catch {
      if (revision !== generation) return;
      status.replaceChildren(pageButton("Retry loading folders", () => {
        status.remove();
        void load(list, parentId, depth, page);
      }));
    }
  }

  const openRows = new Map();

  function revealPath() {
    if (root.hidden) return;
    for (const ancestor of path.slice(0, -1)) openRows.get(ancestor.id)?.();
  }

  function folderRow(folder, depth) {
    const item = document.createElement("li");
    const row = document.createElement("div");
    row.className = "folder-tree-row";
    row.style.setProperty("--folder-depth", String(Math.min(depth, 6)));
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "folder-tree-toggle";
    toggle.setAttribute("aria-label", "Subfolders of " + folder.name);
    const children = document.createElement("ul");
    children.id = "folder-children-" + folder.id;
    children.setAttribute("aria-label", "Subfolders of " + folder.name);
    toggle.setAttribute("aria-controls", children.id);
    const chevron = document.createElement("span");
    chevron.className = "folder-chevron";
    chevron.setAttribute("aria-hidden", "true");
    toggle.append(chevron);
    const link = document.createElement("a");
    link.className = "folder-tree-link";
    link.href = driveLink(folder.id);
    link.draggable = false;
    link.title = folder.name;
    const name = document.createElement("span");
    name.textContent = folder.name;
    link.append(icon("folder"), name);
    links.set(folder.id, link);
    row.append(toggle, link);
    item.append(row, children);
    bindFileDestination(row, folder.id);

    let started = false;
    function setOpen(open) {
      toggleBranch(toggle, children, open);
      if (open) expanded.add(folder.id);
      else expanded.delete(folder.id);
      if (open && !started) {
        started = true;
        void load(children, folder.id, depth + 1);
      }
    }
    setOpen(expanded.has(folder.id) || path.slice(0, -1).some(ancestor => ancestor.id === folder.id));
    openRows.set(folder.id, () => setOpen(true));
    toggle.addEventListener("click", () => setOpen(children.hidden));

    let hover;
    function cancelHover() {
      clearTimeout(hover);
      hover = undefined;
    }
    row.addEventListener("dragover", () => {
      if (!children.hidden || hover || !row.hasAttribute("data-file-drop")) return;
      hover = setTimeout(() => {
        if (row.isConnected && row.hasAttribute("data-file-drop")) setOpen(true);
        cancelHover();
      }, 650);
    });
    row.addEventListener("dragleave", event => {
      if (!row.contains(event.relatedTarget)) cancelHover();
    });
    row.addEventListener("drop", cancelHover);
    return item;
  }

  function openRoot(open) {
    toggleBranch(rootToggle, root, open);
    if (open && !loaded) {
      loaded = true;
      void load(root, null, 0);
    }
  }

  rootToggle.addEventListener("click", () => openRoot(root.hidden));
  openRoot(!matchMedia("(max-width: 760px)").matches);

  return {
    showPath(trail, isDrive) {
      path = trail;
      inDrive = isDrive;
      markCurrent();
      revealPath();
    },
    refresh() {
      generation++;
      loaded = false;
      links.clear();
      openRows.clear();
      root.replaceChildren();
      openRoot(!root.hidden);
    },
  };
}

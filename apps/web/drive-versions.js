export function versionHistory({request, uploadFile, formatBytes, downloadLink, refresh, onClose}) {
  const dialog = document.querySelector("#versions-dialog");
  const heading = dialog.querySelector("h2");
  const list = document.querySelector("#version-list");
  const status = document.querySelector("#versions-status");
  const close = document.querySelector("#close-versions");
  const previous = document.querySelector("#previous-version-page");
  const next = document.querySelector("#next-version-page");
  const form = document.querySelector("#replace-file-form");
  const input = form.elements.file;
  let selected;
  let uploadId;
  let busy = false;

  function message(text, error = false) {
    status.textContent = text;
    status.dataset.error = error;
  }

  async function whileBusy(work) {
    if (busy) return;
    busy = true;
    const controls = [...dialog.querySelectorAll("button, input")].filter(control => !control.disabled);
    controls.forEach(control => {control.disabled = true;});
    try {
      await work();
    } catch (error) {
      message(error.message, true);
    } finally {
      controls.forEach(control => {control.disabled = false;});
      busy = false;
    }
  }

  async function load(page = 1) {
    const query = new URLSearchParams({id: selected.id, page});
    const {versions, hasMore} = await request("versions?" + query);
    list.replaceChildren();
    for (const version of versions) {
      const row = document.createElement("li");
      const detail = document.createElement("span");
      detail.textContent = new Date(version.created_at).toLocaleString() + " · " + formatBytes(version.bytes) +
        (version.current ? " · Current" : "");
      const actions = document.createElement("div");
      actions.className = "file-actions";
      const link = downloadLink(selected, version.id);
      link.setAttribute("aria-label", "Download version from " + new Date(version.created_at).toLocaleString());
      actions.append(link);
      if (!version.current) {
        const restore = document.createElement("button");
        restore.type = "button";
        restore.textContent = "Make current";
        restore.setAttribute("aria-label", "Make version from " + new Date(version.created_at).toLocaleString() + " current");
        const requestId = crypto.randomUUID();
        restore.addEventListener("click", () => whileBusy(async () => {
          message("Restoring version…");
          await request("restore-version", {id: selected.id, versionId: version.id, requestId});
          await reloadAfterChange("Version restored.");
        }));
        actions.append(restore);
      }
      row.append(detail, actions);
      list.append(row);
    }
    previous.hidden = page === 1;
    previous.onclick = () => showPage(page - 1);
    next.hidden = !hasMore;
    next.onclick = () => showPage(page + 1);
    return versions.length;
  }

  async function reloadAfterChange(notice) {
    try {
      await Promise.all([load(), refresh()]);
      message(notice);
      heading.focus();
    } catch {
      message(notice + " Reopen version history to refresh the list.");
    }
  }

  function showPage(page) {
    return whileBusy(async () => {
      message("Loading versions…");
      const count = await load(page);
      message(count ? "" : "No versions on this page.");
      heading.focus();
    });
  }

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener("close", onClose);
  input.addEventListener("change", () => {uploadId = undefined;});

  form.addEventListener("submit", event => {
    event.preventDefault();
    void whileBusy(async () => {
      const file = input.files[0];
      if (!file) return;
      uploadId ??= crypto.randomUUID();
      message("Uploading new version…");
      await uploadFile(file, new URLSearchParams({upload: uploadId, replace: selected.id}));
      form.reset();
      uploadId = undefined;
      await reloadAfterChange("New version uploaded.");
    });
  });

  return {
    button(file) {
      const button = document.createElement("button");
      button.textContent = "Versions";
      button.setAttribute("aria-label", "Versions of " + file.name);
      button.addEventListener("click", () => {
        selected = file;
        uploadId = undefined;
        form.reset();
        list.replaceChildren();
        previous.hidden = next.hidden = true;
        document.querySelector("#version-file-name").textContent = file.name;
        dialog.showModal();
        void showPage(1);
      });
      return button;
    },
  };
}

const $ = id => document.getElementById(id);
const endpoint = "/api/account/office/notes/";
const params = new URLSearchParams(location.search);
const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: "medium"});
const picker = $("drive-picker");
let notebook, note, draft;
let allNotebooks=[];
let files = [];
let dirty = false;
let busy = false;
let drivePage = 1;
let driveTerm = "";
let driveSequence = 0;
let notebookRequestId;
let autosaveTimer;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, action) {
  const node = element("button", text);
  node.type = "button";
  node.onclick = action;
  return node;
}

function field(labelText, control) {
  const label = element("label", labelText + " ");
  label.append(control);
  return label;
}

function notice(message, error = false) {
  $("notes-status").textContent = message;
  $("notes-status").dataset.error = String(error);
}

function notesUrl(changes) {
  const query = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") query.delete(key);
    else query.set(key, String(value));
  }
  return "/office/notes" + (query.size ? "?" + query : "");
}

function link(text, href, current = false) {
  const anchor = element("a", text);
  anchor.href = href;
  if (current) anchor.setAttribute("aria-current", "page");
  return anchor;
}

async function request(url, body) {
  const response = await fetch(url, body === undefined ? undefined : {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      location.replace("/account?" + new URLSearchParams({next: location.pathname + location.search}));
    }
    throw new Error(data.error || "Notes could not complete the request.");
  }
  return data;
}

function api(action, query, body) {
  return request(endpoint + action + (query ? "?" + new URLSearchParams(query) : ""), body);
}

async function run(task) {
  if (busy) return;
  busy = true;
  $("note-fields").disabled = true;
  $("restore-note").disabled = true;
  try {
    await task();
  } catch (error) {
    notice(error.message, true);
  } finally {
    busy = false;
    $("note-fields").disabled = Boolean(note?.deleted_at);
    $("restore-note").disabled = false;
  }
}

function pager(id, key, page, hasMore, changes = {}) {
  const nav = $(id);
  nav.hidden = page === 1 && !hasMore;
  nav.replaceChildren();
  if (page > 1) nav.append(link("Previous", notesUrl({...changes, [key]:page - 1})));
  nav.append(element("span", "Page " + page));
  if (hasMore) nav.append(link("Next", notesUrl({...changes, [key]:page + 1})));
}

function emptyList(text) {
  const item = element("li", text);
  item.className = "notes-empty";
  return item;
}

function renderNotebooks(notebooks, page, hasMore) {
  const items = notebooks.map(item => {
    const row = element("li");
    row.append(link(item.title, notesUrl({notebook:item.id,note:null,q:null,page:null,trash:null}), item.id === notebook?.id));
    return row;
  });
  $("notebooks").replaceChildren(...(items.length ? items : [emptyList("No notebooks yet.")]));
  pager("notebook-pages", "notebooksPage", page, hasMore, {notebook:notebook?.id ?? null});
}

async function loadCollection(id) {
  const trash = params.get("trash") === "true";
  const term = params.get("q") ?? "";
  const page = Number(params.get("page") ?? 1);
  const result = await api("list", {notebook:id, trash, q:term, page});
  const groups=await Promise.all(allNotebooks.filter(n=>n.id!==id).map(n=>api("list",{notebook:n.id,trash,q:term,page}))); 
  result.notes=[...result.notes,...groups.flatMap(g=>g.notes)].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
  result.hasMore=result.hasMore||groups.some(g=>g.hasMore);
  notebook = result.notebook;
  $("collection-title").textContent = "My notes";
  $("rename-title").value = notebook.title;
  $("note-search").value = term;
  $("create-note").hidden = trash;
  for (const [key, selected] of [["active-notes",!trash],["trash-notes",trash]]) {
    const tab = $(key);
    tab.href = notesUrl({notebook:id,trash:key === "trash-notes" ? "true" : null,note:null,page:null});
    if (selected) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  const items = result.notes.map(item => {
    const row = element("li");
    const itemLink = link(item.title, notesUrl({notebook:null,note:item.id}), item.id === note?.id);
    itemLink.append(element("small", dateFormat.format(new Date(item.updated_at))));
    row.append(itemLink);
    return row;
  });
  $("note-list").replaceChildren(...(items.length ? items : [emptyList(term ? "No matching notes." : trash ? "Trash is empty." : "No notes in this notebook yet.")]));
  pager("note-pages", "page", page, result.hasMore, {notebook:id,note:null});
  $("collection").hidden = false;
}

function markDirty() {
  dirty = true;
  notice("Unsaved changes…");
  clearTimeout(autosaveTimer);
  autosaveTimer=setTimeout(()=>{if(busy){markDirty();return;}if(dirty && $("note-editor").checkValidity()) $("note-editor").requestSubmit();},1200);
}

function renderSections(focusId) {
  $("note-sections").replaceChildren(...draft.sections.map((section, index) => {
    const group = element("div");
    group.className = "notes-section";
    group.id = "section-" + section.id;
    const heading = element("input");
    heading.value = section.heading;
    heading.maxLength = 160;
    heading.oninput = () => { section.heading = heading.value; markDirty(); };
    const text = element("textarea");
    text.rows = 5;
    text.maxLength = 12000;
    text.value = section.text;
    text.oninput = () => { section.text = text.value; markDirty(); };
    const remove = button("Remove section", () => {
      draft.sections.splice(index, 1);
      renderSections(draft.sections[Math.min(index, draft.sections.length - 1)]?.id);
      if (!draft.sections.length) $("add-section").focus();
      markDirty();
    });
    group.append(field("Section title", heading), field("Notes", text), remove);
    return group;
  }));
  $("add-section").disabled = draft.sections.length === 20;
  if (focusId) $("section-" + focusId)?.querySelector("input")?.focus();
}

function renderTasks(focusId) {
  $("note-tasks").replaceChildren(...draft.tasks.map((task, index) => {
    const row = element("div");
    row.id = "task-" + task.id;
    row.className = "notes-task";
    const value = element("div");
    value.className = "notes-task-value";
    const done = element("input");
    done.type = "checkbox";
    done.checked = task.done;
    done.setAttribute("aria-label", "Complete item " + (index + 1));
    done.onchange = () => { task.done = done.checked; markDirty(); };
    const text = element("input");
    text.type = "text";
    text.value = task.text;
    text.maxLength = 300;
    text.required = true;
    text.setAttribute("aria-label", "Checklist item " + (index + 1));
    text.oninput = () => { task.text = text.value; markDirty(); };
    const remove = button("Remove", () => {
      draft.tasks.splice(index, 1);
      renderTasks(draft.tasks[Math.min(index, draft.tasks.length - 1)]?.id);
      if (!draft.tasks.length) $("add-task").focus();
      markDirty();
    });
    remove.setAttribute("aria-label", "Remove checklist item " + (index + 1));
    value.append(done, text);
    row.append(value, remove);
    return row;
  }));
  $("add-task").disabled = draft.tasks.length === 100;
  if (focusId) $("task-" + focusId)?.querySelector('input[type="text"]')?.focus();
}

function renderFiles() {
  const entries = files.map(file => {
    const row = element("li");
    if (file.name) {
      const download = link(file.name, "/api/account/drive/download?" + new URLSearchParams({id:file.id}));
      download.target = "_blank";
      download.rel = "noopener";
      download.setAttribute("aria-label", "Download " + file.name);
      row.append(download);
    } else {
      row.append(element("span", "Drive file unavailable"));
    }
    const remove = button("Unlink", () => {
      files = files.filter(linked => linked.id !== file.id);
      renderFiles();
      $("link-file").focus();
      markDirty();
    });
    remove.disabled = Boolean(note.deleted_at);
    remove.setAttribute("aria-label", "Unlink " + (file.name ?? "unavailable Drive file"));
    row.append(remove);
    return row;
  });
  $("linked-files").replaceChildren(...(entries.length ? entries : [emptyList("No Drive files linked.")]));
  $("link-file").disabled = files.length === 25;
}

function loadEditor(result) {
  note = result.note;
  draft = {title:note.title, ...structuredClone(note.content)};
  files = result.files;
  $("note-title").value = draft.title;
  $("editor-title").textContent = note.deleted_at ? "Note in Trash" : "Edit note";
  $("back-notebook").href = notesUrl({notebook:note.notebook_id,note:null});
  $("note-fields").disabled = busy || Boolean(note.deleted_at);
  $("restore-note").hidden = !note.deleted_at;
  $("edit-actions").hidden = Boolean(note.deleted_at);
  renderSections();
  renderTasks();
  renderFiles();
  $("editor-panel").hidden = false;
}

async function load() {
  const id = params.get("note");
  const page = Number(params.get("notebooksPage") ?? 1);
  const [library, selected] = await Promise.all([
    api("notebooks", {page}), id ? api("open", {id}) : null,
  ]);
  if (selected) loadEditor(selected);
  if(!library.notebooks.length && page===1 && !selected && !params.get("notebook")) {
    const result=await api("create-notebook",null,{id:crypto.randomUUID(),title:"Quick notes"});
    library.notebooks.push(result.notebook);
  }
  allNotebooks=[...library.notebooks];
  let more=library.hasMore, nextPage=page+1;
  while(more){const next=await api("notebooks",{page:nextPage++});allNotebooks.push(...next.notebooks);more=next.hasMore;}
  const selectedNotebook = note?.notebook_id ?? params.get("notebook") ?? allNotebooks[0]?.id;
  if (selectedNotebook) await loadCollection(selectedNotebook);
  renderNotebooks(library.notebooks, page, library.hasMore);
  $("workspace").hidden = false;
  $("quick-note").disabled = !notebook;
  if(!note) $("notes-welcome").hidden=false;
  notice("");
}

async function driveSearch(page, term) {
  const sequence = ++driveSequence;
  $("drive-status").textContent = "Searching Drive…";
  $("drive-status").dataset.error = "false";
  $("drive-results").replaceChildren();
  $("drive-prev").hidden = $("drive-next").hidden = true;
  try {
    const {hits, hasMore} = await request("/api/account/drive/search", {q:term, type:"file", page});
    if (sequence !== driveSequence) return;
    drivePage = page;
    driveTerm = term;
    $("drive-status").textContent = hits.length ? "" : "No matching Drive files.";
    const items = hits.map(file => {
      const row = element("li");
      const label = element("span", file.name);
      label.append(element("small", file.parent_name ?? "Drive root"));
      const attach = button("Link file", () => {
        files.push({id:file.id,name:file.name});
        renderFiles();
        markDirty();
        picker.close();
      });
      attach.disabled = files.some(linked => linked.id === file.id);
      attach.setAttribute("aria-label", "Link " + file.name);
      row.append(label, attach);
      return row;
    });
    $("drive-results").replaceChildren(...items);
    $("drive-prev").hidden = page === 1;
    $("drive-next").hidden = !hasMore;
  } catch (error) {
    if (sequence !== driveSequence) return;
    $("drive-status").textContent = error.message;
    $("drive-status").dataset.error = "true";
  }
}

$("create-notebook").onsubmit = event => {
  event.preventDefault();
  if (dirty) { notice("Save your note before creating another notebook.", true); return; }
  void run(async () => {
    notice("Creating notebook…");
    notebookRequestId ??= crypto.randomUUID();
    const result = await api("create-notebook", null, {id:notebookRequestId,title:$("notebook-name").value});
    location.href = notesUrl({notebook:result.notebook.id,note:null,q:null,page:null,trash:null,notebooksPage:null});
  });
};
$("rename-notebook").onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    const result = await api("rename-notebook", null, {id:notebook.id,revision:notebook.revision,title:$("rename-title").value});
    notebook = result.notebook;
    $("collection-title").textContent = notebook.title;
    $("rename-title").value = notebook.title;
    $("rename-notebook").parentElement.open = false;
    const page = Number(params.get("notebooksPage") ?? 1);
    const library = await api("notebooks", {page});
    renderNotebooks(library.notebooks, page, library.hasMore);
    notice(dirty ? "Notebook renamed. Your note has unsaved changes." : "Notebook renamed.");
  });
};
let noteRequestId;
$("create-note").onsubmit = event => {
  event.preventDefault();
  if (dirty) { notice("Save your changes before creating another note.", true); return; }
  void run(async () => {
    notice("Creating note…");
    noteRequestId ??= crypto.randomUUID();
    const {note:created} = await api("create", null, {id:noteRequestId,notebook:allNotebooks[0]?.id ?? notebook.id,template:$("note-template").value});
    location.href = notesUrl({notebook:null,note:created.id,q:null,page:null,trash:null});
  });
};
$("search-notes").onsubmit = event => {
  event.preventDefault();
  location.href = notesUrl({notebook:notebook.id,note:null,q:$("note-search").value.trim(),page:null});
};
$("note-title").oninput = () => { draft.title = $("note-title").value; markDirty(); };
$("add-section").onclick = () => {
  const id = crypto.randomUUID();
  draft.sections.push({id,heading:"",text:""});
  renderSections(id);
  markDirty();
};
$("add-task").onclick = () => {
  const id = crypto.randomUUID();
  draft.tasks.push({id,text:"",done:false});
  renderTasks(id);
  markDirty();
};
$("note-editor").onsubmit = event => {
  event.preventDefault();
  if (!note || !dirty) return;
  clearTimeout(autosaveTimer);
  void run(async () => {
    notice("Saving note…");
    const result = await api("save", null, {
      id:note.id,revision:note.revision,title:draft.title,
      content:{sections:draft.sections,tasks:draft.tasks},fileIds:files.map(file => file.id),
    });
    dirty = false;
    note = result.note;
    await loadCollection(note.notebook_id);
    notice("All changes saved.");
  });
};
$("trash-note").onclick = () => {
  if (dirty) { notice("Save your changes before moving this note to Trash.", true); return; }
  void run(async () => {
    await api("trash", null, {id:note.id,revision:note.revision});
    location.href = notesUrl({notebook:note.notebook_id,note:null,page:null});
  });
};
$("restore-note").onclick = () => run(async () => {
  await api("restore", null, {id:note.id,revision:note.revision});
  location.href = notesUrl({notebook:note.notebook_id,trash:null,page:null});
});
$("link-file").onclick = () => {
  $("drive-query").value = "";
  picker.showModal();
  void driveSearch(1, "");
};
$("search-drive").onsubmit = event => {
  event.preventDefault();
  void driveSearch(1, $("drive-query").value.trim());
};
$("drive-prev").onclick = () => { void driveSearch(drivePage - 1, driveTerm); };
$("drive-next").onclick = () => { void driveSearch(drivePage + 1, driveTerm); };
$("close-picker").onclick = () => picker.close();
picker.addEventListener("close", () => { driveSequence++; if (!$("link-file").disabled) $("link-file").focus(); });
window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = ""; }
});
$("quick-note").onclick=()=>{if(!notebook)return;$("note-template").value="blank";$("create-note").requestSubmit();};
void run(load);

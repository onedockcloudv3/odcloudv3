const $ = id => document.getElementById(id);
const selections = new Set();
const restoreRequests = new Map();
const signInUrl = "/account?next=%2Fsync";
let sourcePage = 1;
let backupPage = 1;
let setPage = 1;
let historyPage = 1;
let historySequence = 0;
let markingAlerts = false;
let setSequence = 0;
let sourceSequence = 0;
let backupSequence = 0;
let saving = false;

async function request(path, body) {
  const response = await fetch("/api/account/" + path, body === undefined ? {cache: "no-store"} : {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(body),
  });
  if (response.status === 401) {
    location.replace(signInUrl);
    throw Error("Sign in to continue.");
  }
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Backup could not complete the request.");
  return result;
}

function updateSelection() {
  $("backup-selection").textContent = selections.size + " selected";
  $("create-backup").disabled = saving || selections.size === 0;
  $("clear-selection").disabled = saving || selections.size === 0;
  for (const check of $("backup-source").querySelectorAll("input")) {
    check.checked = selections.has(check.value);
    check.disabled = saving || selections.size >= 50 && !check.checked;
  }
}

function paging(prefix, page, hasMore) {
  $(prefix + "-pages").hidden = page === 1 && !hasMore;
  $(prefix + "-page").textContent = "Page " + page;
  $(prefix + "-previous").disabled = page === 1;
  $(prefix + "-next").disabled = !hasMore;
}

async function loadSource() {
  const sequence = ++sourceSequence;
  const status = $("backup-source-status");
  status.textContent = "Loading Drive files…";
  $("source-previous").disabled = $("source-next").disabled = true;
  try {
    const {hits, hasMore} = await request("drive/search", {q: $("backup-query").value.trim(), type: "file", page: sourcePage});
    if (sequence !== sourceSequence) return;
    const rows = document.createDocumentFragment();
    for (const file of hits) {
      const row = document.createElement("li");
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.value = file.id;
      check.onchange = () => {
        if (check.checked) selections.add(file.id);
        else selections.delete(file.id);
        updateSelection();
      };
      const text = document.createElement("span");
      text.textContent = file.name;
      if (file.parent_name) {
        const folder = document.createElement("small");
        folder.textContent = file.parent_name;
        text.append(folder);
      }
      const mark=document.createElement("span");mark.className="backup-file-mark";mark.innerHTML=backupIcons.file;label.append(check,mark,text);
      row.append(label);
      rows.append(row);
    }
    $("backup-source").replaceChildren(rows);
    status.textContent = hits.length ? "" : "No matching Drive files.";
    updateSelection();
    paging("source", sourcePage, hasMore);
  } catch (error) {
    if (sequence === sourceSequence) status.textContent = error.message;
  }
}

const backupIcons={"search":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0\"/></svg>","prev":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m15 5-7 7 7 7\"/></svg>","next":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m9 5 7 7-7 7\"/></svg>","restore":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 12a9 9 0 1 1 3 7M3 4v8h8\"/></svg>","folder":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h7l2 2h9v12H3z\"/></svg>","clear":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6 6 18\"/></svg>","save":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 3h14l3 3v15H3V3z M7 3v7h10V3 M7 21v-7h10v7\"/></svg>","download":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4\"/></svg>","trash":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15\"/></svg>","device":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 4h18v13H3z M8 21h8m-4-4v4\"/></svg>","file":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14 2H5v20h14V7z M14 2v6h5 M8 13h8\"/></svg>","archive":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 4h18v5H3z M5 9v11h14V9m-9 4h4\"/></svg>","clock":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2\"/></svg>","check":"<svg class=\"backup-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m5 12 4 4L19 6\"/></svg>"};
function addBackupIcon(element,key){element.insertAdjacentHTML("afterbegin",backupIcons[key]+" ");}
function makeButton(label, onClick) {
  const control = document.createElement("button");
  control.type = "button";
  control.textContent = label;
  const key={"Save retention":"save","Recovery points":"restore","Restore to Drive":"restore","Remove backup":"trash"}[label];if(key){addBackupIcon(control,key);control.dataset.action=key;}
  control.onclick = onClick;
  return control;
}

function sizeLabel(value) {
  const bytes = Number(value);
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KiB";
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + " MiB";
  return (bytes / 1024 ** 3).toFixed(1) + " GiB";
}

function setRow(set) {
  const row = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = set.label;addBackupIcon(title,"device");
  const detail = document.createElement("small");
  detail.textContent = set.device_name + " (" + set.device_id.slice(0, 8) + ") · " +
    sizeLabel(set.bytes) + " stored · " + set.files + (set.files === 1 ? " file · " : " files · ") +
    set.versions + (set.versions === 1 ? " version" : " versions");
  const actions = document.createElement("div");
  actions.className = "backup-actions";
  const label = document.createElement("label");
  const select = document.createElement("select");
  select.id = "retention-" + set.id;
  label.htmlFor = select.id;
  label.textContent = "Older versions";addBackupIcon(label,"clock");
  select.setAttribute("aria-label", "Older versions for " + set.label + " on " + set.device_name);
  for (const [value, text] of [["", "Keep all"], ["30", "Keep for 30 days"], ["90", "Keep for 90 days"], ["365", "Keep for 365 days"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  let saved = String(set.retention_days ?? "");
  select.value = saved;
  const feedback = document.createElement("p");
  feedback.className = "backup-set-feedback";
  feedback.setAttribute("role", "status");
  const save = makeButton("Save retention", async () => {
    const value = select.value;
    if (value && !confirm("Expire older versions and recovery points after " + value + " days? The newest recovery point and the latest saved version of each file will be kept.")) return;
    save.disabled = select.disabled = true;
    feedback.textContent = "Saving retention…";
    try {
      const {retentionDays} = await request("backup/retention", {id: set.id, days: value ? Number(value) : null, confirm: Boolean(value)});
      saved = String(retentionDays ?? "");
      feedback.textContent = "Retention saved.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      select.disabled = false;
      save.disabled = select.value === saved;
    }
  });
  save.disabled = true;
  select.onchange = () => { save.disabled = select.value === saved; };
  const recover = makeButton("Recovery points", () => void openRecovery(set));
  recover.setAttribute("aria-label", "Recovery points for " + set.label + " on " + set.device_name);
  actions.append(label, select, save, recover);
  if (set.files) {
    const exportLink = document.createElement("a");
    exportLink.className = "backup-download";
    exportLink.href = "/api/account/backup/export?" + new URLSearchParams({id: set.id});
    exportLink.textContent = "Export ZIP";addBackupIcon(exportLink,"archive");
    exportLink.setAttribute("aria-label", "Export ZIP for " + set.label + " on " + set.device_name);
    actions.append(exportLink);
  }
  row.append(title, detail, actions, feedback);
  return row;
}

async function loadSets() {
  const sequence = ++setSequence;
  const status = $("backup-sets-status");
  status.textContent = "Loading backup sets…";
  $("sets-previous").disabled = $("sets-next").disabled = true;
  try {
    const {sets, hasMore} = await request("backup/sets?" + new URLSearchParams({page: setPage}));
    if (sequence !== setSequence) return;
    $("backup-sets").replaceChildren(...sets.map(setRow));
    status.textContent = sets.length ? "" : "No device backup sets yet.";
    paging("sets", setPage, hasMore);
  } catch (error) {
    if (sequence === setSequence) status.textContent = error.message;
  }
}

let recoverySet;
let recoveryRun;
let runPage = 1;
let filePage = 1;
let runLoad = 0;
let fileLoad = 0;
let restoring = false;
const recoverySelection = new Set();
const recoveryRequests = new Map();

function updateRecoveryActions() {
  const count = recoverySelection.size;
  $("restore-selected").disabled = restoring || !recoveryRun || !count;
  $("restore-selected").textContent = count ? "Restore selected (" + count + ")" : "Restore selected";addBackupIcon($("restore-selected"),"restore");
  $("restore-whole").disabled = restoring || !recoveryRun;
  for (const check of $("recovery-files").querySelectorAll("input")) {
    check.checked = recoverySelection.has(check.value);
    check.disabled = restoring || count >= 1000 && !check.checked;
  }
}

function clearRecoveryFiles() {
  recoveryRun = null;
  recoverySelection.clear();
  filePage = 1;
  fileLoad++;
  $("recovery-files").replaceChildren();
  $("recovery-files-pages").hidden = true;
  $("recovery-feedback").replaceChildren();
  updateRecoveryActions();
}

async function openRecovery(set) {
  recoverySet = set;
  runPage = 1;
  $("recovery-panel").hidden = false;
  const heading = $("recovery-heading");
  heading.textContent = "Recovery points · " + set.label + " · " + set.device_name;addBackupIcon(heading,"restore");
  heading.focus();
  await loadRecoveryRuns();
}

async function loadRecoveryRuns() {
  const sequence = ++runLoad;
  clearRecoveryFiles();
  const menu = $("recovery-run");
  const status = $("recovery-status");
  menu.disabled = true;
  menu.replaceChildren(new Option("Choose a run", ""));
  $("recovery-runs-previous").disabled = $("recovery-runs-next").disabled = true;
  status.textContent = "Loading recovery points…";
  try {
    const {snapshots, hasMore} = await request("backup/recovery-points?" + new URLSearchParams({set: recoverySet.id, page: runPage}));
    if (sequence !== runLoad) return;
    for (const run of snapshots) {
      menu.append(new Option(new Date(run.completed_at).toLocaleString() + " · " + run.file_count + " files", run.id));
    }
    paging("recovery-runs", runPage, hasMore);
    menu.disabled = !snapshots.length;
    status.textContent = snapshots.length ? "" : "No recovery points on this page. New runs from the updated Windows app will appear here.";
  } catch (error) {
    if (sequence === runLoad) status.textContent = error.message;
  }
}

async function loadRecoveryFiles() {
  const sequence = ++fileLoad;
  const id = $("recovery-run").value;
  const status = $("recovery-status");
  recoveryRun = null;
  updateRecoveryActions();
  if (!id) {
    status.textContent = "";
    return;
  }
  $("recovery-files-previous").disabled = $("recovery-files-next").disabled = true;
  status.textContent = "Loading files…";
  try {
    const {run, files, hasMore} = await request("backup/recovery-files?" + new URLSearchParams({run: id, page: filePage}));
    if (sequence !== fileLoad) return;
    recoveryRun = run.id;
    $("recovery-files").replaceChildren(...files.map(file => {
      const row = document.createElement("li");
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.value = file.id;
      check.onchange = () => {
        if (check.checked) recoverySelection.add(file.id);
        else recoverySelection.delete(file.id);
        updateRecoveryActions();
      };
      const text = document.createElement("span");
      text.textContent = file.relative_path;
      const size = document.createElement("small");
      size.textContent = sizeLabel(file.bytes);
      text.append(size);
      const mark=document.createElement("span");mark.className="backup-file-mark";mark.innerHTML=backupIcons.file;label.append(check,mark,text);
      row.append(label);
      return row;
    }));
    status.textContent = files.length ? "" : "This backup run did not contain files.";
    paging("recovery-files", filePage, hasMore);
    updateRecoveryActions();
  } catch (error) {
    if (sequence === fileLoad) status.textContent = error.message;
  }
}

async function recoverFiles(all) {
  if (!recoveryRun || restoring || !all && !recoverySelection.size) return;
  const run = recoveryRun;
  const ids = all ? [] : [...recoverySelection].sort();
  const key = JSON.stringify([run, all, ids]);
  if (!recoveryRequests.has(key)) recoveryRequests.set(key, crypto.randomUUID());
  restoring = true;
  updateRecoveryActions();
  const feedback = $("recovery-feedback");
  feedback.textContent = "Restoring to My Drive…";
  try {
    const result = await request("backup/recovery-restore", {run, all, ids, requestId: recoveryRequests.get(key)});
    recoveryRequests.delete(key);
    if (recoveryRun !== run) return;
    recoverySelection.clear();
    const link = document.createElement("a");
    link.href = "/drive?" + new URLSearchParams({folder: result.folderId});
    link.textContent = "Open " + result.name;
    feedback.replaceChildren(result.count + (result.count === 1 ? " file restored. " : " files restored. "), link);
    void loadSource();
  } catch (error) {
    if (recoveryRun === run) feedback.textContent = error.message;
  } finally {
    restoring = false;
    updateRecoveryActions();
  }
}

$("recovery-run").onchange = () => { clearRecoveryFiles(); void loadRecoveryFiles(); };
$("recovery-runs-previous").onclick = () => { if (runPage > 1) runPage--; void loadRecoveryRuns(); };
$("recovery-runs-next").onclick = () => { runPage++; void loadRecoveryRuns(); };
$("recovery-files-previous").onclick = () => { if (filePage > 1) filePage--; void loadRecoveryFiles(); };
$("recovery-files-next").onclick = () => { filePage++; void loadRecoveryFiles(); };
$("restore-selected").onclick = () => void recoverFiles(false);
$("restore-whole").onclick = () => void recoverFiles(true);

const historyTitles = {success: "Backup succeeded", failed: "Backup failed", missed: "Schedule missed", disconnected: "Backup drive disconnected"};
const historyHelp = {
  failed: "Open the Backup tab on this PC for the error details.",
  missed: "The backup did not start within 15 minutes of its scheduled time.",
  disconnected: "Reconnect the original folder or external drive on this PC.",
};

const historyIcons={"success":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/></svg>","missed":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","failed":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v6m0 4h.01\"/></svg>","disconnected":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m3 3 18 18M8 8l-3 3a5 5 0 0 0 7 7l2-2m-4-8 2-2a5 5 0 0 1 7 7l-1 1\"/></svg>"};
function historyRow(event) {
  const row = document.createElement("li");
  row.dataset.kind=event.kind;
  const marker=document.createElement("span");marker.className="backup-event-icon";marker.innerHTML=historyIcons[event.kind]||historyIcons.failed;row.append(marker);
  if (event.unread) row.dataset.unread = "";
  const title = document.createElement("strong");
  title.textContent = historyTitles[event.kind] + " · " + event.label + (event.unread ? " · New alert" : "");
  const detail = document.createElement("small");
  detail.textContent = event.device_name + " (" + event.device_id.slice(0,8) + ") · " +
    new Date(event.occurred_at).toLocaleString() +
    (event.kind === "success" ? " · " + event.files_checked + " files checked" : "");
  const content=document.createElement("div");content.className="backup-event-content";content.append(title, detail);row.append(content);
  if (historyHelp[event.kind]) {
    const message = document.createElement("small");
    message.textContent = historyHelp[event.kind];
    content.append(message);
  }
  return row;
}

async function loadHistory() {
  const sequence = ++historySequence;
  const status = $("backup-history-status");
  try {
    const {events, hasMore, unread} = await request("backup/history?" + new URLSearchParams({page: historyPage}));
    if (sequence !== historySequence) return;
    $("backup-history").replaceChildren(...events.map(historyRow));
    const count = unread === 1 ? "1 unread alert" : unread + " unread alerts";
    if ($("backup-alert-count").textContent !== count) $("backup-alert-count").textContent = count;
    $("backup-alerts-read").disabled = markingAlerts || !unread;
    status.textContent = events.length ? "" : "No backup activity yet.";
    paging("history", historyPage, hasMore);
  } catch (error) {
    if (sequence === historySequence) status.textContent = error.message;
  }
}

$("history-previous").onclick = () => { if (historyPage > 1) historyPage--; void loadHistory(); };
$("history-next").onclick = () => { historyPage++; void loadHistory(); };
$("backup-alerts-read").onclick = async () => {
  markingAlerts = true;
  const button = $("backup-alerts-read");
  button.disabled = true;
  try {
    await request("backup/read-alerts", {});
    markingAlerts = false;
    await loadHistory();
  } catch (error) {
    $("backup-history-status").textContent = error.message;
    button.disabled = false;
  } finally {
    markingAlerts = false;
  }
};

function backupRow(backup) {
  const row = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = backup.name;addBackupIcon(title,"archive");
  const detail = document.createElement("small");
  detail.textContent = new Date(backup.created_at).toLocaleString() + " · " + sizeLabel(backup.bytes);
  const actions = document.createElement("div");
  actions.className = "backup-actions";
  const download = document.createElement("a");
  download.className = "backup-download";
  download.href = "/api/account/backup/download?" + new URLSearchParams({id: backup.id});
  download.textContent = "Download";addBackupIcon(download,"download");
  const restore = makeButton("Restore to Drive", async () => {
    if (!restoreRequests.has(backup.id)) restoreRequests.set(backup.id, crypto.randomUUID());
    restore.disabled = remove.disabled = true;
    try {
      const result = await request("backup/restore", {id: backup.id, requestId: restoreRequests.get(backup.id)});
      $("backup-feedback").textContent = result.name + " restored to My Drive.";
      restoreRequests.delete(backup.id);
      await loadSource();
    } catch (error) {
      $("backup-feedback").textContent = error.message;
    } finally {
      restore.disabled = remove.disabled = false;
    }
  });
  const remove = makeButton("Remove backup", async () => {
    if (!confirm("Remove this saved backup? Any Drive copies will remain.")) return;
    restore.disabled = remove.disabled = true;
    try {
      await request("backup/remove", {id: backup.id, confirm: true});
      restoreRequests.delete(backup.id);
      $("backup-feedback").textContent = "Backup removed.";
      backupPage = 1;
      await Promise.all([loadBackups(), loadSets()]);
    } catch (error) {
      $("backup-feedback").textContent = error.message;
    } finally {
      restore.disabled = remove.disabled = false;
    }
  });
  if (backup.device_id) {
    const source = document.createElement("span");
    source.textContent = backup.device_name + " (" + backup.device_id.slice(0, 8) + ") · " + backup.folder_label + " / " + backup.relative_path;
    detail.append(document.createElement("br"), source);
  }
  download.setAttribute("aria-label", "Download backup of " + backup.name);
  restore.setAttribute("aria-label", "Restore " + backup.name + " to Drive");
  remove.setAttribute("aria-label", "Remove backup of " + backup.name);
  actions.append(download, restore, remove);
  row.append(title, detail, actions);
  return row;
}

async function loadBackups() {
  const sequence = ++backupSequence;
  const status = $("backup-list-status");
  status.textContent = "Loading backups…";
  $("backup-previous").disabled = $("backup-next").disabled = true;
  try {
    const {backups, hasMore} = await request("backup/list?" + new URLSearchParams({page: backupPage}));
    if (sequence !== backupSequence) return;
    $("backup-list").replaceChildren(...backups.map(backupRow));
    status.textContent = backups.length ? "" : "No saved backups yet.";
    paging("backup", backupPage, hasMore);
  } catch (error) {
    if (sequence === backupSequence) status.textContent = error.message;
  }
}

$("backup-search").onsubmit = event => {
  event.preventDefault();
  sourcePage = 1;
  void loadSource();
};
$("source-previous").onclick = () => { sourcePage--; void loadSource(); };
$("source-next").onclick = () => { sourcePage++; void loadSource(); };
$("sets-previous").onclick = () => { setPage--; void loadSets(); };
$("sets-next").onclick = () => { setPage++; void loadSets(); };
$("backup-previous").onclick = () => { backupPage--; void loadBackups(); };
$("backup-next").onclick = () => { backupPage++; void loadBackups(); };
$("clear-selection").onclick = () => {
  selections.clear();
  updateSelection();
};
$("create-backup").onclick = async () => {
  if (saving || !selections.size) return;
  saving = true;
  updateSelection();
  const feedback = $("backup-feedback");
  feedback.textContent = "Saving backups…";
  const panel=document.createElement("dialog");panel.className="upload-modal";panel.setAttribute("aria-label","Backup progress");const head=document.createElement("div");head.className="upload-progress-heading";const title=document.createElement("h2");title.textContent="Saving backups";const toggle=makeButton("Minimise",()=>{panel.classList.toggle("upload-minimised");toggle.textContent=panel.classList.contains("upload-minimised")?"Expand":"Minimise";});head.append(title,toggle);const progress=document.createElement("progress");progress.setAttribute("aria-label","Backup in progress");const detail=document.createElement("p");detail.textContent=selections.size+" selected files";panel.append(head,progress,detail);document.body.append(panel);panel.show();
  try {
    const {count, alreadySaved} = await request("backup/create", {ids: [...selections]});
    feedback.textContent = count + (count === 1 ? " backup saved." : " backups saved.") +
      (alreadySaved ? " " + alreadySaved + " already saved." : "");
    title.textContent="Backup complete";detail.textContent=feedback.textContent;progress.max=1;progress.value=1;setTimeout(()=>panel.remove(),2200);
    selections.clear();
    backupPage = 1;
    await loadBackups();
  } catch (error) {
    feedback.textContent = error.message;title.textContent="Backup failed";detail.textContent=error.message;progress.remove();panel.classList.remove("upload-minimised");toggle.textContent="Close";toggle.onclick=()=>panel.remove();
  } finally {
    saving = false;
    updateSelection();
  }
};

try {
  const response = await fetch("/api/account/session", {cache: "no-store"});
  if (response.status === 401) {
    const link = document.createElement("a");
    link.href = signInUrl;
    link.textContent = "Sign in to use OneDock Backup";
    $("backup-session").replaceChildren(link);
  } else {
    if (!response.ok) throw Error("Could not connect to OneDock.");
    $("backup-session").textContent = "";
    $("backup-workspace").hidden = false;
    void loadSource();
    void loadBackups();
    void loadSets();
    void loadHistory();
    setInterval(() => { if (!document.hidden && !markingAlerts) void loadHistory(); }, 30_000);
  }
} catch (error) {
  $("backup-session").textContent = error.message;
}

async function loadSyncDevices(){const status=$("sync-status"),list=$("sync-list");status.textContent="Loading devices…";try{const {devices}=await request("sync-devices",{});list.replaceChildren();for(const d of devices){const row=document.createElement("li"),label=document.createElement("p");label.textContent=d.name+" · "+(d.revoked_at?"Disconnected":d.last_seen_at?"Last seen "+new Date(d.last_seen_at).toLocaleString():"Awaiting connection");row.append(label);if(!d.revoked_at){const b=document.createElement("button");b.type="button";b.textContent="Disconnect device";b.onclick=async()=>{if(!confirm("Disconnect this device? Local files and saved backups are retained."))return;b.disabled=true;try{await request("sync-revoke",{id:d.id});await loadSyncDevices();}catch(e){status.textContent=e.message;b.disabled=false;}};row.append(b);}list.append(row);}status.textContent=devices.filter(d=>!d.revoked_at).length+" connected device registrations";}catch(e){status.textContent=e.message;}}
$("sync-refresh").onclick=loadSyncDevices;void loadSyncDevices();

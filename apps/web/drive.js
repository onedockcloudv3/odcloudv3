import {writeMusicId3} from "./music-id3.js";
import {musicBrainz,metadataFilename} from "./music-metadata.js";
import {renderAudius} from "./audius.js?v=flow-actions-readable-20261221";
import {folderTree} from "./drive-folder-tree.js";
import {filePreview} from "./drive-preview.js?v=pdfrender95";
import {playlistManager} from "./drive-playlists.js";
import {videoPlayer} from "./drive-video.js?v=fullscreen261";
import {musicPlayer} from "./drive-audio.js?v=sonaar-player-1";
import {bindUploadQueue} from "./drive-uploads.js?v=taskbar108";
import {uploadBinary, uploadResumable} from "./upload-transfer.js?v=uploadfix1";
import {versionHistory} from "./drive-versions.js";

let params;
let page;
let trashView;
let musicView;
let videosView;
let photosView;
let mediaView;
let parentId;
let signInUrl;
let filePage;
let viewRevision = 0;


function readDriveLocation() {
  params = new URLSearchParams(location.search);
  if(location.pathname==="/music")params.set("view","music");
  if(location.pathname==="/videos")params.set("view","videos");
  if(location.pathname==="/radio")params.set("view","music");
  page = Number(params.get("page") ?? 1);
  trashView = params.get("view") === "trash";
  musicView = params.get("view") === "music";
  videosView = params.get("view") === "videos";
  photosView = params.get("view") === "photos";
  mediaView = musicView || videosView || photosView;
  document.body.classList.toggle("media-workspace",["/drive","/music","/videos","/radio"].includes(location.pathname));
  parentId = mediaView ? null : params.get("folder");
  signInUrl = mediaView ? "/account?" + new URLSearchParams({next: params.get("view")}) : "/account";
  filePage = Math.max(1, Math.floor(Number(params.get("filesPage")) || 1));
}

const heading = document.querySelector("#drive-browser h1");
const message = document.querySelector("#message");
const folders = document.querySelector("#folders");
const newButton = document.querySelector("#new");
const dialog = document.querySelector("#folder-dialog");
const form = dialog.querySelector("form");
let editing = null;
let removing = false;

function driveLink(folder, page = 1) {
  const query = new URLSearchParams();
  if (folder) query.set("folder", folder);
  if (page > 1) query.set("page", page);
  return query.size ? "/drive?" + query : "/drive";
}

async function request(action, fields) {
  const response = await fetch("/api/account/drive/" + action, fields && {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(fields),
  });
  if (response.status === 401) {
    location.replace(signInUrl);
    throw new Error("Sign in to continue.");
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  if(fields||action.startsWith("musicbrainz"))document.dispatchEvent(new Event("zunko-usage-changed"));
  return data;
}

function icon(kind) {
  const paths={folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>',file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
  Object.assign(paths,{image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 5 5 3-3 4 4"/>',audio:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',video:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4z"/>',document:'<path d="M14 2H5v20h14V7z M14 2v6h5 M8 13h8 M8 17h6"/>',sheet:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 9v12"/>',slides:'<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M12 17v4m-4 0h8M7 12l4-4 3 3 3-2"/>',archive:'<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v13h14V8M10 12h4"/>',playlist:'<path d="M3 6h14M3 12h14M3 18h8m5-3 5 3-5 3z"/>',share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-3m-6 7 6 3"/>',versions:'<path d="M3 12a9 9 0 1 1 3 7M3 4v8h8m1-5v5l4 2"/>',rename:'<path d="m4 16-1 5 5-1L21 7l-5-5zM13 5l5 5"/>',move:'<path d="M3 6h7l2 2h9v12H3zM8 14h8m-3-3 3 3-3 3"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',star:'<path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',details:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M14 3v18M6 8h5M6 12h5"/>',add:'<path d="M3 6h7l2 2h9v12H3zM12 11v6m-3-3h6"/>'});
  const element=document.createElementNS("http://www.w3.org/2000/svg","svg");
  element.setAttribute("class","zunko-nav-svg drive-lucide");element.setAttribute("viewBox","0 0 24 24");element.setAttribute("aria-hidden","true");element.innerHTML=paths[kind]||paths.file;return element;
}

function actionMenu(name, ...buttons) {
  const menu = document.createElement("details");
  menu.className = "action-menu";
  menu.setAttribute("name", "drive-item-actions");
  const summary = document.createElement("summary");
  summary.append(icon("more"));
  summary.setAttribute("aria-label", "Actions for " + name);
  const items = document.createElement("div");
  items.className = "menu-content";
  items.append(...buttons);
  items.addEventListener("click", () => {menu.open = false;});
  menu.append(summary, items);
  return menu;
}

document.addEventListener("click", event => {
  for (const menu of document.querySelectorAll(".action-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = document.querySelector(".action-menu[open]");
  if (menu) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});

function openFolderForm(folder = null, remove = false) {
  editing = folder;
  removing = remove;
  const input = form.elements.name;
  const confirmation = document.querySelector("#folder-confirmation");
  const submit = form.querySelector("button");
  dialog.querySelector("h2").textContent = remove ? "Delete folder" : folder ? "Rename folder" : "New folder";
  input.closest("label").hidden = remove;
  input.disabled = remove;
  input.value = folder?.name ?? "";
  confirmation.hidden = !remove;
  confirmation.textContent = remove ? "Delete “" + folder.name + "”? If this folder is not empty, you will be asked to confirm moving its files to Trash." : "";
  submit.textContent = remove ? "Delete folder" : "Save folder";
  submit.classList.toggle("danger-action", remove);
  form.dataset.confirmed = "false";
  document.querySelector("#cancel").autofocus = remove;
  dialog.querySelector("#form-error").textContent = "";
  dialog.showModal();
  if (!remove) input.select();
}

async function loadFolders() {
  const revision = viewRevision;
  const result = await request("folders?" + (mediaView ? "" : params));
  if (revision !== viewRevision) return null;
  message.textContent = "";
  heading.textContent = trashView ? "Trash" : musicView ? "OneDock Music" : videosView ? "OneDock Videos" : photosView ? "OneDock Photos" : result.folder?.name ?? "My Drive";
  const nav = document.querySelector("#breadcrumbs");
  const trail = [{id: null, name: "OneDock Drive"}, ...result.breadcrumbs];
  nav.replaceChildren(...trail.map((item, index) => {
    const current = index === trail.length - 1;
    const crumb = document.createElement(current ? "span" : "a");
    crumb.textContent = item.name;
    if (current) crumb.setAttribute("aria-current", "location");
    else {
      crumb.href = driveLink(item.id);
      bindFileDestination(crumb, item.id);
    }
    return crumb;
  }));
  nav.hidden = trashView || mediaView || !result.folder;
  const inDrive = !trashView && !mediaView;
  if (inDrive && result.folder) document.querySelector("#drive-nav").removeAttribute("aria-current");
  sidebarFolders.showPath(inDrive ? result.breadcrumbs : [], inDrive);

  folders.replaceChildren();
  for (const folder of result.folders) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    row.className = "folder-card";
    bindFileDestination(row, folder.id);
    link.className = "folder-link";
    const title = document.createElement("span");
    title.textContent = folder.name;
    const folderMark = document.createElement("span");
    folderMark.className = "folder-icon";
    folderMark.append(icon("folder"));
    link.append(folderMark, title);
    link.href = driveLink(folder.id);
    const rename = document.createElement("button");
    rename.textContent = "Rename";
    rename.setAttribute("aria-label", "Rename " + folder.name);
    rename.addEventListener("click", () => openFolderForm(folder));
    const remove = document.createElement("button");
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", "Delete folder " + folder.name);
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await request("delete-folder", {id: folder.id, confirmed: true});
        await loadFolders();
        await loadFiles();
        fileMessage.dataset.error = "false";
        fileMessage.textContent = "Folder removed. Its files have been moved to Trash.";
      } catch (error) {
        fileMessage.dataset.error = "true";
        fileMessage.textContent = error.message;
      } finally { remove.disabled = false; }
    });
    row.append(link, actionMenu(folder.name, rename, moveButton("folder", folder), remove));
    folders.append(row);
  }
  document.querySelector("#empty").hidden = result.folders.length > 0 || page !== 1;
  const pagination = document.querySelector("#folder-pages");
  pagination.hidden = page === 1 && !result.hasMore;
  const previous = document.querySelector("#previous");
  previous.hidden = page === 1;
  if (page > 1) previous.href = driveLink(parentId, page - 1);
  const next = document.querySelector("#next");
  next.hidden = !result.hasMore;
  if (result.hasMore) next.href = driveLink(parentId, page + 1);
  newButton.hidden = trashView || mediaView;
  document.querySelector("#folder-section").hidden = trashView || mediaView;
  return result;
}

newButton.addEventListener("click", () => openFolderForm());
document.querySelector("#cancel").addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", event => {
  if (form.querySelector("button").disabled) event.preventDefault();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const controls = [...form.elements].filter(control => !control.disabled);
  const name = form.elements.name.value;
  for (const control of controls) control.disabled = true;
  let deletedCount = 0;
  try {
    if (removing) {
      const result = await request("delete-folder", {id: editing.id, confirmed: form.dataset.confirmed === "true"});
      deletedCount = result.count || 0;
    }
    else if (editing) await request("rename", {id: editing.id, name});
    else await request("create", {parentId, name});
    dialog.close();
  } catch (error) {
    if (removing && /Folder is not empty/.test(error.message)) {
      form.dataset.confirmed = "true";
      document.querySelector("#folder-confirmation").textContent = "This folder is not empty. All files inside it and its subfolders will be moved to Trash. The folder structure will be removed; restored files return to My Drive.";
      form.querySelector("button").textContent = "Move files to Trash";
    } else dialog.querySelector("#form-error").textContent = error.message;
    return;
  } finally {
    for (const control of controls) control.disabled = false;
  }
  sidebarFolders.refresh();
  try {
    await loadFolders();
    message.dataset.error = "false";
    message.textContent = removing ? "Folder deleted. " + deletedCount + " file(s) moved to Trash." : editing ? "Folder renamed." : "Folder created.";
    heading.focus();
  } catch (error) {
    message.dataset.error = "true";
    message.textContent = error.message;
  }
});

const uploadForm = document.querySelector("#upload-form");
const fileMessage = document.querySelector("#file-message");
const fileHeading = document.querySelector("#files-heading");
const fileCount = document.querySelector("#file-count");
const pageHeading = heading.closest(".page-heading");
const dropzone = document.querySelector("#upload-dropzone");
const fileDialog = document.querySelector("#file-dialog");
const fileForm = fileDialog.querySelector("form");
const fileName = fileForm.elements.name;
const fileActionError = document.querySelector("#file-action-error");
const fileActions = {
  "rename-file": {label: "Rename", heading: "Rename file", success: "File renamed."},
  "trash-file": {label: "Move to Trash", heading: "Move file to Trash", success: "File moved to Trash."},
  "restore-file": {label: "Restore", heading: "Restore file", success: "File restored to its original folder."},
};
let fileSelection;

function formatBytes(value) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
  const bytes = Number(value);
  const index = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(bytes / 1024 ** index) + " " + units[index];
}

async function loadUsage() {
  const {used_bytes: used, limit_bytes: limit} = await request("usage");
  document.querySelector("#quota-text").textContent = formatBytes(used) + " of " + formatBytes(limit) + " used";
  document.querySelector("#quota-meter").value = Number(limit) ? Math.min(100, 100 * Number(used) / Number(limit)) : 100;
  document.querySelector("#usage").hidden = false;
}

function openFileAction(action, file) {
  fileSelection = {action, file};
  const details = fileActions[action];
  const rename = action === "rename-file";
  document.querySelector("#file-dialog-title").textContent = details.heading;
  document.querySelector("#file-dialog-description").textContent = rename ? "" : file.name;
  fileName.closest("label").hidden = !rename;
  fileName.disabled = !rename;
  fileName.value = file.name;
  fileActionError.textContent = "";
  fileForm.querySelector("[type=submit], button:not([type])").textContent = details.label;
  fileDialog.showModal();
  if (rename) fileName.select();
}

function fileButton(action, file) {
  const button = document.createElement("button");
  button.textContent = fileActions[action].label;
  button.setAttribute("aria-label", button.textContent + " " + file.name);
  button.addEventListener("click", async () => {
    if(action !== "trash-file") return openFileAction(action,file);
    button.disabled=true;
    try {
      await request(action,{id:file.id});
      player.removeTracks([file.id]);
      await loadFiles();
      fileMessage.dataset.error="false";
      fileMessage.textContent="File moved to Trash.";
    } catch(error) {
      fileMessage.dataset.error="true";
      fileMessage.textContent=error.message;
    } finally {button.disabled=false;}
  });
  return button;
}

document.querySelector("#cancel-file-action").addEventListener("click", () => fileDialog.close());
fileDialog.addEventListener("cancel", event => {
  if (fileForm.querySelector("button").disabled) event.preventDefault();
});
fileForm.addEventListener("submit", async event => {
  event.preventDefault();
  const {action, file} = fileSelection;
  const body = {id: file.id, name: fileName.value};
  const buttons = [...fileForm.querySelectorAll("button")];
  for (const button of buttons) button.disabled = true;
  fileName.disabled = true;
  fileActionError.textContent = "";
  try {
    await request(action, body);
    if (action === "trash-file") player.removeTracks([file.id]);
  } catch (error) {
    fileActionError.textContent = error.message;
    return;
  } finally {
    for (const button of buttons) button.disabled = false;
    fileName.disabled = action !== "rename-file";
  }
  fileDialog.close();
  fileHeading.focus();
  try {
    await loadFiles();
    fileMessage.dataset.error = "false";
    fileMessage.textContent = fileActions[action].success;
  } catch {
    fileMessage.dataset.error = "false";
    fileMessage.textContent = fileActions[action].success + " Refresh to reload the list.";
  }
});

function fileLink(page) {
  const search = new URLSearchParams(params);
  search.set("filesPage", page);
  return "/drive?" + search;
}

const shareDialog = document.querySelector("#share-dialog");
const shareStatus = document.querySelector("#share-status");
const shareResult = document.querySelector("#share-result");
const shareUrl = document.querySelector("#share-url");
const createShare = document.querySelector("#create-share");
const revokeShare = document.querySelector("#revoke-share");
const closeShare = document.querySelector("#close-share");
const copyShare = document.querySelector("#copy-share");
let sharedFile;

function updateShareControls(active) {
  createShare.textContent = active ? "Replace link" : "Create link";
  revokeShare.hidden = !active;
}

function shareButton(file) {
  const button = document.createElement("button");
  button.textContent = file.shared ? "Manage link" : "Share";
  button.setAttribute("aria-label", button.textContent + " for " + file.name);
  button.addEventListener("click", () => {
    sharedFile = file;
    document.querySelector("#share-file-name").textContent = file.name;
    shareStatus.textContent = file.shared ? "Replacing the link will revoke the previous one." : "";
    shareStatus.dataset.error = "false";
    shareResult.hidden = true;
    shareUrl.value = "";
    updateShareControls(file.shared);
    shareDialog.showModal();
  });
  return button;
}

async function changeShare(action) {
  for (const button of shareDialog.querySelectorAll("button")) button.disabled = true;
  shareStatus.textContent = "";
  shareStatus.dataset.error = "false";
  try {
    const {url, expiresAt} = await request(action, {id: sharedFile.id});
    shareUrl.value = url ?? "";
    shareResult.hidden = !url;
    updateShareControls(Boolean(url));
    shareStatus.textContent = url
      ? "Link expires " + new Date(expiresAt).toLocaleString() + "."
      : "Link revoked.";
    await loadFiles().catch(() => {});
    if (url) shareUrl.select();
  } catch (error) {
    shareStatus.dataset.error = "true";
    shareStatus.textContent = error.message;
  } finally {
    for (const button of shareDialog.querySelectorAll("button")) button.disabled = false;
  }
}

createShare.addEventListener("click", () => changeShare("share"));
revokeShare.addEventListener("click", () => changeShare("revoke-share"));
closeShare.addEventListener("click", () => shareDialog.close());
shareDialog.addEventListener("cancel", event => {
  if (closeShare.disabled) event.preventDefault();
});
shareDialog.addEventListener("close", () => {
  shareUrl.value = "";
  fileHeading.focus();
});
copyShare.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    shareStatus.textContent = "Link copied.";
  } catch {
    shareUrl.select();
    shareStatus.textContent = "Copy the selected link.";
  }
});

function downloadLink(file, versionId) {
  const link = document.createElement("a");
  const query = new URLSearchParams({id: file.id});
  if (versionId) query.set("version", versionId);
  link.href = "/api/account/drive/download?" + query;
  link.textContent = "Download";
  link.setAttribute("aria-label", "Download " + file.name);
  return link;
}

const fileList = document.querySelector("#files");
const viewControls = document.querySelector(".view-controls");
const layoutButtons = [...viewControls.querySelectorAll("[data-layout]")];
let videoPreviews;
const layoutKey = "zunko-drive-file-layout";
let preferredLayout;

const deleteTrash = document.querySelector("#delete-trash");
const emptyTrashDialog = document.querySelector("#empty-trash-dialog");
const confirmEmptyTrash = document.querySelector("#confirm-empty-trash");
const cancelEmptyTrash = document.querySelector("#cancel-empty-trash");
const emptyTrashStatus = document.querySelector("#empty-trash-status");
deleteTrash.addEventListener("click", () => {
  emptyTrashStatus.textContent = "";
  emptyTrashDialog.showModal();
});
cancelEmptyTrash.addEventListener("click", () => emptyTrashDialog.close());
emptyTrashDialog.addEventListener("cancel", event => {
  if (confirmEmptyTrash.disabled) event.preventDefault();
});
emptyTrashDialog.querySelector("form").addEventListener("submit", async event => {
  event.preventDefault();
  const revision = viewRevision;
  confirmEmptyTrash.disabled = cancelEmptyTrash.disabled = true;
  emptyTrashStatus.textContent = "";
  try {
    const {count} = await request("empty-trash", {confirm: true});
    emptyTrashDialog.close();
    if (revision !== viewRevision) return;
    history.replaceState(null, "", "/drive?view=trash");
    await showDriveView(true);
    fileMessage.textContent = count === 1 ? "1 file permanently deleted." : count + " files permanently deleted.";
    fileHeading.focus();
  } catch (error) {
    emptyTrashStatus.textContent = error.message;
  } finally {
    confirmEmptyTrash.disabled = cancelEmptyTrash.disabled = false;
  }
});

function setFileLayout(layout) {
  fileList.dataset.layout = layout === "list" ? "list" : "grid";
  loadVisiblePreviews();
  for (const button of layoutButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.layout === fileList.dataset.layout));
  }
}

try {
  preferredLayout = localStorage.getItem(layoutKey);
} catch {
  preferredLayout = "list";
}
function saveFileLayout(layout) {
  preferredLayout = layout;
  if (!trashView) setFileLayout(layout);
  try {
    localStorage.setItem(layoutKey, layout);
  } catch {
    // The current layout still works when browser storage is unavailable.
  }
}

for (const button of layoutButtons) {
  button.addEventListener("click", () => saveFileLayout(button.dataset.layout));
}

const driveSettings = document.querySelector("#drive-settings-dialog");
const driveSettingsForm = driveSettings.querySelector("form");
const retention = driveSettingsForm.elements.retention;
const retentionStatus = document.querySelector("#retention-status");
const closeSettings = document.querySelector("#close-drive-settings");
const saveSettings = driveSettingsForm.querySelector('[type="submit"]');
let settingsOpen = 0;
let savedRetention;

document.querySelector("#open-drive-settings").addEventListener("click", async () => {
  const revision = ++settingsOpen;
  driveSettingsForm.elements.officeOpening.value = officeOpening();
  driveSettingsForm.elements.layout.value = preferredLayout === "list" ? "list" : "grid";
  retention.disabled = true;
  retention.value = "";
  retentionStatus.textContent = "Loading Trash settings…";
  retentionStatus.dataset.error = "false";
  driveSettings.showModal();
  try {
    const settings = await request("settings");
    if (revision !== settingsOpen || !driveSettings.open) return;
    savedRetention = settings.trashRetentionDays;
    retention.value = savedRetention ?? "";
    retention.disabled = !settings.filesEnabled;
    retentionStatus.textContent = settings.filesEnabled
      ? "A retention period also applies to files already in Trash."
      : "Trash retention is available when Drive storage is enabled.";
  } catch (error) {
    if (revision !== settingsOpen || !driveSettings.open) return;
    retentionStatus.dataset.error = "true";
    retentionStatus.textContent = error.message;
  }
});

closeSettings.addEventListener("click", () => driveSettings.close());
driveSettings.addEventListener("cancel", event => {
  if (saveSettings.disabled) event.preventDefault();
});
driveSettingsForm.addEventListener("submit", async event => {
  event.preventDefault();
  const days = retention.value ? Number(retention.value) : null;
  const changed = !retention.disabled && days !== savedRetention;
  if (changed && days && !window.confirm("Files already in Trash for " + days + " days or more will be permanently deleted. Enable automatic deletion?")) return;
  saveSettings.disabled = closeSettings.disabled = true;
  try {
    if (changed) await request("settings", {trashRetentionDays: days});
    saveFileLayout(driveSettingsForm.elements.layout.value);
    try{localStorage.setItem("zunko-office-opening",driveSettingsForm.elements.officeOpening.value);}catch{}
    driveSettings.close();
    message.textContent = "Drive settings saved.";
    message.dataset.error = "false";
  } catch (error) {
    retentionStatus.textContent = error.message;
    retentionStatus.dataset.error = "true";
  } finally {
    saveSettings.disabled = closeSettings.disabled = false;
  }
});

const sortControl = document.querySelector("#file-sort");
const videoTools=document.createElement("div");videoTools.className="video-browse-tools";const videoSearch=document.createElement("input");videoSearch.type="search";videoSearch.placeholder="Search videos";videoSearch.maxLength=200;videoSearch.setAttribute("aria-label","Search videos");const videoFilter=document.createElement("select");videoFilter.setAttribute("aria-label","Video collection");for(const [v,l] of [["all","All videos"],["starred","Favourites"],["recent","Recently accessed"]])videoFilter.add(new Option(l,v));videoTools.append(videoSearch,videoFilter);sortControl.parentElement.after(videoTools);videoTools.hidden=!videosView;let videoSearchTimer;let fileLoadSequence=0;function refreshVideoBrowse(){if(!videosView)return;filePage=1;params.set("filesPage","1");if(videoSearch.value.trim())params.set("videoQuery",videoSearch.value.trim());else params.delete("videoQuery");if(videoFilter.value!=="all")params.set("videoCollection",videoFilter.value);else params.delete("videoCollection");history.replaceState(null,"","/drive?"+params);void loadFiles().catch(e=>{fileMessage.textContent=e.message;});}videoSearch.addEventListener("input",()=>{clearTimeout(videoSearchTimer);videoSearchTimer=setTimeout(refreshVideoBrowse,250);});videoFilter.addEventListener("change",refreshVideoBrowse);

function paintSortHeaders(){for(const b of document.querySelectorAll("[data-sort-pair]")){const pair=b.dataset.sortPair.split(",");const active=pair.includes(sortControl.value);b.dataset.direction=active?(sortControl.value==="newest"||sortControl.value.endsWith("-desc")?"descending":"ascending"):"";b.setAttribute("aria-label",b.textContent+(active?", "+b.dataset.direction:"")+", change sort");}}
for(const b of document.querySelectorAll("[data-sort-pair]"))b.onclick=()=>{const [first,second]=b.dataset.sortPair.split(",");sortControl.value=sortControl.value===first?second:first;paintSortHeaders();sortControl.dispatchEvent(new Event("change"));};
sortControl.addEventListener("change", () => {paintSortHeaders();
  const nextParams = new URLSearchParams(params);
  nextParams.delete("filesPage");
  if (sortControl.value) nextParams.set("sort", sortControl.value);
  else nextParams.delete("sort");
  navigateDrive(nextParams.size ? "/drive?" + nextParams : "/drive");
});

const bulkDialog = document.querySelector("#bulk-dialog");
const bulkButton = document.querySelector("#bulk-action");
const bulkMove = document.querySelector("#bulk-move");
const bulkCopy=document.createElement("button");bulkCopy.type="button";bulkCopy.textContent="Copy selected";bulkCopy.hidden=true;bulkCopy.disabled=true;bulkMove.after(bulkCopy);
const selectFiles = document.querySelector("#select-files");
const selectionCount = document.querySelector("#selection-count");
const confirmBulk = document.querySelector("#confirm-bulk");
const cancelBulk = document.querySelector("#cancel-bulk");
const bulkError = document.querySelector("#bulk-error");
const selections = new Map();

function selectedIds() {
  return [...selections].filter(([, box]) => box.checked).map(([id]) => id);
}

const driveDragType = "application/x-zunko-drive-files";
let draggedFiles = [];
let dropTarget;
let dropping = false;

function highlightDestination(target) {
  dropTarget?.removeAttribute("data-file-drop");
  dropTarget = target;
  if (target) target.dataset.fileDrop = "true";
}

function bindFileDestination(element, parentId) {
  const accepts = event => !trashView && !dropping && draggedFiles.length > 0 &&
    event.dataTransfer?.types.includes(driveDragType);
  element.addEventListener("dragover", event => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    highlightDestination(element);
  });
  element.addEventListener("dragleave", event => {
    if (dropTarget === element && !element.contains(event.relatedTarget)) highlightDestination(null);
  });
  element.addEventListener("drop", async event => {
    if (!accepts(event)) return;
    event.preventDefault();
    const ids = draggedFiles;
    const revision = viewRevision;
    draggedFiles = [];
    dropping = true;
    highlightDestination(null);
    fileMessage.dataset.error = "false";
    fileMessage.textContent = "Moving files…";
    try {
      const {count} = await request("move-files", {ids, parentId});
      if (revision !== viewRevision) return;
      const message = count === 1 ? "File moved." : count + " files moved.";
      try {
        await loadFiles();
        if (revision === viewRevision) fileMessage.textContent = message;
      } catch {
        if (revision === viewRevision) fileMessage.textContent = message + " Refresh to reload the list.";
      }
    } catch (error) {
      if (revision !== viewRevision) return;
      fileMessage.dataset.error = "true";
      fileMessage.textContent = error.message;
    } finally {
      dropping = false;
    }
  });
}

function makeFileDraggable(row, file) {
  row.draggable = true;
  row.addEventListener("dragstart", event => {
    const target = event.target;
    const interactive = target instanceof Element && target.closest("button,a,input,select,textarea,[role='button']");
    if (dropping || interactive) {
      event.preventDefault();
      return;
    }
    draggedFiles = selections.get(file.id)?.checked ? selectedIds() : [file.id];
    event.dataTransfer.setData(driveDragType, "move");
    event.dataTransfer.effectAllowed = "move";
    row.dataset.movingFile = "true";
  });
  row.addEventListener("dragend", () => {
    draggedFiles = [];
    highlightDestination(null);
    delete row.dataset.movingFile;
  });
}

bindFileDestination(document.querySelector("#drive-nav"), null);
const sidebarFolders = folderTree({request, driveLink, icon, bindFileDestination});

const detailFiles=new Map();
function updateSelection() {
  for(const box of selections.values())box.closest(".file-row")?.classList.toggle("is-selected",box.checked);
  refreshDetails();
  const count = selectedIds().length;
  selectFiles.checked = count > 0 && count === selections.size;
  selectFiles.indeterminate = count > 0 && count < selections.size;
  bulkButton.disabled = count === 0;
  bulkMove.hidden = trashView || count === 0;
  bulkMove.disabled = trashView || count === 0;
  bulkCopy.hidden=bulkCopy.disabled=trashView||count===0;
  selectionCount.textContent = count ? count + " selected" : "";
}

selectFiles.addEventListener("change", () => {
  for (const box of selections.values()) box.checked = selectFiles.checked;
  updateSelection();
});

let pendingSelection = [];
bulkButton.addEventListener("click", async () => {
  if(!trashView){
    const ids=selectedIds();
    if(!ids.length||bulkButton.disabled)return;
    bulkButton.disabled=true;
    try{
      const {count}=await request("trash-files",{ids});
      player.removeTracks(ids);
      await loadFiles();
      fileMessage.dataset.error="false";
      fileMessage.textContent=count+" file(s) moved to Trash.";
    }catch(error){fileMessage.dataset.error="true";fileMessage.textContent=error.message;}
    finally{updateSelection();}
    return;
  }
  pendingSelection = selectedIds();
  const count = pendingSelection.length;
  const label = count === 1 ? "1 file" : count + " files";
  const bulkLabel = trashView ? "Restore" : "Move to Trash";
  document.querySelector("#bulk-title").textContent = bulkLabel;
  document.querySelector("#bulk-description").textContent = trashView
    ? "Restore " + label + " to their original locations?"
    : "Move " + label + " to Trash? Active share links for these files will be revoked.";
  confirmBulk.textContent = bulkLabel;
  bulkError.textContent = "";
  bulkDialog.showModal();
});
cancelBulk.addEventListener("click", () => bulkDialog.close());
bulkDialog.addEventListener("cancel", event => {
  if (confirmBulk.disabled) event.preventDefault();
});
confirmBulk.addEventListener("click", async () => {
  confirmBulk.disabled = cancelBulk.disabled = true;
  bulkError.textContent = "";
  const restoring = trashView;
  const ids = pendingSelection;
  let count;
  try {
    ({count} = await request(restoring ? "restore-files" : "trash-files", {ids}));
    if (!restoring) player.removeTracks(ids);
  } catch (error) {
    bulkError.textContent = error.message;
    return;
  } finally {
    confirmBulk.disabled = cancelBulk.disabled = false;
  }

  bulkDialog.close();
  const result = count + (count === 1 ? " file " : " files ") + (restoring ? "restored." : "moved to Trash.");
  try {
    await loadFiles();
    fileMessage.textContent = result;
  } catch {
    fileMessage.textContent = result + " Refresh to reload the file list.";
  }
  fileMessage.dataset.error = "false";
  fileHeading.focus();
});

const player = musicPlayer({focusFallback: () => fileHeading.focus()});
const previews = filePreview({focusFallback: () => fileHeading.focus()});
const videos = videoPlayer({onOpen: () => player.pause(), focusFallback: () => fileHeading.focus()});
 // Keep the owning Drive document mounted while either media player is open.
 let mediaWorkspace,mediaWorkspaceReadyTimer;
 const mediaWorkspaceDocuments=new WeakSet();
 const mediaPanel=document.querySelector("#music-player"), videoPanel=document.querySelector("#video-dialog");
 const mediaActive=()=>videoPanel.open;
 const workspaceAllowed=url=>url.origin===location.origin&&!["/","/login","/register","/logout","/drive"].includes(url.pathname)&&!url.pathname.startsWith("/auth/")&&!url.pathname.startsWith("/api/");
 function closeMediaWorkspace(){
   if(mediaWorkspaceReadyTimer){clearInterval(mediaWorkspaceReadyTimer);mediaWorkspaceReadyTimer=undefined;}
   mediaWorkspace?.remove();mediaWorkspace=undefined;
   mediaPanel.style.removeProperty("z-index");mediaPanel.style.removeProperty("position");
   mediaPanel.style.removeProperty("bottom");mediaPanel.style.removeProperty("left");
   mediaPanel.style.removeProperty("right");mediaPanel.style.removeProperty("width");
 }
 function activateMediaWorkspace(doc){
   if(!mediaWorkspace||!doc)return;
   let loadedUrl;
   try{loadedUrl=new URL(doc.defaultView.location.href);}catch{return;}
   if(!workspaceAllowed(loadedUrl)){closeMediaWorkspace();location.assign(loadedUrl.href);return;}
   if(!mediaWorkspaceDocuments.has(doc)){
     mediaWorkspaceDocuments.add(doc);
     doc.addEventListener("click",event=>{
       const a=event.target.closest?.("a[href]");
       if(!a||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||a.hasAttribute("download")||(a.target&&a.target!=="_self"))return;
       if(matchMedia("(max-width:1040px)").matches&&a.closest(".zunko-bottom-nav,.zunko-site-header"))return;
       const dest=new URL(a.href);if(dest.origin!==location.origin)return;
       const currentUrl=new URL(doc.defaultView.location.href);
       if(dest.pathname===currentUrl.pathname&&dest.search===currentUrl.search)return;
       if(dest.pathname==="/drive"){event.preventDefault();event.stopImmediatePropagation();closeMediaWorkspace();navigateDrive(dest.href);return;}
       if(!workspaceAllowed(dest)){event.preventDefault();event.stopImmediatePropagation();closeMediaWorkspace();location.assign(dest.href);return;}
       // Keep the previous surface click-through while the next document is parsing.
       const previousDoc=doc;
       mediaWorkspace.style.visibility="hidden";mediaWorkspace.style.pointerEvents="none";
       queueMicrotask(()=>{
         if(event.defaultPrevented){activateMediaWorkspace(previousDoc);return;}
         waitForMediaWorkspaceReady(previousDoc);
       });
     },true);
   }
   // Reveal at DOM readiness, not window load: images and other late assets must
   // never hold the entire destination page behind an invisible navigation layer.
   mediaWorkspace.style.visibility="visible";
   mediaWorkspace.style.pointerEvents="auto";
 }
 function waitForMediaWorkspaceReady(previousDoc){
   if(mediaWorkspaceReadyTimer)clearInterval(mediaWorkspaceReadyTimer);
   mediaWorkspaceReadyTimer=setInterval(()=>{
     if(!mediaWorkspace){clearInterval(mediaWorkspaceReadyTimer);mediaWorkspaceReadyTimer=undefined;return;}
     try{
       const doc=mediaWorkspace.contentDocument;
       if(doc&&doc!==previousDoc&&doc.documentElement&&(doc.readyState==="interactive"||doc.readyState==="complete")){
         clearInterval(mediaWorkspaceReadyTimer);mediaWorkspaceReadyTimer=undefined;
         activateMediaWorkspace(doc);
       }
     }catch{/* Cross-origin or not-yet-committed navigation; the load handler is the fallback. */}
   },25);
 }
 function openMediaWorkspace(url){
   if(!mediaWorkspace){
     mediaWorkspace=document.createElement("iframe");mediaWorkspace.title="OneDock application workspace";
     mediaWorkspace.style.cssText="position:fixed;inset:0;width:100%;height:100%;border:0;background:var(--z-bg,#10151e);z-index:1100;visibility:hidden;pointer-events:none";
     document.body.append(mediaWorkspace);
     mediaPanel.style.zIndex="1400";mediaWorkspace.style.height="calc(100% - 210px)";
     mediaWorkspace.addEventListener("load",()=>{
       // Fallback for browsers that reach the load event before the readiness poll.
       try{activateMediaWorkspace(mediaWorkspace.contentDocument);}catch{mediaWorkspace.style.visibility="hidden";mediaWorkspace.style.pointerEvents="none";}
     });
   }
   if(mediaWorkspaceReadyTimer){clearInterval(mediaWorkspaceReadyTimer);mediaWorkspaceReadyTimer=undefined;}
   const previousDoc=mediaWorkspace.contentDocument;
   mediaWorkspace.style.visibility="hidden";mediaWorkspace.style.pointerEvents="none";
   mediaWorkspace.src=url.href;
   waitForMediaWorkspaceReady(previousDoc);
 }
 document.addEventListener("click",event=>{
 const a=event.target.closest?.("a[href]");if(!a||!mediaActive()||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||a.hasAttribute("download")||(a.target&&a.target!=="_self"))return;
   const dest=new URL(a.href);if(dest.origin!==location.origin||dest.pathname==="/drive")return;if(!workspaceAllowed(dest)){event.preventDefault();event.stopImmediatePropagation();closeMediaWorkspace();location.assign(dest.href);return;}
   event.preventDefault();event.stopImmediatePropagation();openMediaWorkspace(dest);
 },true);
 const mediaObserver=new MutationObserver(()=>{if(mediaWorkspace&&!mediaActive()){let dest;try{dest=mediaWorkspace.contentWindow.location.href;}catch{}closeMediaWorkspace();if(dest&&workspaceAllowed(new URL(dest)))location.assign(dest);}});
 mediaObserver.observe(mediaPanel,{attributes:true,attributeFilter:["hidden"]});mediaObserver.observe(videoPanel,{attributes:true,attributeFilter:["open"]});


const openPlaylists = document.querySelector("#open-playlists");
const playlists = playlistManager({
  request,
  uploadArtwork: file=>uploadFile(file,new URLSearchParams({upload:crypto.randomUUID()})),
  play(kind, items, options) {
    (kind === "audio" ? player : videos).playPlaylist(items,options);
  },
  enqueue: (track,next)=>player.enqueue(track,next),
  focusFallback: () => fileHeading.focus(),
});
openPlaylists.addEventListener("click", () => playlists.open(musicView ? "audio" : "video", null, openPlaylists));
window.addEventListener("load",()=>{if(new URLSearchParams(location.search).get("section")==="playlists"&&(musicView||videosView))openPlaylists.click();});

function officeKindForFile(file){return /\.txt$/i.test(file.name)?"writer":/\.csv$/i.test(file.name)?"sheets":null;}
function officeOpening(){try{return localStorage.getItem("zunko-office-opening")||"office";}catch{return "office";}}
async function previewOffice(file){const dialog=document.createElement("dialog");const title=document.createElement("h2");title.textContent=file.name;const pre=document.createElement("pre");pre.style.cssText="white-space:pre-wrap;overflow:auto;max-height:55vh;max-width:75vw";pre.textContent="Loading preview…";const close=document.createElement("button");close.textContent="Close";close.onclick=()=>dialog.close();dialog.append(title,pre,officeOpenButton(file),close);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();try{const data=await request("office-source?"+new URLSearchParams({id:file.id}));pre.textContent=data.text;}catch(e){pre.textContent=e.message;}}
function openOffice(file){location.href="/office/"+officeKindForFile(file)+"?"+new URLSearchParams({source:file.id});}
function officeOpenButton(file){const b=document.createElement("button");b.type="button";b.textContent="Open in "+(officeKindForFile(file)==="writer"?"Writer":"Sheets");b.onclick=()=>openOffice(file);return b;}
function officePreviewLink(file) {
  if (!/\.(docx?|xlsx?|pptx?)$/i.test(file.name)) return null;
  const link = document.createElement("a");
  link.href = "/office?" + new URLSearchParams({driveFile: file.id});
  link.textContent = "Preview in Office";
  link.setAttribute("aria-label", "Preview " + file.name + " in OneDock Office Suite");
  return link;
}

function fileOpener(file) {
  if(file.pdf_preview) return source=>previews.openFile(file,source);
  if(officeKindForFile(file))return ()=>{const mode=officeOpening();if(mode==="download")location.href=downloadLink(file).href;else if(mode==="preview")void previewOffice(file);else openOffice(file);};
  if (file.playable && musicView) return () => player.activate(file);
  if (file.video_playable) return source => videos.openFile(file, source);
  if (file.image_preview || file.pdf_preview) return source => previews.openFile(file, source);
  return null;
}

function fileTitle(file, action) {
  const title = document.createElement(action ? "button" : "span");
  title.className = "file-name";
  title.textContent = file.name;
  title.title = file.name;
  if (action) {
    title.type = "button";
    title.addEventListener("click", () => action(title));
  }
  return title;
}

function startVideoPreview(video) {
  if (!video.isConnected || !video.getClientRects().length || video.hasAttribute("src")) return;
  video.src = video.dataset.preview;
}

function loadVisiblePreviews() {
  if (fileList.dataset.layout === "grid") {
    for (const image of fileList.querySelectorAll("img[data-preview]")) {
      image.src = image.dataset.preview;
      delete image.dataset.preview;
    }
  }
  videoPreviews?.disconnect();
  const pending = [...fileList.querySelectorAll("video[data-preview]:not([src])")];
  if (!pending.length) return;
  if (!("IntersectionObserver" in window)) {
    pending.forEach(startVideoPreview);
    return;
  }
  videoPreviews ??= new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      videoPreviews.unobserve(target);
      startVideoPreview(target);
    }
  });
  for (const video of pending) videoPreviews.observe(video);
}

function fileArtwork(file) {
  const tile = document.createElement("div");
  const extension = /[.]([a-z0-9]{1,8})$/i.exec(file.name)?.[1].toUpperCase();
  const kind = file.image_preview ? "image" : file.playable ? "audio" : file.video_playable ? "video"
    : extension === "PDF" ? "document" : "file";
  tile.className = "file-art file-art--" + kind;
  tile.setAttribute("aria-hidden", "true");
  const symbol = document.createElement("span");
  symbol.className = "file-art-symbol";
  symbol.textContent = kind === "audio" ? "♪" : kind === "video" ? "▶" : extension ?? "File";
  tile.append(symbol);
  if(musicView&&file.playable){const embedded=document.createElement("img");embedded.src="/api/account/drive/music-artwork?"+new URLSearchParams({id:file.id,version:file.version_id});embedded.alt="";embedded.loading="lazy";embedded.dataset.ready="true";embedded.onerror=()=>embedded.remove();tile.append(embedded);const id=musicTags(file).artwork_id;if(/^[0-9a-f-]{36}$/i.test(id||"")){const img=document.createElement("img");img.src="/api/account/drive/preview?"+new URLSearchParams({id});img.alt="";img.loading="lazy";img.dataset.ready="true";img.onerror=()=>img.remove();tile.append(img);}}
  if (file.image_preview) {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.dataset.preview = "/api/account/drive/preview?" + new URLSearchParams({id: file.id});
    image.addEventListener("load", () => {image.dataset.ready = "true";}, {once: true});
    image.addEventListener("error", () => image.remove(), {once: true});
    tile.append(image);
  }
  if (file.video_playable) {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.dataset.preview = "/api/account/drive/watch?" + new URLSearchParams({id: file.id});
    video.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(video.duration) && video.duration > 0.1) {
        const badge=document.createElement("span");badge.className="video-duration";badge.textContent=Math.floor(video.duration/60)+":"+String(Math.floor(video.duration%60)).padStart(2,"0");tile.append(badge);
        let saved=0;try{saved=Number(localStorage.getItem("zunko-position:video:"+file.id));}catch{}if(saved>0&&saved<video.duration-2){const progress=document.createElement("progress");progress.className="video-thumbnail-progress";progress.max=video.duration;progress.value=saved;progress.setAttribute("aria-label","Watched progress");tile.append(progress);}video.currentTime = Math.min(0.4, video.duration / 4);
      }
    }, {once: true});
    const showFrame = () => {video.dataset.ready = "true";};
    video.addEventListener("loadeddata", showFrame, {once: true});
    video.addEventListener("seeked", showFrame, {once: true});
    video.addEventListener("error", () => video.remove(), {once: true});
    tile.append(video);
  }
  return tile;
}

function fileActionIcon(button, kind) {
  const label = button.getAttribute("aria-label") ?? button.textContent;
  button.title = button.textContent;
  button.setAttribute("aria-label", label);
  button.classList.add("file-action-icon");
  if (kind === "trash") button.classList.add("file-action-danger");
  button.replaceChildren(icon(kind));
  return button;
}

function starButton(file, onChange) {
  const button = document.createElement("button");
  button.className = "file-star";
  button.type = "button";
  function render() {
    button.replaceChildren(icon("star"));
    button.title = (file.starred ? "Unstar " : "Star ") + file.name;
    button.setAttribute("aria-label", (file.starred ? "Unstar " : "Star ") + file.name);
    button.setAttribute("aria-pressed", String(Boolean(file.starred)));
  }
  render();
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const result = await request("star-file", {id: file.id, starred: !file.starred});
      file.starred = result.starred;
      render();
      if (onChange) await onChange();
    } catch (error) {
      window.alert(error.message);
    } finally { button.disabled = false; }
  });
  return button;
}


// Music library index, scoped to the authenticated account and current file version.
let musicIndex=[], musicAccount, musicPrefs={groups:[],plays:{},tags:{},history:[],ui:{artworkSize:164,animated:false,artworkColors:false,homeSections:["recent","playlists","continue","discover"]}}, musicIndexRevision=0, musicServerFiltered=false;
const musicLibrary=document.createElement("section");musicLibrary.hidden=true;musicLibrary.className="music-library-dashboard";
fileList.before(musicLibrary);
const musicMode=document.createElement("select"),musicGroup=document.createElement("select"),musicSummary=document.createElement("span"),musicScan=document.createElement("button"),musicFav=document.createElement("button");
for(const [v,l] of [["all","All tracks"],["folder","Drive folders"],["artist","Artists"],["album","Albums"],["genre","Genres"],["decade","Decades"],["year","Release years"],["added","Recently added"],["played","Recently played"],["popular","Most played"],["starred","Favourite songs"],["groups","Favourite artists and albums"],["duplicates","Duplicates"]])musicMode.add(new Option(l,v));
musicMode.setAttribute("aria-label","Music collection");musicGroup.setAttribute("aria-label","Music group");musicScan.textContent="Scan metadata";musicFav.textContent="Favourite group";musicScan.type=musicFav.type="button";const musicHome=document.createElement("div");musicHome.className="music-home";const musicToolbar=document.createElement("div");musicToolbar.className="music-library-toolbar";const spotifyImport=document.createElement("button");spotifyImport.type="button";spotifyImport.className="music-spotify-import";spotifyImport.textContent="Import Spotify";spotifyImport.title="Import a Spotify playlist. Matching tracks play from OneDock.";spotifyImport.onclick=async()=>{const url=prompt("Paste a Spotify playlist link. OneDock will match tracks already in your library and play them here.");if(!url)return;spotifyImport.disabled=true;try{const result=await request("import-spotify-playlist",{url,name:"Spotify import"});musicSummary.textContent=`Imported ${result.matched} OneDock tracks. ${result.missingCount} were not in your library.`;}catch(error){musicSummary.textContent=error.message;}finally{spotifyImport.disabled=false;}};
musicToolbar.append(musicMode,musicGroup,musicFav,musicScan,spotifyImport,musicSummary);musicLibrary.append(musicHome,musicToolbar);
const musicSearch=document.createElement("input");musicSearch.type="search";musicSearch.placeholder="Search music, albums, artists…";musicSearch.setAttribute("aria-label","Search music library");musicToolbar.prepend(musicSearch);
const musicDisplaySettings=document.createElement("button");musicDisplaySettings.type="button";musicDisplaySettings.className="music-display-settings";musicDisplaySettings.textContent="Display settings";window.ZunkoAccess?.bind(musicDisplaySettings,"music.homeCustomization","Customise Music homepage");musicToolbar.append(musicDisplaySettings);const musicShuffle=document.createElement("button");musicShuffle.type="button";musicShuffle.className="music-shuffle-play";musicShuffle.textContent="Shuffle play";musicShuffle.title="Shuffle playable tracks in the current Songs view";musicShuffle.onclick=()=>{const items=filteredMusic().filter(f=>f.playable).map(f=>({...f,audio_metadata:musicTags(f)}));if(items.length)player.playPlaylist(items,{shuffle:true});else musicSummary.textContent="No playable tracks to shuffle.";};musicToolbar.append(musicShuffle);
const musicDisplayDialog=document.createElement("dialog");musicDisplayDialog.className="music-display-dialog";document.body.append(musicDisplayDialog);
function applyArtworkAccent(root){if(!musicPrefs.ui?.artworkColors||!root)return;const img=root.querySelector("img");if(!img)return;const sample=()=>{try{const canvas=document.createElement("canvas");canvas.width=canvas.height=1;const context=canvas.getContext("2d",{willReadFrequently:true});if(!context)return;context.drawImage(img,0,0,1,1);const [r,g,b]=context.getImageData(0,0,1,1).data;if(r+g+b<65||r+g+b>720)return;root.style.setProperty("--music-art-accent","rgb("+r+" "+g+" "+b+")");}catch{}};if(img.complete&&img.naturalWidth)sample();else img.addEventListener("load",sample,{once:true});}
function applyMusicDisplay(){const ui=musicPrefs.ui||{};document.documentElement.style.setProperty("--music-artwork-size",Math.max(88,Math.min(280,Number(ui.artworkSize)||164))+"px");document.body.classList.toggle("music-artwork-animated",!!ui.animated);document.body.classList.toggle("music-artwork-colours",!!ui.artworkColors);}
function saveMusicDisplay(){musicPrefs.ui={...musicPrefs.ui,artworkSize:Math.max(88,Math.min(280,Number(musicPrefs.ui?.artworkSize)||164)),animated:!!musicPrefs.ui?.animated,artworkColors:!!musicPrefs.ui?.artworkColors,homeSections:Array.isArray(musicPrefs.ui?.homeSections)?musicPrefs.ui.homeSections:["recent","playlists","continue","discover"]};saveMusicPrefs();applyMusicDisplay();}
musicDisplaySettings.onclick=()=>{musicDisplayDialog.replaceChildren();const h=document.createElement("h2");h.textContent="Music display settings";const sizeLabel=document.createElement("label");sizeLabel.textContent="Artwork size";const size=document.createElement("input");size.type="range";size.min="88";size.max="280";size.step="4";size.value=String(musicPrefs.ui?.artworkSize||164);const value=document.createElement("output");value.textContent=size.value+" px";size.oninput=()=>{value.textContent=size.value+" px";musicPrefs.ui={...musicPrefs.ui,artworkSize:Number(size.value)};applyMusicDisplay();};sizeLabel.append(size);window.ZunkoAccess?.bind(sizeLabel,"music.artworkSize","Adjustable artwork sizes");const animated=document.createElement("input");animated.type="checkbox";animated.checked=!!musicPrefs.ui?.animated;animated.onchange=()=>{musicPrefs.ui={...musicPrefs.ui,animated:animated.checked};applyMusicDisplay();};const animatedLabel=document.createElement("label");animatedLabel.append(animated,document.createTextNode(" Animated album artwork"));window.ZunkoAccess?.bind(animatedLabel,"music.animatedArtwork","Animated album artwork");const colours=document.createElement("input");colours.type="checkbox";colours.checked=!!musicPrefs.ui?.artworkColors;colours.onchange=()=>{musicPrefs.ui={...musicPrefs.ui,artworkColors:colours.checked};applyMusicDisplay();};const coloursLabel=document.createElement("label");coloursLabel.append(colours,document.createTextNode(" Artwork-based interface colours"));window.ZunkoAccess?.bind(coloursLabel,"music.artworkColours","Artwork-based interface colours");const sections=[["recent","Recently added"],["playlists","Playlists"],["continue","Continue listening"],["discover","Music discovery"]];const picks=sections.map(([key,label])=>{const wrap=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.checked=(musicPrefs.ui?.homeSections||sections.map(x=>x[0])).includes(key);box.dataset.section=key;wrap.append(box,document.createTextNode(label));window.ZunkoAccess?.bind(wrap,"music.homeCustomization","Customise Music homepage");return wrap;});const save=document.createElement("button");save.type="button";save.textContent="Save preferences";save.onclick=()=>{musicPrefs.ui={...musicPrefs.ui,artworkSize:Number(size.value),animated:animated.checked,artworkColors:colours.checked,homeSections:picks.filter(x=>x.querySelector("input").checked).map(x=>x.querySelector("input").dataset.section)};saveMusicDisplay();musicDisplayDialog.close();renderMusicHome();};const close=document.createElement("button");close.type="button";close.textContent="Close";close.onclick=()=>musicDisplayDialog.close();musicDisplayDialog.append(h,sizeLabel,value,animatedLabel,coloursLabel,document.createElement("hr"),...picks,save,close);if(!musicDisplayDialog.open)musicDisplayDialog.showModal();};
applyMusicDisplay();
musicSearch.oninput=()=>{if(musicSearch.value.trim())musicHomeActive=false;filePage=1;clearTimeout(musicSearch.timer);musicSearch.timer=setTimeout(()=>void loadFiles(),250);};
let managementPage=new URLSearchParams(location.search).get("section")==="management";let musicHomeActive=location.pathname==="/music"||location.pathname==="/radio"||managementPage,flowPage=false;
const musicSidebar=document.createElement("nav");musicSidebar.className="music-dedicated-nav";musicSidebar.setAttribute("aria-label","Music navigation");document.querySelector(".sidebar").prepend(musicSidebar);
const musicIcons={folder:"M3 5h7l2 3h9v12H3z",home:"M3 10l9-7 9 7v10H3z M9 20v-7h6v7",all:"M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",album:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",artist:"M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2",genre:"M3 3h8l10 10-8 8L3 11z M7 7h.01",year:"M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",starred:"M12 21 4 13C-2 6 7 1 12 7c5-6 14-1 8 6z",playlist:"M4 6h16 M4 12h16 M4 18h10",popular:"M5 20V12 M12 20V4 M19 20V8",played:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2"};
function musicIcon(key){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);p.setAttribute("d",musicIcons[key]||musicIcons.all);svg.append(p);return svg;}
function selectMusicPage(mode){if(!musicAllowed(mode))return;if(mode==="folder")musicFolder=null;managementPage=false;if(new URLSearchParams(location.search).has("section")){const url=new URL(location.href);url.searchParams.delete("section");history.pushState(null,"",url);}musicHomeActive=mode==="home";musicMode.value=musicHomeActive?"all":mode;musicSearch.value="";musicMode.onchange();}
let musicFeatures={music:true,musicRadio:true,musicMetadata:true,musicPlaylists:true,musicHistory:true};
function musicAllowed(key){const feature={radio:'musicRadio',playlist:'musicPlaylists',played:'musicHistory',popular:'musicHistory',discover:'discoveryRecommendations',recommendations:'discoveryRecommendations',similarArtists:'similarArtists',similarSongs:'similarSongs',rediscover:'rediscover',discoveryMixes:'discoveryMixes',listeningMemories:'listeningMemories',management:'musicMetadata',album:'musicMetadata',artist:'musicMetadata',genre:'musicMetadata',year:'musicMetadata',decade:'musicMetadata',groups:'musicMetadata'}[key];return !feature||musicFeatures[feature]!==false;}
function renderMusicSidebar(){musicSidebar.replaceChildren();const title=document.createElement("h2");title.append(musicIcon("all"),document.createTextNode(location.pathname==="/radio"?"OneDock Radio":"OneDock Music"));musicSidebar.append(title);const toggle=document.createElement("button");toggle.type="button";toggle.className="workspace-mobile-menu-toggle";toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-controls","music-mobile-menu-options");toggle.dataset.menuLabel="Music";toggle.textContent="Music menu ▾";const options=document.createElement("div");options.id="music-mobile-menu-options";options.className="workspace-mobile-menu-options";musicSidebar.append(toggle,options);for(const [key,label] of [["home","My Music"],["flow","OneDock Flow"],["discover","Discover my library"],["radio","Radio"],["all","Songs"],["folder","Folders"],["album","Albums"],["artist","Artists"],["genre","Genres"],["year","Years"],["playlist","Playlists"],["starred","Favourites"],["played","Recently played"],["popular","Statistics"],["management","Music Management"]]){if(!musicAllowed(key))continue;if(["/radio"].includes(location.pathname)&&location.pathname!=="/"+key)continue;if(["radio"].includes(key)&&location.pathname!=="/"+key){const a=document.createElement("a");a.href="/"+key;a.append(musicIcon(key),document.createTextNode(label));options.append(a);continue;}const b=document.createElement("button");b.type="button";b.append(musicIcon(key),document.createTextNode(label));b.setAttribute("aria-pressed",String(playlists.isOpen()?key==="playlist":musicHomeActive?key===(managementPage?"management":flowPage?"flow":radioPage?"radio":"home"):key===musicMode.value));b.onclick=()=>{options.classList.remove("is-open");toggle.setAttribute("aria-expanded","false");toggle.textContent="Music menu ▾";if(key!=="playlist")playlists.close();flowPage=key==="flow";if(flowPage){radioPage=false;selectMusicPage("home");return;}if(key==="radio"){radioPage=true;selectMusicPage("home");return;}radioPage=false;if(key==="discover"){discoveryExpanded=true;selectMusicPage("home");return;}if(key==="management"){mmCentre();return;}if(key==="playlist"){openPlaylists.click();return;}selectMusicPage(key);};options.append(b);}const back=document.createElement("a");back.href=["/radio"].includes(location.pathname)?"/drive?view=music":"/drive";back.textContent=["/radio"].includes(location.pathname)?"Back to Music":"Back to Drive";options.append(back);}
async function renderPlaylistCards(tiles){try{const {playlists:items}=await request("playlists?kind=audio");if(!tiles.isConnected||!musicView)return;for(const item of items.slice(0,4)){const b=document.createElement("button");b.type="button";b.className="music-real-playlist";b.append(musicIcon("playlist"),document.createTextNode(item.name));b.onclick=async()=>{b.disabled=true;try{const data=await request("playlist?"+new URLSearchParams({id:item.id}));if(!musicView)return;const tracks=data.items.filter(x=>x.available).map(x=>{const f=musicIndex.find(f=>f.id===x.id);return f?{...f,audio_metadata:musicTags(f)}:null;}).filter(Boolean);if(tracks.length)player.playPlaylist(tracks);else openPlaylists.click();}catch(e){musicSummary.textContent=e.message;}finally{b.disabled=false;}};tiles.append(b);}}catch(e){if(tiles.isConnected)musicSummary.textContent=e.message;}}
const musicCollections=document.createElement("section");musicCollections.className="music-collections";musicCollections.hidden=true;musicLibrary.append(musicCollections);
let musicFolder=null,musicFolderSequence=0,musicArtistScope=null;
async function renderMusicFolders(){
 const seq=++musicFolderSequence;musicCollections.hidden=false;musicCollections.replaceChildren();
 const head=document.createElement("div");head.className="music-collection-heading";const title=document.createElement("h2");title.textContent="Drive folders";head.append(title);musicCollections.append(head);
 const status=document.createElement("p");status.textContent="Loading folders…";musicCollections.append(status);
 try{const children=[];let result;for(let page=1;;page++){const q=new URLSearchParams({page});if(musicFolder)q.set("folder",musicFolder);result=await request("folders?"+q);children.push(...result.folders);if(!result.hasMore)break;}if(seq!==musicFolderSequence||musicMode.value!=="folder")return;
 status.textContent=["My Drive",...result.breadcrumbs.map(x=>x.name)].join(" / ");
 const button=(label,fn)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;return b;};
 if(musicFolder)head.append(button("Up one folder",()=>{musicFolder=result.folder?.parent_id??null;filePage=1;void loadFiles();}));
 const link=document.createElement("a");link.href="/drive"+(musicFolder?"?folder="+encodeURIComponent(musicFolder):"");link.textContent="Manage folder in Drive";head.append(link);
 const grid=document.createElement("div");grid.className="music-collection-grid";musicCollections.append(grid);
 for(const child of children){const b=button(child.name,()=>{musicFolder=child.id;filePage=1;void loadFiles();});b.className="music-group-open music-folder-card";b.prepend(musicIcon("folder"));grid.append(b);}
 if(!children.length)grid.textContent="No subfolders.";
 }catch(e){if(seq===musicFolderSequence)status.textContent=e.message;}
}
function renderMusicCollections(){
 if(musicMode.value==="folder"&&!musicHomeActive){document.querySelector(".app-shell").classList.remove("music-collection-overview");void renderMusicFolders();return;}
 ++musicFolderSequence;
 const mode=musicMode.value, grouped=["album","artist","genre","year","decade"].includes(mode), active=grouped&&!musicHomeActive, group=musicGroup.value;
 const shell=document.querySelector(".app-shell");shell.classList.toggle("music-collection-overview",active&&!group);
 musicCollections.hidden=!active;musicCollections.replaceChildren();if(!active)return;
 const names={album:"Albums",artist:"Artists",genre:"Genres",year:"Years",decade:"Decades"};
 const head=document.createElement("div");head.className="music-collection-heading";
 const title=document.createElement("h2");title.textContent=group||names[mode];head.append(title);
 if(group){const back=document.createElement("button");back.type="button";back.textContent="← All "+names[mode].toLowerCase();back.onclick=()=>{musicGroup.value="";musicGroup.onchange();};head.append(back);}
 musicCollections.append(head);
 const items=filteredMusic();const play=(tracks)=>{const playable=tracks.filter(f=>f.playable).map(f=>({...f,audio_metadata:musicTags(f)}));if(playable.length)player.playPlaylist(playable);};
 if(group){const count=document.createElement("p");count.textContent=items.length+" tracks";head.append(count);const b=document.createElement("button");b.type="button";b.textContent="Play all";b.disabled=!items.some(f=>f.playable);b.onclick=()=>play(items);head.append(b);
 if(mode==="artist"){const albums=new Map();for(const f of items){const album=musicTags(f).album||"Unknown album";if(!albums.has(album))albums.set(album,[]);albums.get(album).push(f);}const albumGrid=document.createElement("div");albumGrid.className="music-collection-grid";for(const [album,tracks] of albums){const card=document.createElement("article");card.className="music-group-card";const openAlbum=document.createElement("button");openAlbum.type="button";openAlbum.className="music-group-open";const art=document.createElement("span");art.className="music-group-art";art.append(fileArtwork(tracks[0]));const label=document.createElement("strong");label.textContent=album;const meta=document.createElement("small");meta.textContent=tracks.length+" tracks";openAlbum.append(art,label,meta);openAlbum.onclick=()=>{musicArtistScope=group;musicMode.value="album";musicGroup.value=album;musicGroup.onchange();};card.append(openAlbum);applyArtworkAccent(card);albumGrid.append(card);}musicCollections.append(albumGrid);}
 const trackList=document.createElement("ol");trackList.className="music-collection-tracks";for(const f of items){const row=document.createElement("li"),cover=fileArtwork(f),label=document.createElement("span"),title=document.createElement("strong"),artist=document.createElement("small"),playTrack=document.createElement("button");const tags=musicTags(f);title.textContent=tags.title;artist.textContent=tags.artist+" · "+tags.album;label.append(title,artist);playTrack.type="button";playTrack.textContent="▶";playTrack.disabled=!f.playable;playTrack.setAttribute("aria-label","Play "+tags.title);playTrack.onclick=()=>play([f]);const menuPlay=document.createElement("button");menuPlay.type="button";menuPlay.textContent="Play track";menuPlay.disabled=!f.playable;menuPlay.onclick=()=>play([f]);const menu=actionMenu(tags.title,menuPlay,playlists.button("audio",f),starButton(f),shareButton(f),downloadLink(f),versions.button(f),fileButton("rename-file",f),moveButton("file",f),fileButton("trash-file",f));row.append(cover,label,playTrack,menu);trackList.append(row);}musicCollections.append(trackList);return;}
 const groups=new Map();for(const f of items){const key=groupValue(f,mode)||"Unknown";if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}
 const count=document.createElement("p");count.textContent=groups.size+" "+names[mode].toLowerCase();head.append(count);
 const grid=document.createElement("div");grid.className="music-collection-grid";musicCollections.append(grid);
 for(const [name,tracks] of [...groups].sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}))){
 const card=document.createElement("article");card.className="music-group-card";card.dataset.kind=mode;
 const open=document.createElement("button");open.type="button";open.className="music-group-open";open.title=name;
 const art=document.createElement("span");art.className="music-group-art";const cover=tracks.find(f=>f.playable)||tracks[0];if(cover)art.append(fileArtwork(cover));else art.append(musicIcon(mode));
 const label=document.createElement("strong");label.textContent=name;const info=document.createElement("small");info.textContent=tracks.length+(tracks.length===1?" track":" tracks");
 if(mode==="album"){const artists=document.createElement("small");artists.textContent=[...new Set(tracks.map(f=>musicTags(f).artist))].join(", ");open.append(art,label,artists,info);}else open.append(art,label,info);open.onclick=()=>{musicGroup.value=name;musicGroup.onchange();};
 const playButton=document.createElement("button");playButton.type="button";playButton.className="music-group-play";playButton.textContent="▶ Play";playButton.setAttribute("aria-label","Play "+name);playButton.disabled=!tracks.some(f=>f.playable);playButton.onclick=()=>play(tracks);
 card.append(open,playButton);applyArtworkAccent(card);grid.append(card);
 }if(!groups.size){const empty=document.createElement("p");empty.textContent="No matching collections.";grid.append(empty);}
}

/* Batch H: private-library discovery, using account-synchronised play history. */
function discoveryData(files=musicIndex,plays=musicPrefs.plays,now=Date.now(),history=musicPrefs.history||[]){
 const known=v=>{const s=String(v||"").trim().toLowerCase();return s&&!s.startsWith("unknown")?s:"";};
 const tracks=files.filter(f=>f.playable).map(f=>({f,t:musicTags(f),count:Number(plays[f.id]?.count)||0,last:Number(plays[f.id]?.last)||0}));
 const weights=new Map();const keys=t=>["artist","genre","album","year"].map(k=>[k,known(t[k])]).filter(x=>x[1]);
 for(const x of tracks){const w=Math.log1p(x.count)+(x.f.starred?2:0);if(!w)continue;for(const [k,v] of keys(x.t)){const key=k+":"+v;weights.set(key,(weights.get(key)||0)+w*({artist:3,genre:2,album:1,year:.5}[k]));}}
 const affinity=x=>keys(x.t).reduce((s,[k,v])=>s+(weights.get(k+":"+v)||0),0);
 const similarity=(a,b)=>keys(a.t).reduce((s,[k,v])=>s+(known(b.t[k])===v?({artist:5,genre:4,album:3,year:1}[k]):0),0);
 const seed=tracks.filter(x=>x.count>0).sort((a,b)=>b.last-a.last||b.count-a.count)[0]||tracks.find(x=>x.f.starred);
 const rank=(a,b)=>affinity(b)-affinity(a)||a.count-b.count||String(a.f.id).localeCompare(String(b.f.id));
 const recommended=tracks.filter(x=>affinity(x)>0&&x.f.id!==seed?.f.id).sort(rank);
 const similar=seed?tracks.filter(x=>x!==seed&&similarity(seed,x)>0).sort((a,b)=>similarity(seed,b)-similarity(seed,a)||rank(a,b)):[];
 const artists=new Map();for(const x of similar){const artist=known(x.t.artist);if(!artist||artist===known(seed.t.artist))continue;if(!artists.has(artist))artists.set(artist,x);}
 const forgotten=tracks.filter(x=>x.count>0&&x.last>0&&now-x.last>=90*86400000).sort((a,b)=>b.count-a.count||a.last-b.last);
 const memorySeen=new Set();const memories=history.map(event=>{const f=files.find(item=>item.id===event.file_id);if(!f||memorySeen.has(f.id))return null;memorySeen.add(f.id);return {f,t:musicTags(f),last:Date.parse(event.played_at)};}).filter(x=>x&&Number.isFinite(x.last)&&now-x.last>=30*86400000).sort((a,b)=>Math.abs((now-a.last)/86400000-365)-Math.abs((now-b.last)/86400000-365));
 const mix=[];const used=new Set();for(const group of [recommended.filter(x=>!x.count),forgotten,similar,recommended,tracks.filter(x=>!x.count)])for(const x of group){if(!used.has(x.f.id)&&mix.length<30){used.add(x.f.id);mix.push(x);}}
 return {seed,recommended,similar,artists:[...artists.values()],forgotten,memories,mix};
}
let discoveryExpanded=false;
function renderDiscovery(full=false){
 const data=discoveryData(),root=document.createElement("section");root.className="music-discovery";const heading=document.createElement("div");heading.className="music-section-heading";const title=document.createElement("h3");title.textContent="Discover your music";const more=document.createElement("button");more.type="button";more.textContent=full?"Show less":"Explore discovery";more.onclick=()=>{discoveryExpanded=!full;renderMusicHome();document.querySelector(".music-discovery")?.scrollIntoView({block:"start"});};heading.append(title,more);root.append(heading);
 const grid=document.createElement("div");grid.className="music-discovery-grid";root.append(grid);
 const groups=[["recommendations","Recommended for you","Based on your plays and favourites",data.recommended],["similarArtists","Similar artists",data.seed?"Artists related to "+data.seed.t.artist:"Play a track to get started",data.artists],["similarSongs","Similar songs",data.seed?"Related to "+data.seed.t.title:"Play a track to get started",data.similar],["rediscover","Rediscover forgotten music","Previously played, not heard in 90 days",data.forgotten],["discoveryMixes","Discovery mixes","A mix of familiar and unexplored tracks",data.mix],["listeningMemories","Listening memories","Revisit earlier listening, around a year ago first",data.memories]];
 for(const [i,[accessKey,label,description,entries]] of groups.entries()){if(!musicAllowed(accessKey))continue;const limit=musicFeatures.discoveryLimits?.[accessKey];const visibleEntries=limit?entries.slice(0,limit):entries;const card=document.createElement("article");card.className="music-discovery-card";const h=document.createElement("h4");h.append(musicIcon(["starred","artist","all","played","playlist","year"][i]),document.createTextNode(label));const p=document.createElement("p");p.textContent=description;const play=document.createElement("button");play.type="button";play.textContent="Play "+visibleEntries.length+" tracks";play.disabled=!visibleEntries.length;play.onclick=async()=>{play.disabled=true;try{await request("music-library",{kind:"discovery",feature:accessKey,units:visibleEntries.length});player.playPlaylist(visibleEntries.slice(0,100).map(x=>({...x.f,audio_metadata:x.t})));}catch(error){musicSummary.textContent=error.message;}finally{play.disabled=false;}};card.append(h,p,play);for(const x of visibleEntries.slice(0,full?12:3)){const b=document.createElement("button");b.type="button";b.className="music-discovery-track";const text=document.createElement("span"),strong=document.createElement("strong"),small=document.createElement("small");strong.textContent=i===1?x.t.artist:x.t.title;small.textContent=i===5?new Date(x.last).toLocaleDateString():i===1?x.t.title:x.t.artist;text.append(strong,small);b.append(fileArtwork(x.f),text);b.onclick=async()=>{const list=(i===1?musicIndex.filter(f=>f.playable&&String(musicTags(f).artist).toLowerCase()===String(x.t.artist).toLowerCase()):[x.f]).slice(0,100);b.disabled=true;try{await request("music-library",{kind:"discovery",feature:accessKey,units:Math.max(1,list.length)});player.playPlaylist(list.map(f=>({...f,audio_metadata:musicTags(f)})));}catch(error){musicSummary.textContent=error.message;}finally{b.disabled=false;}};card.append(b);}if(!entries.length){const empty=document.createElement("small");empty.textContent="No matching tracks yet. Listen to more music or update your metadata.";card.append(empty);}grid.append(card);}
 return root;
}


let radioPage=location.pathname==="/radio",radioAudio=null,radioStation=null,radioRequest=0;
const radioDirectory="https://de1.api.radio-browser.info/json/stations/search";
function radioSafe(value){try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
let radioLibrary={favourites:[],recent:[]},radioOwner=null;
async function radioSync(){const owner=musicAccount;const data=await request("radio-library");if(owner===musicAccount){radioOwner=owner;radioLibrary=data;}return data;}
function radioSaved(){return radioOwner===musicAccount?radioLibrary.favourites:[];}
async function radioUpdate(station,kind,favourite){await request("radio-library",{station,kind,favourite});await radioSync();}
function radioLogo(station){const box=document.createElement("span");box.className="radio-station-logo";box.textContent="♫";const url=radioSafe(station.logo);if(url){const img=document.createElement("img");img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";img.onerror=()=>img.remove();img.onload=()=>{box.textContent="";box.append(img);};img.src=url;}return box;}

let radioPanel,radioTrackText="",radioPlayingRevision=0;
function radioButton(label,icon,fn){const b=document.createElement("button");b.type="button";b.title=label;b.setAttribute("aria-label",label);b.append(musicIcon(icon));b.onclick=fn;return b;}
function radioStop(){radioPlayingRevision++;radioStation=null;clearInterval(radioMetadataTimer);radioMetadataRevision++;if(radioAudio){radioAudio.pause();radioAudio.removeAttribute("src");radioAudio.load();}radioTrackText="";if(radioPanel)radioPanel.hidden=true;radioRefreshControls();}
function radioRefreshControls(){if(!radioPanel)return;const playing=!!radioAudio&&!radioAudio.paused;radioPanel.querySelector(".radio-toggle").textContent=playing?"❚❚":"▶";radioPanel.querySelector(".radio-toggle").setAttribute("aria-label",playing?"Pause radio":"Play radio");radioPanel.querySelector(".radio-toggle").title=playing?"Pause radio":"Play radio";radioPanel.querySelector(".radio-live-label").textContent=playing?"● LIVE":radioAudio?.error?"Unavailable":"Paused";for(const b of document.querySelectorAll("[data-radio-url]")){const active=radioStation?.url===b.dataset.radioUrl;b.classList.toggle("radio-active",active);b.setAttribute("aria-pressed",String(active&&playing));b.textContent=active&&playing?"❚❚":"▶";b.title=active&&playing?"Pause station":"Play station";b.setAttribute("aria-label",b.title);}}
function radioPlayer(){if(radioPanel)return;radioAudio=document.createElement("audio");radioAudio.preload="none";radioAudio.hidden=true;radioPanel=document.createElement("section");radioPanel.className="radio-player-bar";radioPanel.setAttribute("aria-label","Live radio player");radioPanel.hidden=true;const art=document.createElement("div");art.className="radio-player-art";const info=document.createElement("div");info.className="radio-player-info";const live=document.createElement("small");live.className="radio-live-label";const title=document.createElement("strong");title.className="radio-player-title";const track=document.createElement("small");track.className="radio-player-track";track.setAttribute("aria-live","polite");info.append(live,title,track);const toggle=radioButton("Play radio","all",()=>{if(radioAudio.paused)radioAudio.play().catch(()=>{track.textContent="Stream unavailable";});else radioAudio.pause();});toggle.className="radio-toggle";const mute=radioButton("Mute radio","all",()=>{radioAudio.muted=!radioAudio.muted;mute.textContent=radioAudio.muted?"🔇":"🔊";mute.setAttribute("aria-label",radioAudio.muted?"Unmute radio":"Mute radio");});mute.textContent="🔊";const volume=document.createElement("input");volume.type="range";volume.min="0";volume.max="1";volume.step=".05";volume.value=".8";radioAudio.volume=.8;volume.setAttribute("aria-label","Radio volume");volume.oninput=()=>{radioAudio.volume=Number(volume.value);radioAudio.muted=false;mute.textContent="🔊";mute.setAttribute("aria-label","Mute radio");};const stop=radioButton("Stop and close radio","all",radioStop);stop.textContent="×";const mini=radioButton("Minimise radio player","all",()=>{const collapsed=radioPanel.classList.toggle("radio-mini");mini.textContent=collapsed?"↗":"−";mini.setAttribute("aria-label",collapsed?"Expand radio player":"Minimise radio player");});mini.textContent="−";radioPanel.append(art,info,toggle,mute,volume,mini,stop,radioAudio);document.body.append(radioPanel);for(const event of ["play","pause","playing","error","waiting"])radioAudio.addEventListener(event,radioRefreshControls);radioAudio.addEventListener("error",()=>{track.textContent="Stream unavailable. Try another station.";});}
function radioPlay(station,status){const url=radioSafe(station.url);if(!url){status.textContent="Only HTTPS radio streams are supported.";return;}radioPlayer();if(radioStation?.url===url&&!radioAudio.paused){radioAudio.pause();return;}player.pause();if(radioStation?.url===url){radioAudio.play().catch(()=>{status.textContent="Unable to resume station.";});return;}const rev=++radioPlayingRevision;radioStation=station;radioPanel.hidden=false;radioPanel.querySelector(".radio-player-art").replaceChildren(radioLogo(station));radioPanel.querySelector(".radio-player-title").textContent=station.name;radioPanel.querySelector(".radio-player-track").textContent="Connecting to live stream…";radioAudio.src=url;radioNowPlaying(station);radioAudio.play().then(()=>{if(rev!==radioPlayingRevision)return;status.textContent="Live: "+station.name;void radioUpdate(station,"play").catch(()=>{status.textContent+=" · History could not sync";});}).catch(()=>{if(rev===radioPlayingRevision)status.textContent="Unable to start this stream. Try another station.";});radioRefreshControls();}
function renderRadio(full=false){const root=document.createElement("section");root.className="radio-directory"+(full?" radio-redesign":"");const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};const button=(label,fn)=>{const b=make("button",label);b.type="button";b.onclick=fn;return b;};const status=make("p","Discover live stations from around the world.");status.className="radio-status";status.setAttribute("role","status");const hero=make("header");hero.className="radio-hero";hero.append(make("small","ONEDOCK MUSIC / LIVE RADIO"),make("h2","Internet Radio"),make("p","Your favourite stations. Wherever you are."));root.append(hero,status);if(!full){root.append(button("Explore radio stations",()=>{location.assign("/radio");}));void radioSync().then(data=>{if(!root.isConnected)return;for(const station of data.recent.slice(0,3)){const b=button(station.name,()=>radioPlay(station,status));b.prepend(radioLogo(station));root.append(b);}}).catch(()=>{});return root;}
const nav=make("nav");nav.className="radio-tabs";nav.setAttribute("aria-label","Radio sections");const form=make("form"),name=make("input"),country=make("input"),genre=make("input"),popular=make("select");for(const [input,label] of [[name,"Search stations"],[country,"Other country"],[genre,"Genre"]]){input.placeholder=label;input.setAttribute("aria-label",label);input.maxLength=100;}popular.setAttribute("aria-label","Popular stations by country");for(const [code,label] of [["","Worldwide"],["GB","United Kingdom"],["IE","Ireland"],["US","United States"],["CA","Canada"],["AU","Australia"],["DE","Germany"],["FR","France"],["ES","Spain"],["NL","Netherlands"]])popular.add(new Option(label,code));const search=make("button","Search");search.type="submit";form.append(name,popular,country,genre,search);const genres=make("div");genres.className="radio-genres";for(const g of ["All","80s","90s","Pop","Rock","Dance","Jazz","News","Classical"]){genres.append(button(g,()=>{genre.value=g==="All"?"":g;void load();}));}const results=make("div");results.className="radio-stations radio-compact-list";const custom=make("div");custom.className="radio-custom";custom.hidden=true;const customUrl=make("input"),customName=make("input");customUrl.type="url";customUrl.placeholder="HTTPS stream URL";customUrl.setAttribute("aria-label","Custom stream URL");customName.placeholder="Station name";customName.setAttribute("aria-label","Custom station name");custom.append(customName,customUrl,button("Play custom station",()=>{const url=radioSafe(customUrl.value);if(!url){status.textContent="Enter a valid HTTPS stream URL.";return;}const station={name:customName.value.trim()||"Custom station",url};show([station]);radioPlay(station,status);}));
let view="browse";function selectView(next){view=next;for(const b of nav.children)b.setAttribute("aria-pressed",String(b.dataset.view===next));form.hidden=genres.hidden=next!=="browse";custom.hidden=next!=="custom";results.replaceChildren();radioRequest++;if(next==="browse")void load();else if(next!=="custom"){const seq=radioRequest;void radioSync().then(data=>{if(seq!==radioRequest)return;const items=next==="favourites"?data.favourites:data.recent;show(items);status.textContent=items.length+" stations";}).catch(e=>{status.textContent=e.message;});}else status.textContent="Add your own internet radio stream.";}
for(const [key,label] of [["browse","Discover stations"],["favourites","♥ Favourites"],["recent","◷ Recently played"],["custom","+ Custom station"]]){const b=button(label,()=>selectView(key));b.dataset.view=key;nav.append(b);}root.append(nav,form,genres,custom,results);
function show(items){results.replaceChildren();for(const station of items){const row=make("article"),info=make("div");info.className="radio-row-info";info.append(make("strong",station.name),make("small",[station.country,station.tags].filter(Boolean).join(" · ")));const play=button("▶",()=>radioPlay(station,status));play.className="radio-row-play";play.dataset.radioUrl=station.url;play.setAttribute("aria-label","Play "+station.name);const fav=button(radioSaved().some(x=>x.url===station.url)?"♥":"♡",async()=>{fav.disabled=true;try{await radioUpdate(station,"favourite",!radioSaved().some(x=>x.url===station.url));show(view==="favourites"?radioSaved():items);}catch(e){status.textContent=e.message;}finally{fav.disabled=false;}});fav.className="radio-row-fav";fav.setAttribute("aria-label","Toggle favourite "+station.name);fav.setAttribute("aria-pressed",String(radioSaved().some(x=>x.url===station.url)));row.append(radioLogo(station),info,play,fav);results.append(row);}if(!items.length)results.append(make("p","No stations found."));radioRefreshControls();}
async function load(){const seq=++radioRequest;status.textContent="Loading stations…";try{
const q=new URLSearchParams({hidebroken:"true",is_https:"true",limit:"300",order:"votes",reverse:"true"});
for(const [key,value] of [["name",name.value.trim()],["country",country.value.trim()],["countrycode",country.value.trim()?"":popular.value],["tag",genre.value.trim()]])if(value)q.set(key,value);
let data=null;
for(const host of [radioDirectory,"https://de2.api.radio-browser.info/json/stations/search","https://nl1.api.radio-browser.info/json/stations/search"]){try{const response=await fetch(host+"?"+q,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(8000)});if(!response.ok)continue;const rows=await response.json();if(Array.isArray(rows)){data=rows;break;}}catch{}if(seq!==radioRequest)return;}
if(seq!==radioRequest)return;if(!data)throw Error("Directory unavailable");
const seen=new Set();const items=[];for(const x of data){const url=radioSafe(x.url_resolved);if(!url||Number(x.lastcheckok)!==1||Number(x.ssl_error)===1||!["MP3","AAC","AAC+"].includes(String(x.codec).toUpperCase())||Number(x.hls)===1||seen.has(url)||!String(x.name||"").trim())continue;seen.add(url);items.push({name:String(x.name).slice(0,150),url,country:String(x.country||""),tags:String(x.tags||"").slice(0,120),logo:radioSafe(x.favicon)||""});}
let visible=60;function display(){show(items.slice(0,visible));if(visible<items.length)results.append(button("Load more stations",()=>{visible+=60;display();}));status.textContent=Math.min(visible,items.length)+" of "+items.length+" directory-checked HTTPS stations. Playback availability may vary.";}display();
}catch{if(seq===radioRequest)status.textContent="Radio directory unavailable. Try saved or custom stations.";}}
form.onsubmit=e=>{e.preventDefault();void load();};popular.onchange=()=>{country.value="";void load();};void radioSync().catch(()=>{}).then(()=>{if(root.isConnected)selectView("browse");});return root;}
document.addEventListener("play",e=>{if(radioAudio&&e.target!==radioAudio&&e.target instanceof HTMLMediaElement)radioAudio.pause();},true);


let radioMetadataTimer,radioMetadataRevision=0;
function radioNowPlaying(station){
 clearInterval(radioMetadataTimer);const revision=++radioMetadataRevision;
 const panel=radioPanel.querySelector(".radio-player-track");
 panel.textContent="Live track information unavailable";
 // Only query a same-origin status endpoint on the station's own HTTPS host.
 async function refresh(){if(revision!==radioMetadataRevision||radioStation!==station||radioAudio?.paused)return;try{const stream=new URL(station.url),endpoint=new URL("/status-json.xsl",stream.origin);const response=await fetch(endpoint,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(6000)});if(!response.ok)return;const data=await response.json();const sources=[data.icestats?.source].flat().filter(Boolean);const source=sources.find(s=>{try{return new URL(s.listenurl).pathname===stream.pathname;}catch{return false;}});if(!source||revision!==radioMetadataRevision)return;const title=String(source.title||"").slice(0,250),artist=String(source.artist||"").slice(0,150);panel.textContent=([artist,title].filter(Boolean).join(" — ")||"Live track information unavailable");}catch{}}
 radioMetadataTimer=setInterval(refresh,30000);void refresh();
}

function renderPremiumMusicDashboard(){const root=document.createElement("section");root.className="music-personal-dashboard";const title=document.createElement("h2");title.textContent="Your personal music dashboard";const subtitle=document.createElement("p");subtitle.textContent="A snapshot of your listening habits and library.";const stats=document.createElement("div");stats.className="music-personal-stats";const plays=Object.values(musicPrefs.plays||{}).reduce((n,x)=>n+Number(x.count||0),0);const favourites=musicIndex.filter(f=>f.starred).length;const artists=new Set(musicIndex.map(f=>musicTags(f).artist).filter(x=>x&&!x.startsWith("Unknown")));const albums=new Set(musicIndex.map(f=>musicTags(f).album).filter(x=>x&&!x.startsWith("Unknown")));for(const [label,value] of [["Tracks",musicIndex.length],["Artists",artists.size],["Albums",albums.size],["Favourites",favourites],["Recorded plays",plays]]){const card=document.createElement("article");card.className="music-personal-stat";const strong=document.createElement("strong");strong.textContent=String(value);const small=document.createElement("small");small.textContent=label;card.append(strong,small);stats.append(card);}const top=document.createElement("h3");top.textContent="Your most-played tracks";const list=document.createElement("ol");list.className="music-collection-tracks";const ranked=[...musicIndex].sort((a,b)=>(musicPrefs.plays[b.id]?.count||0)-(musicPrefs.plays[a.id]?.count||0)).slice(0,8);for(const f of ranked){const tags=musicTags(f),row=document.createElement("li"),cover=fileArtwork(f),label=document.createElement("span"),name=document.createElement("strong"),artist=document.createElement("small"),play=document.createElement("button");name.textContent=tags.title;artist.textContent=tags.artist+" · "+(musicPrefs.plays[f.id]?.count||0)+" plays";label.append(name,artist);play.type="button";play.textContent="▶";play.disabled=!f.playable;play.onclick=()=>player.activate({...f,audio_metadata:tags});row.append(cover,label,play);list.append(row);}if(!ranked.length){const empty=document.createElement("p");empty.textContent="Your listening dashboard will fill as you play music.";list.append(empty);}root.append(title,subtitle,stats,top,list);return root;}
function renderMusicHome(){if(!musicAllowed("radio"))radioPage=false;musicScan.hidden=managementShortcut.hidden=!musicAllowed("management");for(const option of musicMode.options){option.hidden=option.disabled=!musicAllowed(option.value);}if(!musicAllowed(musicMode.value))musicMode.value="all";renderMusicCollections();renderMusicSidebar();document.querySelector(".app-shell").classList.toggle("music-home-active",musicHomeActive);document.body.classList.toggle("music-landing-compact",musicHomeActive&&!radioPage);musicHome.hidden=!musicHomeActive;musicHome.replaceChildren();if(!musicHomeActive)return;if(managementPage){musicToolbar.hidden=true;musicCollections.hidden=true;musicHome.append(manageMusicPage);if(!manageMusicPage.childElementCount)mmCentreContent();return;}musicToolbar.hidden=false;musicCollections.hidden=false;if(flowPage&&musicAllowed("flow")){musicHome.append(renderAudius(player,()=>musicDisplaySettings.click()));return;}if(radioPage){if(location.pathname!=="/radio"){location.assign("/radio");return;}musicHome.append(renderRadio(true));return;}const el=(tag,cls,txt)=>{const e=document.createElement(tag);e.className=cls;if(txt)e.textContent=txt;return e;};const choose=(mode)=>selectMusicPage(mode);const btn=(label,fn)=>{const b=el("button","music-home-action",label);b.type="button";b.onclick=fn;return b;};const hero=el("div","music-home-hero");const intro=el("div","music-home-intro");intro.append(el("h2","","My Music"),el("p","","Your personal cloud music collection."));const actions=el("div","music-home-actions");const recent=[...musicIndex].filter(f=>f.playable).sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at));const homeSections=new Set(musicPrefs.ui?.homeSections||["recent","playlists","continue","discover"]);const played=recent.filter(f=>musicPrefs.plays[f.id]||f.last_opened_at).sort((a,b)=>(musicPrefs.plays[b.id]?.last||Date.parse(b.last_opened_at)||0)-(musicPrefs.plays[a.id]?.last||Date.parse(a.last_opened_at)||0));const activate=f=>player.activate({...f,audio_metadata:musicTags(f)});const resume=btn("Resume playback",()=>{if(played[0])activate(played[0]);});resume.disabled=!played.length;const spotify=btn("Import Spotify",async()=>{const url=prompt("Paste a Spotify playlist link. Matching tracks already in OneDock will be added. Playback stays in OneDock.");if(!url)return;spotify.disabled=true;try{const result=await request("import-spotify-playlist",{url,name:"Spotify import"});musicSummary.textContent=`Imported ${result.matched} tracks into OneDock. ${result.missingCount} were not in your library.`;}catch(error){musicSummary.textContent=error.message;}finally{spotify.disabled=false;}});
const heroButtons=[resume,btn("Playlists",()=>openPlaylists.click()),spotify,btn("Most played",()=>choose("popular")),btn("Favourites",()=>choose("starred"))];heroButtons.forEach((b,i)=>b.prepend(musicIcon(["played","playlist","popular","starred"][i])));actions.append(...heroButtons.filter((b,i)=>musicAllowed(["played","playlist","popular","starred"][i])));const personal=btn("Personal music dashboard",()=>{musicHome.replaceChildren(hero,renderPremiumMusicDashboard());});window.ZunkoAccess?.bind(personal,"music.personalDashboard","Personal music dashboard");actions.append(personal);hero.append(intro,actions);musicHome.append(hero);if(musicAllowed("flow")){const flow=btn("Explore OneDock Flow",()=>{flowPage=true;selectMusicPage("home");});actions.append(flow);}const nav=el("nav","music-home-nav");for(const [mode,label] of [["all","Songs"],["album","Albums"],["artist","Artists"],["genre","Genres"],["year","Years"],["added","Recently added"],["played","Recently played"]]){if(!musicAllowed(mode))continue;const b=btn(label,()=>choose(mode));b.setAttribute("aria-pressed",String(musicMode.value===mode));nav.append(b);}const section=(title,mode)=>{const s=el("section","music-home-section"),head=el("div","music-section-heading");head.append(el("h3","",title),btn("View all ›",()=>choose(mode)));s.append(head);return s;};const added=section("Recently added","added"),cards=el("div","music-album-cards");for(const f of (homeSections.has("recent")?recent:[]).slice(0,8)){const t=musicTags(f),card=btn("",()=>activate(f));card.className="music-album-card";const art=el("span","music-album-art");const actual=fileArtwork(f);art.append(actual);card.append(art,el("strong","",t.title),el("small","",t.artist));applyArtworkAccent(card);cards.append(card);}if(!recent.length)cards.append(el("p","","Upload music to get started."));added.append(cards);if(homeSections.has("recent"))musicHome.append(added);
const popular=[...musicIndex].filter(f=>musicPrefs.plays[f.id]?.count).sort((a,b)=>musicPrefs.plays[b.id].count-musicPrefs.plays[a.id].count).slice(0,8);
{const top=section("Top tracks","popular"),list=el("div","music-top-list");if(popular.length)popular.forEach((f,i)=>{const tags=musicTags(f),row=btn("",()=>activate(f));row.className="music-top-row";row.append(el("span","music-top-rank",String(i+1)),el("strong","",tags.title),el("small","",tags.artist+" · "+(musicPrefs.plays[f.id]?.count||0)+" plays"));list.append(row);});else list.append(el("p","","Play a few tracks and your top list will appear here."));top.append(list);musicHome.append(top);}const lower=el("div","music-home-lower"),collections=section("Your playlists","groups"),tiles=el("div","music-collection-tiles");const fav=btn("Favourites",()=>choose("starred"));fav.prepend(musicIcon("starred"));tiles.append(fav);collections.append(tiles);if(musicAllowed("playlist"))void renderPlaylistCards(tiles);const listening=section("Continue listening","played");for(const f of played.slice(0,3)){const t=musicTags(f),b=btn("",()=>activate(f));b.className="music-listening-row";b.append(musicIcon("played"),el("strong","",t.title),el("small","",t.artist));listening.append(b);}if(!played.length)listening.append(el("p","","Your recently played tracks will appear here."));if(musicAllowed("playlist")&&homeSections.has("playlists"))lower.append(collections);if(musicAllowed("played")&&homeSections.has("continue"))lower.append(listening);if(lower.children.length)musicHome.append(lower);
if(musicAllowed("discover")&&homeSections.has("discover"))musicHome.append(renderDiscovery(discoveryExpanded));for(const [key,label] of [["radio","Listen to Radio"]]){if(!musicAllowed(key))continue;const a=el("a","music-home-action",label);a.href="/"+key;a.prepend(musicIcon(key));actions.append(a);}}

function saveMusicPrefs(){if(musicAccount)try{localStorage.setItem("zunko-music-library:"+musicAccount,JSON.stringify(musicPrefs));}catch{}}
async function musicIdentity(){const response=await fetch("/api/account/session",{cache:"no-store"});if(!response.ok)throw Error("Sign in required");const data=await response.json();const id=data.user?.id;if(!id)throw Error("Account unavailable");if(id!==musicAccount){musicAccount=id;musicPrefs={groups:[],plays:{},tags:{},history:[],ui:{artworkSize:164,animated:false,artworkColors:false,homeSections:["recent","playlists","continue","discover"]}};try{const p=JSON.parse(localStorage.getItem("zunko-music-library:"+id)||"null");if(p)musicPrefs={...musicPrefs,...p};}catch{}const remote=await request("music-library");musicFeatures=remote.features||musicFeatures;musicPrefs={...musicPrefs,groups:remote.groups,tags:{...musicPrefs.tags,...remote.tags},plays:remote.plays,history:remote.history||[],uploadRule:musicPrefs.uploadRule||"off"};}else{musicFeatures=await request("music-features");}if(!musicFeatures.musicHistory){musicPrefs.plays={};saveMusicPrefs();}if(!musicFeatures.musicRadio&&radioStation)radioStop();applyMusicDisplay();}
function musicTags(file){const stored=musicFeatures.musicMetadata?musicPrefs.tags[file.id+":"+file.version_id]:undefined;const base=file.name.replace(/\.[^.]+$/,"");const parts=base.split(" - ");return {title:parts.length>1?parts.slice(1).join(" - "):base,artist:parts.length>1?parts[0]:"Unknown artist",album:"Unknown album",genre:"Unknown genre",year:"Unknown year",...stored,...(file.audio_metadata||{})};}

const manageMusicTools=document.createElement("div");manageMusicTools.className="music-management-tools";musicToolbar.append(manageMusicTools);manageMusicTools.hidden=true;const managementShortcut=mmButton("Music Management",mmCentre);musicToolbar.append(managementShortcut);
const manageMusicPage=document.createElement("section");manageMusicPage.className="music-management-page";manageMusicPage.setAttribute("aria-label","Music Management");
function mmButton(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;return b;}
function mmCentre(){if(!musicAllowed("management"))return;managementPage=true;musicHomeActive=true;flowPage=false;radioPage=false;manageMusicPage.replaceChildren();const url=new URL(location.href);url.searchParams.set("section","management");history.pushState(null,"",url);renderMusicHome();}
function mmCentreContent(){if(!musicAllowed("management"))return;const status=mmPanel("Music Management");status.textContent="Manage your music library in one place. "+mmTracks().length+" tracks in the current selection or filter.";const grid=document.createElement("div");grid.className="music-management-grid";const groups=[["Library overview","popular","Statistics and organisation history",()=>mmStatistics()],["Organise music","folder","Move tracks into folders with a preview",mmOrganise],["Undo organisation","played","Reverse the latest folder changes",mmUndo],["Metadata","artist","Edit track information",mmEdit],["Embedded ID3","artist","Write tags into MP3 file",mmEmbedId3],["MusicBrainz lookup","artist","Find and review recording metadata",mmLookup],["Album artwork","album","Assign or remove cover images",mmArtwork],["Track numbering","all","Number selected tracks in filename order",mmNumberTracks],["Library cleanup","all","Find duplicates and tidy filenames",mmCleanup],["Filename templates","all","Preview filenames using metadata",mmFilenameTemplates],["Automation","folder","Set automatic upload rules",mmRules],["Smart collections","playlist","Browse dynamic playlists",()=>mmSmart()],["Scan metadata","genre","Read embedded track information",()=>{mmClose();musicScan.click();}]];for(const [label,icon,description,action] of groups){const b=mmButton("",action);const heading=document.createElement("strong");heading.textContent=label;const detail=document.createElement("small");detail.textContent=description;b.append(musicIcon(icon),heading,detail);const key=({"Metadata":mmTracks().length>1?"music.bulkMetadata":"music.metadataEdit","MusicBrainz lookup":"music.metadataLookup","Album artwork":"music.artwork","Track numbering":"music.numbering","Filename templates":"music.filenameFormatting","Embedded ID3":"music.id3"})[label];if(key&&label!=="Metadata")window.ZunkoAccess?.bind(b,key,label);grid.append(b);}manageMusicPage.append(grid);}
function mmTracks(){const ids=new Set(selectedIds());return ids.size?musicIndex.filter(f=>ids.has(f.id)):filteredMusic();}
async function mmBatch(kind,items){let done=0;for(let i=0;i<items.length;i+=100){const batch=items.slice(i,i+100);await request("music-batch",{kind,items:batch});done+=batch.length;}return done;}
function mmClose(){managementPage=false;const url=new URL(location.href);url.searchParams.delete("section");history.pushState(null,"",url);musicHomeActive=true;flowPage=false;radioPage=false;renderMusicHome();}
function mmPanel(title){manageMusicPage.replaceChildren();const h=document.createElement("h2");h.textContent=title;const status=document.createElement("p");status.setAttribute("role","status");const top=document.createElement("div");top.className="music-management-page-actions";top.append(mmButton("← My Music",mmClose));if(title!=="Music Management")top.append(mmButton("← Music Management",mmCentre));manageMusicPage.append(top,h,status);return status;}
function mmLookup(){
 const status=mmPanel("MusicBrainz metadata lookup"),tracks=[...musicIndex].sort((a,b)=>musicTags(a).artist.localeCompare(musicTags(b).artist)||musicTags(a).title.localeCompare(musicTags(b).title));
 const pickerLabel=document.createElement("label");pickerLabel.textContent="Choose a track from My Music";
 const picker=document.createElement("select");picker.setAttribute("aria-label","Choose a track for MusicBrainz lookup");picker.add(new Option("Select a track",""));
 const selected=new Set(selectedIds());for(const file of tracks){const tags=musicTags(file),option=new Option(tags.artist+" — "+tags.title+" ("+file.name+")",file.id);picker.add(option);}
 const q=document.createElement("input");q.setAttribute("aria-label","Artist and recording search");q.placeholder="Artist and recording";const results=document.createElement("div");results.className="music-brainz-results";
 const initial=tracks.filter(file=>selected.has(file.id));if(initial.length===1)picker.value=initial[0].id;else if(tracks.length)picker.value=tracks[0].id;
 let last=0,chosen=tracks.find(file=>file.id===picker.value)||null;
 const sync=()=>{chosen=tracks.find(file=>file.id===picker.value)||null;q.value=chosen?musicTags(chosen).artist+" "+musicTags(chosen).title:"";results.replaceChildren();status.textContent=chosen?"Ready to search "+musicTags(chosen).title+".":"Choose a track to begin.";search.disabled=!chosen;};
 const search=mmButton("Search MusicBrainz",async()=>{
  if(!chosen)return;const term=q.value.trim().slice(0,200);if(!term){status.textContent="Enter an artist or recording name before searching.";q.focus();return;}if(Date.now()-last<1100)return;last=Date.now();const file=chosen,t=musicTags(file);search.disabled=true;results.replaceChildren();status.textContent="Searching MusicBrainz for "+term+"…";
  try{const data=await musicBrainz("recording",{query:term});for(const item of data.recordings||[]){const artist=(item["artist-credit"]||[]).map(a=>a.name+(a.joinphrase||"")).join("");for(const release of(item.releases?.length?item.releases.slice(0,3):[{}])){const row=document.createElement("article"),p=document.createElement("p");const tags={...t,title:item.title,artist:artist||t.artist,album:release.title||t.album,year:release.date?.slice(0,4)||t.year};p.textContent=[tags.artist,tags.title,tags.album,release.date,release.country].filter(Boolean).join(" · ");const apply=mmButton("Apply this match",async()=>{apply.disabled=true;try{await request("music-library",{kind:"tags",id:file.id,version:file.version_id,tags});musicPrefs.tags[file.id+":"+file.version_id]=tags;saveMusicPrefs();status.textContent="Metadata saved for "+file.name+".";await loadFiles();}catch(error){status.textContent=error.message;}finally{apply.disabled=false;}});const link=document.createElement("a");link.href="https://musicbrainz.org/recording/"+encodeURIComponent(item.id);link.target="_blank";link.rel="noopener noreferrer";link.textContent="Recording details";const info=mmButton("Release and artist details",async()=>{info.disabled=true;try{const details=release.id?await musicBrainz("release/"+release.id,{inc:"labels+recordings"}):{};const artistId=item["artist-credit"]?.[0]?.artist?.id;const artistInfo=artistId?await musicBrainz("artist/"+artistId,{inc:"url-rels"}):{};const detail=document.createElement("p");detail.textContent=[details.date,details.country,(details["label-info"]||[]).map(x=>x.label?.name).filter(Boolean).join(", "),artistInfo.name,artistInfo.disambiguation,artistInfo.country,artistInfo["life-span"]?.begin].filter(Boolean).join(" · ")||"No additional information.";row.append(detail);if(artistId){const a=document.createElement("a");a.href="https://musicbrainz.org/artist/"+encodeURIComponent(artistId);a.target="_blank";a.rel="noopener noreferrer";a.textContent="Artist profile and biography sources";row.append(a);}}catch(error){status.textContent=error.message;}finally{info.disabled=false;}});row.append(p,apply,link,info);results.append(row);}}
   status.textContent=results.childElementCount?"Review matches before applying.":"No matches found. Try editing the search terms.";
  }catch(error){status.textContent=error.message;}finally{search.disabled=!chosen;}
 });
 pickerLabel.append(picker);picker.onchange=sync;q.onkeydown=event=>{if(event.key==="Enter")search.click();};
 manageMusicPage.append(pickerLabel,q,search,results);
 if(!tracks.length){picker.disabled=true;search.disabled=true;status.textContent="No music tracks were found in your library. Upload or add songs in My Music first.";return;}
 sync();
}
function mmEdit(){
 const status=mmPanel("Edit music metadata"),tracks=[...musicIndex].sort((a,b)=>musicTags(a).artist.localeCompare(musicTags(b).artist)||musicTags(a).title.localeCompare(musicTags(b).title)),selection=new Set(selectedIds());
 const label=document.createElement("label");label.textContent="Choose tracks from My Music";
 const picker=document.createElement("select");picker.multiple=true;picker.size=Math.min(8,Math.max(3,tracks.length));picker.setAttribute("aria-label","Choose tracks to edit metadata");
 for(const file of tracks){const t=musicTags(file);picker.add(new Option(t.artist+" — "+t.title+" ("+file.name+")",file.id));}
 const hint=document.createElement("p");hint.textContent="Select one track to edit its title, or multiple tracks to update shared fields.";
 const fieldsWrap=document.createElement("div");let fields={},chosen=[];
 const save=mmButton("Save metadata",async()=>{
  chosen=tracks.filter(file=>selection.has(file.id));if(!chosen.length)return;save.disabled=picker.disabled=true;let done=0;
  try{const items=chosen.map(file=>{const tags={};for(const [key,input] of Object.entries(fields))if(input.value.trim())tags[key]=input.value.trim();return {id:file.id,version:file.version_id,tags};});
   if(items.length>1){done=await mmBatch("tags",items);}
   else{const file=chosen[0];await request("music-library",{kind:"tags",...items[0],tags:{...musicTags(file),...items[0].tags}});done=1;}
   for(const [i,file] of chosen.entries())musicPrefs.tags[file.id+":"+file.version_id]={...musicTags(file),...items[i].tags};
   status.textContent=done+" tracks saved.";
  }catch(error){status.textContent=done+" saved; "+error.message;}
  finally{saveMusicPrefs();picker.disabled=false;try{await loadFiles();}catch(error){status.textContent+=" Library refresh failed: "+error.message;}renderFields();}
 });
 const renderFields=()=>{
  selection.clear();for(const option of picker.selectedOptions)selection.add(option.value);chosen=tracks.filter(file=>selection.has(file.id));fieldsWrap.replaceChildren();fields={};for(const key of ["title","artist","album","genre","year","track","disc"]){if(key==="title"&&chosen.length!==1)continue;const fieldLabel=document.createElement("label"),input=document.createElement("input");fieldLabel.textContent=key;input.maxLength=250;input.value=chosen.length===1?musicTags(chosen[0])[key]||"":"";fieldLabel.append(input);fieldsWrap.append(fieldLabel);fields[key]=input;}hint.textContent=chosen.length===1?"Editing "+chosen[0].name+". Blank fields preserve existing values.":chosen.length>1?chosen.length+" tracks selected. Only fields you fill in will be changed.":"Select one or more tracks. Select one track to edit its title.";save.disabled=!chosen.length;
 };
 picker.onchange=renderFields;manageMusicPage.append(label,picker,hint,fieldsWrap,save);
 if(!tracks.length){picker.disabled=true;save.disabled=true;status.textContent="No music tracks were found in My Music. Upload or add songs first.";return;}
 const selected=new Set(selectedIds());for(const file of tracks)if(selected.has(file.id))picker.options[[...picker.options].findIndex(o=>o.value===file.id)].selected=true;
 if(!picker.selectedOptions.length&&tracks.length)picker.options[0].selected=true;renderFields();
}

const mmJournal=()=>"zunko-music-organiser:"+musicAccount;
async function mmChildren(parent){const children=[];for(let page=1;;page++){const q=new URLSearchParams({page:String(page)});if(parent)q.set("folder",parent);const r=await request("folders?"+q);children.push(...r.folders);if(!r.hasMore)return children;}}
async function mmFolder(parent,name){let child=(await mmChildren(parent)).find(f=>f.name===name);if(!child){await request("create",{parentId:parent,name});child=(await mmChildren(parent)).find(f=>f.name===name);}if(!child)throw Error("Folder not found: "+name);return child.id;}
function mmSafe(value){return Array.from(String(value||"Unknown")).map(c=>[47,92,58,42,63,34,60,62,124].includes(c.charCodeAt(0))?"-":c).join("").trim().slice(0,100)||"Unknown";}
function mmOrganise(){
 const tracks=[...musicIndex],status=mmPanel("Organise music into Drive folders"),mode=document.createElement("select"),preview=document.createElement("div");
 preview.className="music-organiser-preview";
 for(const [v,l] of [["artist-album","Artist / Album"],["artist","Artist"],["album","Album"],["genre","Genre"],["year","Year"],["decade","Decade"]])mode.add(new Option(l,v));
 const selection=new Set(selectedIds().filter(id=>tracks.some(file=>file.id===id))),selectionBar=document.createElement("div"),trackSearch=document.createElement("input");trackSearch.type="search";trackSearch.placeholder="Filter tracks by title, artist, album or filename";trackSearch.setAttribute("aria-label","Filter tracks to organise");
 selectionBar.className="music-organiser-selection";
 const selectAll=mmButton("Select all",()=>{tracks.forEach(file=>selection.add(file.id));build();}),clear=mmButton("Clear selection",()=>{selection.clear();build();});
 selectionBar.append(trackSearch,selectAll,clear);manageMusicPage.append(selectionBar);
 let plan=[];
 const apply=mmButton("Confirm and move files",async()=>{
  if(!plan.length)return;apply.disabled=true;mode.disabled=true;selectAll.disabled=clear.disabled=true;const journal=[];
  try{if(JSON.parse(localStorage.getItem(mmJournal())||"[]").length)throw Error("Undo the previous organisation first.");const cache=new Map();for(const {file,parts} of plan){let parent=null,path="";for(const name of parts){path+="/"+name;if(!cache.has(path))cache.set(path,await mmFolder(parent,name));parent=cache.get(path);}if(parent===(file.folder_id??null))continue;const entry={id:file.id,from:file.folder_id??null,to:parent};journal.push(entry);localStorage.setItem(mmJournal(),JSON.stringify(journal));await request("move-file",{id:file.id,parentId:parent,expectedParentId:entry.from,preventDuplicate:true});status.textContent="Moved "+journal.length+" tracks";}status.textContent="Organisation finished. "+journal.length+" tracks moved. Undo is available.";
  }catch(e){status.textContent="Stopped: "+e.message;}finally{mode.disabled=false;selectAll.disabled=clear.disabled=false;await loadFiles();build();}
 });
 const build=()=>{
  plan=tracks.filter(file=>selection.has(file.id)).map(file=>{const t=musicTags(file);return {file,parts:["Music",...(mode.value==="artist-album"?[t.artist,t.album]:[groupValue(file,mode.value)])].map(mmSafe)};});
  preview.replaceChildren();const seen=new Set();let duplicates=0;
  const query=trackSearch.value.trim().toLowerCase();for(const file of tracks.filter(file=>!query||[file.name,...Object.values(musicTags(file))].join(" ").toLowerCase().includes(query))){const row=document.createElement("p"),check=document.createElement("input"),text=document.createElement("span");check.type="checkbox";check.checked=selection.has(file.id);check.setAttribute("aria-label","Select "+file.name+" to organise");check.onchange=()=>{if(check.checked)selection.add(file.id);else selection.delete(file.id);build();};const item=plan.find(x=>x.file.id===file.id);text.textContent=item?file.name+" → "+item.parts.join(" / "):file.name+" — not selected";row.append(check,text);preview.append(row);}
  for(const item of plan){const key=[...item.parts,item.file.name].join("/").toLowerCase();if(seen.has(key))duplicates++;seen.add(key);}
  status.textContent=selection.size+" of "+tracks.length+" tracks selected; "+plan.length+" proposed moves; "+duplicates+" duplicate destination names in batch. Existing destination conflicts stop the move.";
  apply.disabled=!plan.length||duplicates>0;
 };
 mode.onchange=build;trackSearch.oninput=build;manageMusicPage.append(mode,preview,apply);
 if(!tracks.length){status.textContent="No music tracks are available in the current Music view.";selectAll.disabled=clear.disabled=apply.disabled=true;return;}
 build();
}

function mmUndo(){const status=mmPanel("Undo music organisation");let entries=[];try{entries=JSON.parse(localStorage.getItem(mmJournal())||"[]");}catch{}status.textContent=entries.length+" recorded moves. New folders are retained.";const b=mmButton("Restore original locations",async()=>{b.disabled=true;let done=0;const remaining=[];for(const entry of [...entries].reverse()){try{await request("move-file",{id:entry.id,parentId:entry.from,expectedParentId:entry.to,preventDuplicate:true});done++;}catch{remaining.push(entry);}}localStorage.setItem(mmJournal(),JSON.stringify(remaining.reverse()));status.textContent=done+" restored; "+remaining.length+" skipped or failed.";b.disabled=false;await loadFiles();});b.disabled=!entries.length;manageMusicPage.append(b);}
manageMusicTools.append(mmButton("Organise music",mmOrganise),mmButton("Edit metadata",mmEdit),mmButton("Undo organisation",mmUndo));

function mmNumberTracks(){const tracks=mmTracks().slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})),status=mmPanel("Number tracks"),start=document.createElement("input"),disc=document.createElement("input"),preview=document.createElement("div");for(const [input,value,label] of [[start,1,"Starting track"],[disc,1,"Disc number"]]){input.type="number";input.min="1";input.max="999";input.value=String(value);input.setAttribute("aria-label",label);const l=document.createElement("label");l.textContent=label;l.append(input);manageMusicPage.append(l);}const valid=()=>Number.isInteger(+start.value)&&Number.isInteger(+disc.value)&&+start.value>=1&&+disc.value>=1&&+disc.value<=999&&+start.value+tracks.length-1<=999;const apply=mmButton("Confirm numbering",async()=>{if(!valid())return;apply.disabled=start.disabled=disc.disabled=true;let done=0;try{for(const f of tracks){const tags={...musicTags(f),track:String(+start.value+done),disc:disc.value};await request("music-library",{kind:"tags",id:f.id,version:f.version_id,tags});musicPrefs.tags[f.id+":"+f.version_id]=tags;done++;}status.textContent=done+" tracks numbered.";}catch(e){status.textContent=done+" saved; "+e.message;}finally{saveMusicPrefs();await loadFiles();start.disabled=disc.disabled=false;}});const build=()=>{preview.replaceChildren();for(const [i,f] of tracks.entries()){const p=document.createElement("p");p.textContent=disc.value+" / "+(+start.value+i)+" — "+f.name;preview.append(p);}apply.disabled=!tracks.length||!valid();status.textContent="Numbering in filename order; review before saving.";};start.oninput=disc.oninput=build;manageMusicPage.append(preview,apply);build();}
function mmArtwork(){const tracks=mmTracks(),status=mmPanel("Album artwork"),input=document.createElement("select");input.add(new Option("Remove custom artwork",""));manageMusicPage.append(input);const local=document.createElement("input");local.type="file";local.accept="image/jpeg,image/png,image/webp";local.setAttribute("aria-label","Upload album artwork");const upload=mmButton("Upload artwork from computer",async()=>{const file=local.files?.[0];if(!file||!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024){status.textContent="Choose a JPEG, PNG or WebP image up to 8 MB.";return;}upload.disabled=save.disabled=true;try{const folder=await mmFolder(null,"Music Artwork");const result=await uploadFile(file,new URLSearchParams({upload:crypto.randomUUID(),folder}));if(!result.file?.id)throw Error("Upload not confirmed");input.add(new Option(file.name,result.file.id));input.value=result.file.id;status.textContent="Artwork uploaded. Select Save artwork to assign it.";}catch(e){status.textContent=e.message;}finally{upload.disabled=false;save.disabled=!tracks.length;}});manageMusicPage.append(local,upload);status.textContent="Choose an image from Photos or upload one for "+tracks.length+" tracks.";const save=mmButton("Save artwork",async()=>{save.disabled=true;let done=0;try{for(const f of tracks){const tags={...musicTags(f),artwork_id:input.value};await request("music-library",{kind:"tags",id:f.id,version:f.version_id,tags});musicPrefs.tags[f.id+":"+f.version_id]=tags;done++;}status.textContent=done+" tracks updated.";await loadFiles();}catch(e){status.textContent=done+" saved; "+e.message;}finally{save.disabled=false;}});save.disabled=true;manageMusicPage.append(save);void(async()=>{try{for(let page=1;;page++){const r=await request("files?"+new URLSearchParams({view:"photos",page:String(page)}));for(const f of r.files.filter(f=>f.image_preview))input.add(new Option(f.name,f.id));if(!r.hasMore)break;}save.disabled=!tracks.length;}catch(e){status.textContent=e.message;}})();}
manageMusicTools.append(mmButton("Album artwork",mmArtwork));

function mmFilenameTemplates(){const tracks=mmTracks(),status=mmPanel("Filename templates"),input=document.createElement("input"),preview=document.createElement("div");input.value="{artist} - {album} - {track} - {title}";input.setAttribute("aria-label","Filename template");let plan=[];const apply=mmButton("Confirm renames",async()=>{apply.disabled=true;input.disabled=true;let done=0;try{done=await mmBatch("rename",plan.map(x=>({id:x.file.id,name:x.name})));status.textContent=done+" renamed.";await loadFiles();}catch(e){status.textContent=done+" renamed; "+e.message;}finally{input.disabled=false;}});const build=()=>{preview.replaceChildren();try{plan=tracks.map(file=>({file,name:metadataFilename(input.value,musicTags(file),file.name)})).filter(x=>x.name!==x.file.name);const seen=new Set();let conflicts=0;for(const x of plan){const key=(x.file.folder_id||"root")+"|"+x.name.toLowerCase();if(seen.has(key)||musicIndex.some(f=>f.id!==x.file.id&&f.folder_id===x.file.folder_id&&f.name.toLowerCase()===x.name.toLowerCase()))conflicts++;seen.add(key);const p=document.createElement("p");p.textContent=x.file.name+" → "+x.name;preview.append(p);}status.textContent=plan.length+" proposed renames; "+conflicts+" known conflicts.";apply.disabled=!plan.length||!!conflicts;}catch(e){status.textContent=e.message;apply.disabled=true;}};input.oninput=build;manageMusicPage.append(input,preview,apply);build();}
function mmCleanup(){const tracks=mmTracks(),status=mmPanel("Duplicates and filename cleanup"),list=document.createElement("div");list.className="music-organiser-preview";manageMusicPage.append(list);const groups=new Map();for(const f of musicIndex){const t=musicTags(f),key=[t.artist,t.title].join("|").toLowerCase();groups.set(key,[...(groups.get(key)||[]),f]);}const add=value=>{const p=document.createElement("p");p.textContent=value;list.append(p);};add("Possible duplicates by artist and title (not proof of identical content):");for(const g of groups.values())if(g.length>1)add(g.map(f=>f.name).join(" / "));add("Proposed filename changes:");const plan=tracks.map(file=>{const t=musicTags(file),ext=file.name.includes(".")?"."+file.name.split(".").pop():"";return {file,name:mmSafe(t.artist+" - "+t.title)+ext};}).filter(x=>x.name!==x.file.name);const seen=new Set();let conflicts=0;for(const x of plan){const key=(x.file.folder_id||"root")+"|"+x.name.toLowerCase();if(seen.has(key)||musicIndex.some(f=>f.id!==x.file.id&&f.folder_id===x.file.folder_id&&f.name.toLowerCase()===x.name.toLowerCase()))conflicts++;seen.add(key);add(x.file.name+" → "+x.name);}status.textContent=plan.length+" renames; "+conflicts+" known conflicts. No files will be deleted.";const apply=mmButton("Confirm renames",async()=>{apply.disabled=true;let done=0;try{done=await mmBatch("rename",plan.map(x=>({id:x.file.id,name:x.name})));status.textContent=done+" renamed.";await loadFiles();}catch(e){status.textContent=done+" renamed; "+e.message;}});apply.disabled=!plan.length||conflicts>0;manageMusicPage.append(apply);}
manageMusicTools.append(mmButton("Duplicates and cleanup",mmCleanup));

function mmRules(){const status=mmPanel("Automatic upload organisation"),select=document.createElement("select");for(const [v,l] of [["off","Off"],["artist","Artist"],["artist-album","Artist / Album"],["album","Album"],["genre","Genre"],["year","Year"],["decade","Decade"]])select.add(new Option(l,v));select.value=musicPrefs.uploadRule||"off";status.textContent="Applies to new audio uploads through Drive or Music. Missing tags use Unknown folders.";manageMusicPage.append(select,mmButton("Save rule",()=>{musicPrefs.uploadRule=select.value;saveMusicPrefs();status.textContent="Rule saved in this browser."}));}
async function mmUploadDestination(file,destination){if(!/\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i.test(file.name))return destination;await musicIdentity();const rule=musicPrefs.uploadRule;if(!rule||rule==="off")return destination;let tags={};if(/\.mp3$/i.test(file.name)){try{tags=parseMusicTags(await file.slice(0,262144).arrayBuffer());}catch{}}const parts=file.name.split(" - ");const t={artist:parts.length>1?parts[0]:"Unknown artist",album:"Unknown album",genre:"Unknown genre",year:"Unknown year",...tags};const values=rule==="artist-album"?[t.artist,t.album]:[rule==="decade"?(/^\d{4}$/.test(t.year)?Math.floor(Number(t.year)/10)*10+"s":"Unknown decade"):t[rule]];let parent=null;for(const name of ["Music",...values].map(mmSafe))parent=await mmFolder(parent,name);return parent;}
manageMusicTools.append(mmButton("Upload rules",mmRules));

function smartTracks(rule,files=musicIndex){const items=[...files],plays=musicPrefs.plays;switch(rule){case "favourites":return items.filter(f=>f.starred);case "unplayed":return items.filter(f=>!plays[f.id]?.count);case "popular":return items.filter(f=>plays[f.id]?.count).sort((a,b)=>plays[b.id].count-plays[a.id].count);case "recent":return items.filter(f=>plays[f.id]?.last).sort((a,b)=>plays[b.id].last-plays[a.id].last);case "added":return items.sort((a,b)=>Date.parse(b.created_at||b.updated_at)-Date.parse(a.created_at||a.updated_at)).slice(0,50);case "incomplete":return items.filter(f=>["artist","album","genre","year"].some(k=>String(musicTags(f)[k]||"Unknown").startsWith("Unknown")));default:return [];}}
function mmSmart(){const status=mmPanel("Smart playlists and virtual collections");status.textContent="Automatically updated collections. No files are moved or duplicated.";for(const [rule,label] of [["favourites","Favourites"],["unplayed","Never played"],["popular","Most played"],["recent","Recently played"],["added","Recently added"],["incomplete","Missing metadata"]]){const row=document.createElement("div");row.className="music-smart-row";const tracks=smartTracks(rule);const title=document.createElement("strong");title.textContent=label+" · "+tracks.length+" tracks";const play=mmButton("Play",()=>{const items=smartTracks(rule).filter(f=>f.playable).map(f=>({...f,audio_metadata:musicTags(f)}));if(items.length){player.playPlaylist(items);mmClose();}});play.disabled=!tracks.some(f=>f.playable);row.append(title,play,mmButton("Browse",()=>{const panel=mmPanel(label);panel.textContent=tracks.length+" tracks";manageMusicPage.append(mmButton("Back to collections",mmSmart));for(const f of tracks){const b=mmButton(f.name,()=>{player.playPlaylist([{...f,audio_metadata:musicTags(f)}]);mmClose();});b.disabled=!f.playable;manageMusicPage.append(b);}}));manageMusicPage.append(row);}}
function mmStatistics(){const status=mmPanel("Music statistics and organisation history");const total=musicIndex.reduce((n,f)=>n+Number(f.bytes||0),0);const counts=[["Tracks",musicIndex.length],["Storage",formatBytes(total)],["Artists",new Set(musicIndex.map(f=>musicTags(f).artist)).size],["Albums",new Set(musicIndex.map(f=>musicTags(f).album)).size],["Recorded plays",musicIndex.reduce((n,f)=>n+Number(musicPrefs.plays[f.id]?.count||0),0)],["Favourites",smartTracks("favourites").length],["Never played",smartTracks("unplayed").length]];status.textContent="Statistics from your current music library and recorded playback.";for(const [label,value] of counts){const row=document.createElement("div");row.className="music-smart-row";row.textContent=label+": "+value;manageMusicPage.append(row);}const h=document.createElement("h3");h.textContent="Latest organisation undo record";manageMusicPage.append(h);let entries=[];try{entries=JSON.parse(localStorage.getItem(mmJournal())||"[]");}catch{}for(const e of entries){const p=document.createElement("p");p.textContent=(musicIndex.find(f=>f.id===e.id)?.name||e.id)+" — original folder "+(e.from||"My Drive")+" → "+e.to;manageMusicPage.append(p);}if(!entries.length){const p=document.createElement("p");p.textContent="No pending organisation undo record in this browser.";manageMusicPage.append(p);}else manageMusicPage.append(mmButton("Undo organisation",mmUndo));}
manageMusicTools.append(mmButton("Smart playlists",mmSmart),mmButton("Library statistics",mmStatistics));
function groupValue(file,mode){const t=musicTags(file);return mode==="decade"?(/^\d{4}$/.test(t.year)?Math.floor(Number(t.year)/10)*10+"s":"Unknown decade"):t[mode];}
function refreshMusicGroups(){const mode=musicMode.value,old=musicGroup.value;musicGroup.replaceChildren(new Option("All",""));if(["artist","album","genre","decade","year"].includes(mode)){for(const value of [...new Set(musicIndex.map(f=>groupValue(f,mode)))].sort())musicGroup.add(new Option(value,value));musicGroup.value=old; }musicGroup.hidden=musicGroup.options.length===1;musicFav.hidden=!["artist","album"].includes(mode)||!musicGroup.value;musicFav.textContent=musicPrefs.groups.includes(mode+":"+musicGroup.value)?"Remove favourite":"Favourite group";}
function filteredMusic(){const mode=musicMode.value,group=musicGroup.value;let items=[...musicIndex];if(mode==="folder")items=items.filter(f=>(f.folder_id??null)===musicFolder);if(group&&["artist","album","genre","decade","year"].includes(mode))items=items.filter(f=>groupValue(f,mode)===group);if(mode==="album"&&musicArtistScope)items=items.filter(f=>musicTags(f).artist===musicArtistScope);if(mode==="starred")items=items.filter(f=>f.starred);if(mode==="groups")items=items.filter(f=>musicPrefs.groups.includes("artist:"+groupValue(f,"artist"))||musicPrefs.groups.includes("album:"+groupValue(f,"album")));if(mode==="added")items.sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at));if(mode==="played")items=items.filter(f=>f.last_opened_at||musicPrefs.plays[f.id]).sort((a,b)=>(musicPrefs.plays[b.id]?.last||Date.parse(b.last_opened_at)||0)-(musicPrefs.plays[a.id]?.last||Date.parse(a.last_opened_at)||0));if(mode==="popular")items=items.filter(f=>musicPrefs.plays[f.id]?.count).sort((a,b)=>musicPrefs.plays[b.id].count-musicPrefs.plays[a.id].count);if(mode==="duplicates"&&!musicServerFiltered){const counts=new Map();for(const f of items)if(f.content_sha256)counts.set(f.content_sha256,(counts.get(f.content_sha256)||0)+1);items=items.filter(f=>counts.get(f.content_sha256)>1);}const q=musicSearch.value.trim().toLowerCase();return q?items.filter(f=>[f.name,...Object.values(musicTags(f))].join(" ").toLowerCase().includes(q)):items;}
musicMode.onchange=()=>{musicArtistScope=null;if(musicMode.value!=="all")musicHomeActive=false;musicGroup.value="";filePage=1;refreshMusicGroups();void loadFiles();};musicGroup.onchange=()=>{filePage=1;refreshMusicGroups();void loadFiles();};musicFav.onclick=()=>{const key=musicMode.value+":"+musicGroup.value;musicPrefs.groups=musicPrefs.groups.includes(key)?musicPrefs.groups.filter(x=>x!==key):[...musicPrefs.groups,key];saveMusicPrefs();void request("music-library",{kind:"groups",groups:musicPrefs.groups}).catch(e=>{musicSummary.textContent=e.message;});refreshMusicGroups();};
function parseMusicTags(bytes){const b=new Uint8Array(bytes),out={};if(b.length<10||String.fromCharCode(...b.slice(0,3))!=="ID3"||![3,4].includes(b[3])||b[5])return out;const sync=(p)=>((b[p]&127)<<21)|((b[p+1]&127)<<14)|((b[p+2]&127)<<7)|(b[p+3]&127);const view=new DataView(b.buffer);const end=Math.min(b.length,10+sync(6));const fields={TIT2:"title",TPE1:"artist",TALB:"album",TCON:"genre",TYER:"year",TDRC:"year",TRCK:"track",TPOS:"disc"};for(let p=10;p+10<=end;){const id=String.fromCharCode(...b.slice(p,p+4));const n=b[3]===4?sync(p+4):view.getUint32(p+4);if(!n||p+10+n>end)break;const v=b.slice(p+10,p+10+n);if(fields[id]&&!b[p+8]&&!b[p+9])try{const text=new TextDecoder(["windows-1252","utf-16","utf-16be","utf-8"][v[0]]||"utf-8").decode(v.slice(1)).replace(/\0/g,"").trim().slice(0,250);if(text)out[fields[id]]=fields[id]==="year"?text.slice(0,4):text;}catch{}p+=10+n;}return out;}
musicScan.onclick=async()=>{
  if(!musicAllowed("management"))return;
  const owner=musicAccount, tracks=mmTracks();
  musicScan.disabled=true;
  let done=0,changed=0,failed=0;
  try{
    for(const f of tracks){
      if(owner!==musicAccount||!musicView)break;
      try{
        const result=await request("music-library",{kind:"scan",id:f.id,version:f.version_id});
        if(owner!==musicAccount)break;
        musicPrefs.tags[f.id+":"+f.version_id]=result.tags;
        if(result.changed)changed++;
      }catch(error){failed++;if(error.status===429)break;}
      musicSummary.textContent="Checked "+(++done)+" of "+tracks.length+" · Updated "+changed+" · Unavailable "+failed;
    }
    if(owner===musicAccount&&musicView){
      refreshMusicGroups();
      await loadFiles();
      fileMessage.textContent="Checked "+done+" of "+tracks.length+" · Updated "+changed+" · Unavailable "+failed;
    }
  }finally{musicScan.disabled=false;}
};
function recordMusicPlay(id){if(!musicAccount||!id||!musicFeatures.musicHistory)return;const previous=musicPrefs.plays[id];if(previous&&Date.now()-previous.last<30000)return;const playedAt=new Date().toISOString();musicPrefs.plays[id]={count:(previous?.count||0)+1,last:Date.now()};musicPrefs.history=[{file_id:id,played_at:playedAt},...(musicPrefs.history||[])].slice(0,500);saveMusicPrefs();void request("music-library",{kind:"play",id}).catch(e=>{musicSummary.textContent=e.message;});}
document.querySelector("#track-audio").addEventListener("playing",()=>{const id=new URL(document.querySelector("#track-audio").src,location.origin).searchParams.get("id");recordMusicPlay(id);});
document.addEventListener("zunko-music-track-playing",event=>recordMusicPlay(event.detail?.id));
const videoDashboard=document.createElement("section");videoDashboard.className="video-dashboard";videoDashboard.hidden=true;videoTools.before(videoDashboard);
const photoTools=document.createElement("div");photoTools.className="video-browse-tools photo-browse-tools";const photoSearch=document.createElement("input");photoSearch.type="search";photoSearch.placeholder="Search photos and folders";photoSearch.maxLength=200;photoSearch.setAttribute("aria-label","Search photos");const photoKind=document.createElement("select");photoKind.setAttribute("aria-label","Photo type");for(const [v,l] of [["all","All media"],["image","Photos only"],["video","Videos"]])photoKind.add(new Option(l,v));const photoCollection=document.createElement("select");photoCollection.setAttribute("aria-label","Photo collection");for(const [v,l] of [["all","All photos"],["recent","Recently viewed"],["starred","Favourites"],["tagged","Tagged"]])photoCollection.add(new Option(l,v));photoTools.append(photoSearch,photoKind,photoCollection);videoTools.after(photoTools);photoTools.hidden=!photosView;let photoSearchTimer;function refreshPhotoBrowse(){if(!photosView)return;filePage=1;params.set("filesPage","1");if(photoSearch.value.trim())params.set("photoQuery",photoSearch.value.trim());else params.delete("photoQuery");params.set("photoKind",photoKind.value);params.set("photoCollection",photoCollection.value);history.replaceState(null,"","/drive?"+params);void loadFiles().catch(e=>{fileMessage.textContent=e.message;});}photoSearch.addEventListener("input",()=>{clearTimeout(photoSearchTimer);photoSearchTimer=setTimeout(refreshPhotoBrowse,250);});photoKind.addEventListener("change",refreshPhotoBrowse);photoCollection.addEventListener("change",refreshPhotoBrowse);
const videoNav=document.createElement("nav");videoNav.className="video-dedicated-nav";videoNav.hidden=true;videoNav.setAttribute("aria-label","Video library");document.querySelector(".sidebar").prepend(videoNav);
const photoDashboard=document.createElement("section");photoDashboard.className="video-dashboard photo-dashboard";photoDashboard.hidden=true;photoTools.before(photoDashboard);const photoNav=document.createElement("nav");photoNav.className="video-dedicated-nav photo-dedicated-nav";photoNav.hidden=true;photoNav.setAttribute("aria-label","Photos library");document.querySelector(".sidebar").prepend(photoNav);
const videoSymbols={home:"M3 10l9-7 9 7v10H3z M9 20v-7h6v7",all:"M3 4h18v16H3z M10 8l6 4-6 4z",recent:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2",starred:"m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",playlist:"M3 6h14 M3 12h14 M3 18h9 M17 15l5 3-5 3z"};
function videoIcon(key){const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))s.setAttribute(k,v);p.setAttribute("d",videoSymbols[key]||videoSymbols.all);s.append(p);return s;}
function renderPhotoDashboard(files){photoDashboard.hidden=!photosView;photoNav.hidden=!photosView;document.querySelector(".app-shell").classList.toggle("photo-dashboard-active",photosView);if(!photosView)return;photoDashboard.replaceChildren();photoNav.replaceChildren();const make=(tag,cls,label)=>{const e=document.createElement(tag);e.className=cls;if(label)e.textContent=label;return e;};const button=(key,label,fn)=>{const b=make("button","video-dashboard-button",label);b.type="button";b.append(videoIcon(key));b.onclick=fn;return b;};const choose=value=>{photoCollection.value=value;refreshPhotoBrowse();};const title=make("h2","","My Photos");title.prepend(videoIcon("home"));photoNav.append(title);const menuToggle=make("button","workspace-mobile-menu-toggle","Photos menu ▾");menuToggle.type="button";menuToggle.setAttribute("aria-expanded","false");const options=make("div","workspace-mobile-menu-options");menuToggle.setAttribute("aria-controls","drive-photos-menu-options");options.id="drive-photos-menu-options";menuToggle.dataset.menuLabel="Photos";menuToggle.setAttribute("aria-controls","drive-photos-menu-options");photoNav.append(menuToggle,options);for(const [key,label] of [["all","All photos"],["recent","Recently viewed"],["starred","Favourites"],["tagged","Tagged"]]){const b=button(key,label,()=>choose(key));b.setAttribute("aria-pressed",String(photoCollection.value===key));options.append(b);}const back=make("a","","Back to My Drive");back.href="/drive";options.append(back);const hero=make("div","video-dashboard-hero photo-dashboard-hero"),intro=make("div","");intro.append(make("h2","","OneDock Photos"),make("p","","Keep your photos together. Browse, organise and share your photo library."));const actions=make("div","video-dashboard-shortcuts");actions.append(button("recent","Recently viewed",()=>choose("recent")),button("starred","Favourites",()=>choose("starred")));hero.append(intro,actions);photoDashboard.append(hero);const summary=make("div","video-dashboard-summary");summary.append(videoIcon("all"),make("strong","",files.length+" photos on this page"),make("span","","Select a thumbnail to preview"));photoDashboard.append(summary);const section=make("section","video-resume photo-gallery-intro");section.append(make("h3","","Your photo library"),make("p","","Your images appear below as a visual gallery. Choose any thumbnail to open it."));photoDashboard.append(section);}
function renderVideoDashboard(files){videoDashboard.hidden=!videosView;videoNav.hidden=!videosView;document.querySelector(".app-shell").classList.toggle("video-dashboard-active",videosView);if(!videosView)return;videoDashboard.replaceChildren();videoNav.replaceChildren();const make=(tag,cls,label)=>{const e=document.createElement(tag);e.className=cls;if(label)e.textContent=label;return e;};const button=(key,label,fn)=>{const b=make("button","video-dashboard-button");b.type="button";b.append(videoIcon(key),document.createTextNode(label));b.onclick=fn;return b;};const choose=key=>{videoFilter.value=key;refreshVideoBrowse();};const title=make("h2","","My Videos");title.prepend(videoIcon("home"));videoNav.append(title);const videoToggle=make("button","workspace-mobile-menu-toggle","Videos menu ▾");videoToggle.type="button";videoToggle.setAttribute("aria-expanded","false");const videoOptions=make("div","workspace-mobile-menu-options");videoToggle.setAttribute("aria-controls","drive-videos-menu-options");videoOptions.id="drive-videos-menu-options";videoToggle.dataset.menuLabel="Videos";videoNav.append(videoToggle,videoOptions);for(const [key,label] of [["all","All videos"],["recent","Recently accessed"],["starred","Favourites"],["playlist","Playlists"]]){const b=button(key,label,()=>{if(key==="playlist")openPlaylists.click();else{playlists.close();choose(key);}});b.setAttribute("aria-pressed",String(playlists.isOpen()?key==="playlist":videoFilter.value===key));videoOptions.append(b);}const back=make("a","","Back to My Drive");back.href="/drive";videoOptions.append(back);const hero=make("div","video-dashboard-hero"),intro=make("div","");intro.append(make("h2","","Your videos. Your cinema."),make("p","","Watch, organise and share your personal video library."));const shortcuts=make("div","video-dashboard-shortcuts");shortcuts.append(button("recent","Recently accessed",()=>choose("recent")),button("starred","Favourites",()=>choose("starred")),button("playlist","Playlists",()=>openPlaylists.click()));hero.append(intro,shortcuts);videoDashboard.append(hero);const summary=make("div","video-dashboard-summary");summary.append(videoIcon("all"),make("strong","",files.length+" videos on this page"),make("span","","Select a thumbnail to watch"));videoDashboard.append(summary);const resume=make("section","video-resume");resume.append(make("h3","","Continue watching"));const cards=make("div","video-resume-cards");cards.tabIndex=0;cards.setAttribute("role","region");cards.setAttribute("aria-label","Continue watching videos, scroll horizontally");for(const file of files.filter(f=>f.video_playable)){let seconds=0;try{seconds=Number(localStorage.getItem("zunko-position:video:"+file.id));}catch{}if(!Number.isFinite(seconds)||seconds<5)continue;const card=make("div","video-resume-card"),art=fileArtwork(file),play=button("all","Resume at "+Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0"),()=>videos.openFile(file,play));art.addEventListener("click",()=>videos.openFile(file,play));card.append(art,make("strong","",file.name),play);cards.append(card);if(cards.children.length>=20)break;}if(cards.children.length){resume.append(cards);videoDashboard.append(resume);}else{resume.append(make("p","","Partially watched videos on this page will appear here."));videoDashboard.append(resume);}
const recent=make("section","video-resume"),recentHead=make("div","video-section-head");recentHead.append(make("h3","","Recently added"),button("all","Browse library",()=>fileList.scrollIntoView({block:"start",behavior:"smooth"})));recent.append(recentHead);const strip=make("div","video-recent-strip");for(const file of [...files].filter(f=>f.video_playable).sort((a,b)=>Date.parse(b.created_at||b.updated_at)-Date.parse(a.created_at||a.updated_at)).slice(0,8)){const card=make("div","video-resume-card"),art=fileArtwork(file),play=button("all",file.name,()=>videos.openFile(file,play));art.addEventListener("click",()=>videos.openFile(file,play));card.append(art,play);strip.append(card);}if(!strip.children.length)strip.append(make("p","","No videos in this view."));recent.append(strip);videoDashboard.append(recent);
const playlistSection=make("section","video-resume"),ph=make("div","video-section-head");ph.append(make("h3","","Video playlists"),button("playlist","Manage playlists",()=>openPlaylists.click()));playlistSection.append(ph);const tiles=make("div","video-playlist-tiles");playlistSection.append(tiles);videoDashboard.append(playlistSection);void (async()=>{try{const data=await request("playlists?kind=video");if(!tiles.isConnected)return;for(const item of data.playlists.slice(0,6)){const b=button("playlist",item.name,async()=>{b.disabled=true;try{const p=await request("playlist?"+new URLSearchParams({id:item.id}));if(!tiles.isConnected)return;const playable=p.items.filter(x=>x.available);if(playable.length)videos.playPlaylist(playable);else openPlaylists.click();}catch(e){b.title=e.message;openPlaylists.click();}finally{b.disabled=false;}});b.classList.add("video-playlist-card");tiles.append(b);}if(!tiles.children.length)tiles.append(make("p","","Create a playlist to organise your videos."));}catch(e){if(tiles.isConnected)tiles.append(make("p","","Unable to load playlists."));}})();
for(const preview of videoDashboard.querySelectorAll("video[data-preview]")){preview.src=preview.dataset.preview;}
}
async function loadFiles() {
  const loadSequence=++fileLoadSequence;
  videoTools.hidden=!videosView;photoTools.hidden=!photosView;
  if(!videosView)renderVideoDashboard([]);if(!photosView)renderPhotoDashboard([]);
  const revision = viewRevision;
  const query = new URLSearchParams({page: filePage});
  if (trashView || mediaView) query.set("view", params.get("view"));
  if (musicView) query.set("page", "1");
  else if (parentId) query.set("folder", parentId);
  if (sortControl.value) query.set("sort", sortControl.value);
  if(videosView){query.set("q",videoSearch.value);query.set("starred",String(videoFilter.value==="starred"));query.set("recent",String(videoFilter.value==="recent"));}
  if(photosView){query.set("q",photoSearch.value);query.set("kind",photoKind.value);query.set("photoFilter",photoCollection.value==="starred"?"all":photoCollection.value);query.set("starred",String(photoCollection.value==="starred"));}
  let {files, hasMore} = await request("files?" + query);
  if(loadSequence!==fileLoadSequence||revision!==viewRevision)return;
  if(mediaView && !files.length && filePage>1){filePage=1;params.delete("filesPage");return loadFiles();}
  musicLibrary.hidden=!musicView;if(!musicView)document.querySelector(".app-shell").classList.remove("music-home-active");
  musicLibrary.hidden=!musicView;if(!musicView){document.querySelector(".app-shell").classList.remove("music-home-active");document.body.classList.remove("music-landing-compact");}
  if(musicView){try{await musicIdentity();}catch(error){console.warn("Music preferences unavailable; loading files independently",error);}musicServerFiltered=Boolean(musicSearch.value.trim())||musicMode.value==="duplicates";let musicLoadWarning="";if(musicServerFiltered){musicIndex=files; }else{const all=[...files];for(let p=2;;p++){const q=new URLSearchParams({view:"music",page:String(p),sort:sortControl.value});try{const result=await request("files?"+q);if(revision!==viewRevision||loadSequence!==fileLoadSequence)return;all.push(...result.files);if(!result.hasMore)break;}catch(error){console.warn("Additional Music pages unavailable; showing the tracks already loaded",error);musicLoadWarning=" · Some tracks could not be loaded";break;}}musicIndex=all;}refreshMusicGroups();const filtered=filteredMusic();if(!musicServerFiltered){const musicPageSize=25;files=filtered.slice((filePage-1)*musicPageSize,filePage*musicPageSize);hasMore=filtered.length>filePage*musicPageSize;}musicSummary.textContent=(musicServerFiltered?files.length+" matching tracks":musicIndex.length+" tracks")+" · "+new Set(musicIndex.map(f=>musicTags(f).artist)).size+" artists · "+new Set(musicIndex.map(f=>musicTags(f).album)).size+" albums · "+formatBytes(musicIndex.reduce((n,f)=>n+Number(f.bytes),0))+(musicLoadWarning||"");}
  if (revision !== viewRevision||loadSequence!==fileLoadSequence) return;
  videoPreviews?.disconnect();
  fileList.replaceChildren();
  detailFiles.clear();
  selections.clear();
  player.setTracks((musicView?filteredMusic():files).filter(file => file.playable).map(file=>musicView?{...file,audio_metadata:musicTags(file)}:file));
  if(musicView){try{renderMusicHome();}catch(error){console.warn("Music dashboard unavailable",error);musicHome.hidden=true;document.querySelector(".app-shell").classList.remove("music-home-active");}}
  videos.setFiles(files.filter(file => file.video_playable));
  try{renderVideoDashboard(files);}catch(error){console.warn("Video dashboard unavailable",error);videoDashboard.hidden=true;}try{renderPhotoDashboard(files);}catch(error){console.warn("Photos dashboard unavailable",error);photoDashboard.hidden=true;}
  previews.setFiles(files);
  const requestedOpen=params.get("open");
  for (const file of files) {
    const row = document.createElement("li");
    row.className = "file-row";
    const meta = document.createElement("div");
    meta.className = "file-meta";
    const actions = document.createElement("div");
    actions.className = "file-actions";
    const artwork = fileArtwork(file);
    const open = trashView ? null : fileOpener(file);
    const title = fileTitle(file, open);
    if(requestedOpen===file.id){row.dataset.dashboardTarget="true";if(open)row.addEventListener("zunko-open",()=>open(title),{once:true});}
    if (open) {
      artwork.addEventListener("click", () => open(title));
      artwork.classList.add("file-art--opens");
      if(officeKindForFile(file)){const preview=document.createElement("button");preview.textContent="Preview";preview.onclick=()=>void previewOffice(file);actions.append(preview);}
      const mediaAction=officeKindForFile(file)?officeOpenButton(file):file.playable?(musicView?player.button(file):null):file.video_playable?videos.button(file):previews.button(file);if(mediaAction)actions.append(mediaAction);
    }
    const officeLink = trashView ? null : officePreviewLink(file);
    if (officeLink) actions.append(officeLink);
    const size = document.createElement("span");
    size.className = "file-size";
    size.textContent = formatBytes(file.bytes);
    meta.append(title, size);
    if(videosView){const details=document.createElement("small");details.className="video-file-meta";details.textContent=file.updated_at?new Date(file.updated_at).toLocaleDateString("en-GB"):"";meta.append(details);}
    if(musicView){const t=musicTags(file);title.textContent=t.title;title.title=file.name;const details=document.createElement("small");details.className="music-track-artist";details.textContent=t.artist;details.title=[t.artist,t.album,t.genre,t.year].join(" · ");meta.append(details);const album=document.createElement("small");album.className="music-track-album";album.textContent=t.album==="Unknown album"?"":t.album;album.title=t.album;meta.append(album);const query=encodeURIComponent(`${t.artist} ${t.title}`.trim());const services=document.createElement("span");services.className="music-service-links";for(const [label,href] of [["Spotify",`https://open.spotify.com/search/${query}`],["Apple",`https://music.apple.com/search?term=${query}`],["YouTube",`https://music.youtube.com/search?q=${query}`]]){const a=document.createElement("a");a.href=href;a.target="_blank";a.rel="noopener noreferrer";a.textContent=label;a.title=`Find ${t.title} on ${label}`;services.append(a);}meta.append(services);}
    if (trashView) actions.append(fileButton("restore-file", file));
    else {
      makeFileDraggable(row, file);
      const shortcuts = document.createElement("div");
      shortcuts.className = "file-shortcuts";
      shortcuts.setAttribute("role", "group");
      shortcuts.setAttribute("aria-label", "Actions for " + file.name);
      if (file.playable || file.video_playable) {
        shortcuts.append(fileActionIcon(playlists.button(file.playable ? "audio" : "video", file), "playlist"));
      }
      shortcuts.append(
        starButton(file),
        fileActionIcon(shareButton(file), "share"),
        fileActionIcon(versions.button(file), "versions"),
        fileActionIcon(fileButton("rename-file", file), "rename"),
        fileActionIcon(moveButton("file", file), "move"),
        fileActionIcon(fileButton("trash-file", file), "trash"),
      );
      if(!musicView){meta.append(shortcuts);actions.append(downloadLink(file));}else{actions.append(starButton(file),actionMenu(file.name,playlists.button("audio",file),shareButton(file),downloadLink(file),versions.button(file),fileButton("rename-file",file),moveButton("file",file),fileButton("trash-file",file)));}
    }
    const selection = document.createElement("div");
    selection.className = "file-selection";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.setAttribute("aria-label", "Select " + file.name);
    checkbox.addEventListener("change", updateSelection);
    selections.set(file.id, checkbox);
    const ext=file.name.split(".").pop().toLowerCase();const fileKind=file.image_preview?"image":file.playable?"audio":file.video_playable?"video":/^(xlsx?|csv|ods)$/.test(ext)?"sheet":/^(pptx?|odp)$/.test(ext)?"slides":/^(zip|rar|7z|tar|gz)$/.test(ext)?"archive":/^(pdf|docx?|txt|odt)$/.test(ext)?"document":"file";row.dataset.kind=fileKind;const typeIcon=icon(fileKind);typeIcon.classList.add("drive-type-icon");selection.append(checkbox,typeIcon,meta);
    if(videosView){actions.append(actionMenu(file.name,playlists.button("video",file),starButton(file),shareButton(file),downloadLink(file),versions.button(file),fileButton("rename-file",file),moveButton("file",file),fileButton("trash-file",file)));}
    if(!mediaView){
      const type=document.createElement("span"),modified=document.createElement("span");type.className="drive-file-type";modified.className="drive-file-date";type.textContent=file.name.includes(".")?file.name.split(".").pop().toUpperCase():"File";modified.textContent=file.updated_at?new Date(file.updated_at).toLocaleDateString("en-GB"):"—";
      const details=document.createElement("button");details.type="button";details.textContent="Details";details.onclick=()=>{for(const box of selections.values())box.checked=false;checkbox.checked=true;updateSelection();setDetails(true);};
      const menuItems=[];if(open){const b=document.createElement("button");b.textContent="Open";b.onclick=()=>open(title);menuItems.push(b);}
      if(!trashView){menuItems.push(shareButton(file),downloadLink(file),copyButton(file),moveButton("file",file),fileButton("rename-file",file),starButton(file),versions.button(file),details,fileButton("trash-file",file));}else menuItems.push(details,fileButton("restore-file",file));
      actions.append(actionMenu(file.name,...menuItems));meta.append(type,modified);row.dataset.fileId=file.id;detailFiles.set(file.id,file);
    }
    row.append(artwork, selection, actions);
    if (row.draggable) {
      for (const element of row.querySelectorAll("a, img")) element.draggable = false;
    }
    fileList.append(row);
  }
  loadVisiblePreviews();
  document.querySelector("#file-controls").hidden = false;
  viewControls.hidden = trashView || photosView || !files.length;
  deleteTrash.disabled = !files.length && filePage === 1;
  fileCount.hidden = !files.length;
  fileCount.textContent = (hasMore || filePage > 1 ? "Page " + filePage + " · " : "") + files.length + (files.length === 1 ? " file" : " files");
  document.querySelector("#bulk-controls").hidden = !files.length;
  updateSelection();
  fileMessage.textContent = files.length ? "" : trashView ? "No files in Trash on this page." : musicView ? "No tracks yet on this page. Upload music to get started." : videosView ? "No videos yet on this page. Upload a video to get started." : photosView ? "No photos yet on this page. Choose files to add images to your library." : "No files on this page.";
  const pageLabel = "Page " + filePage;
  for (const [box, previousId, nextId, labelId] of [
    ["#file-pages", "#previous-file-page", "#next-file-page", "#file-page-label"],
    ["#file-pages-bottom", "#previous-file-page-bottom", "#next-file-page-bottom", "#file-page-label-bottom"],
  ]) {
    const previous = document.querySelector(previousId);
    const next = document.querySelector(nextId);
    const label = document.querySelector(labelId);
    if (!previous || !next) continue;
    previous.hidden = filePage === 1;
    if (filePage > 1) previous.href = fileLink(filePage - 1);
    next.hidden = !hasMore;
    if (hasMore) next.href = fileLink(filePage + 1);
    if (label) label.textContent = pageLabel;
    document.querySelector(box).hidden = filePage === 1 && !hasMore;
  }
}

async function uploadFile(file, query, progress, signal) {
  if (file.size > 1024 * 1024 * 1024) throw new Error("Choose a file up to 1 GB.");
  const headers = {"Content-Type": "application/octet-stream"};
  if (!query.has("replace")) headers["X-Zunko-File-Name"] = encodeURIComponent(file.name);
  if (progress) {
    try {
      return await uploadBinary("/api/account/drive/upload?" + query, file, headers, {progress, signal});
    } catch (error) {
      if (error.status === 401) location.replace(signInUrl);
      throw error;
    }
  }
  const response = await fetch("/api/account/drive/upload?" + query, {method: "POST", headers, body: file});
  if (response.status === 401) {
    location.replace(signInUrl);
    throw new Error("Sign in to continue.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

const versions = versionHistory({
  request, uploadFile, formatBytes, downloadLink,
  refresh: () => Promise.all([loadFiles(), loadUsage()]),
  onClose: () => fileHeading.focus(),
});

bindUploadQueue({
  form: uploadForm,
  dropzone,
  getDestination: () => parentId,
  getDestinationName: () => parentId ? heading.textContent : "My Drive",
  async upload(file, id, destination, progress, signal) {
    destination=await mmUploadDestination(file,destination);
    if (file.size > 8 * 1024 * 1024) return uploadResumable(file, id, destination, progress, signal);
    const query = new URLSearchParams({upload: id});
    if (destination) query.set("folder", destination);
    return uploadFile(file, query, progress, signal);
  },
  refresh: () => Promise.all([loadFiles(), loadUsage()]),
});

const moveDialog = document.querySelector("#move-dialog");
const moveStatus = document.querySelector("#move-status");
const moveFolders = document.querySelector("#move-folders");
const moveConfirm = document.querySelector("#move-confirm");
const moveUp = document.querySelector("#move-up");
const movePrev = document.querySelector("#move-prev");
const moveNext = document.querySelector("#move-next");
const moveCancel = document.querySelector("#move-cancel");
let moveSelection;
let moveDestination;
let moveSequence = 0;
let moving = false;

async function browseDestination(id, page = 1) {
  const sequence = ++moveSequence;
  moveDestination = undefined;
  moveConfirm.disabled = moveUp.disabled = movePrev.disabled = moveNext.disabled = true;
  movePrev.hidden = moveNext.hidden = true;
  moveFolders.replaceChildren();
  moveStatus.dataset.error = "false";
  moveStatus.textContent = "Loading folders…";
  const query = new URLSearchParams({page});
  if (id) query.set("folder", id);
  try {
    const result = await request("folders?" + query);
    if (sequence !== moveSequence || !moveDialog.open) return;
    const {folder} = result;
    moveDestination = folder?.id ?? null;
    const destinationLabel = document.querySelector("#move-destination");
    destinationLabel.textContent =
      ["OneDock Drive", ...result.breadcrumbs.map(crumb => crumb.name)].join(" / ");
    moveUp.disabled = !folder;
    moveUp.onclick = () => browseDestination(folder?.parent_id ?? null);
    movePrev.hidden = page === 1;
    movePrev.disabled = page === 1;
    movePrev.onclick = () => browseDestination(id, page - 1);
    moveNext.hidden = !result.hasMore;
    moveNext.disabled = !result.hasMore;
    moveNext.onclick = () => browseDestination(id, page + 1);
    const original = moveSelection.original;
    moveConfirm.disabled = !moveSelection.copy && moveDestination === original;
    for (const child of result.folders) {
      if (moveSelection.kind === "folder" && child.id === moveSelection.item.id) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = child.name;
      button.addEventListener("click", () => browseDestination(child.id));
      moveFolders.append(button);
    }
    moveStatus.textContent = moveFolders.childElementCount ? "" : "No subfolders on this page.";
    destinationLabel.focus();
  } catch (error) {
    if (sequence !== moveSequence) return;
    moveStatus.dataset.error = "true";
    moveStatus.textContent = error.message;
  }
}

function openMove(selection) {
  moveSelection = selection;
  moveConfirm.textContent=selection.copy?"Copy here":"Move here";
  document.querySelector("#move-heading").textContent = selection.heading;
  document.querySelector("#move-name").textContent = selection.name;
  document.querySelector("#move-destination").textContent = "";
  moveDialog.showModal();
  void browseDestination(null);
}

function moveButton(kind, item) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Move";
  button.setAttribute("aria-label", "Move " + item.name);
  button.addEventListener("click", () => openMove({
    kind, item, name: item.name, heading: "Move " + kind,
    original: item.parent_id ?? item.folder_id ?? null,
  }));
  return button;
}

function copyButton(file){const b=document.createElement("button");b.type="button";b.textContent="Copy to folder";b.onclick=()=>openMove({kind:"files",copy:true,ids:[file.id],name:file.name,heading:"Copy file"});return b;}
bulkCopy.addEventListener("click",()=>{const ids=selectedIds();if(!trashView&&ids.length)openMove({kind:"files",copy:true,ids,name:ids.length+" selected files",heading:"Copy selected files"});});
bulkMove.addEventListener("click", () => {
  const ids = selectedIds();
  if (trashView || !ids.length) return;
  openMove({
    kind: "files", ids, heading: "Move selected files",
    name: ids.length === 1 ? "1 selected file" : ids.length + " selected files",
    original: mediaView ? undefined : parentId,
  });
});

moveCancel.addEventListener("click", () => moveDialog.close());
moveDialog.addEventListener("cancel", event => {
  if (moving) event.preventDefault();
});
moveConfirm.addEventListener("click", async () => {
  const {kind, item, ids, copy} = moveSelection;
  const revision = viewRevision;
  const buttons = [...moveDialog.querySelectorAll("button")].filter(button => !button.disabled);
  buttons.forEach(button => {button.disabled = true;});
  moving = true;
  moveStatus.dataset.error = "false";
  moveStatus.textContent = copy?"Copying…":"Moving…";
  try {
    const payload = kind === "files" ? {ids} : {id: item.id};
    await request(copy?"copy-files":"move-" + kind, {...payload, parentId: moveDestination});
  } catch (error) {
    moveStatus.dataset.error = "true";
    moveStatus.textContent = error.message;
    return;
  } finally {
    buttons.forEach(button => {button.disabled = false;});
    moving = false;
  }
  moveDialog.close();
  if (revision !== viewRevision) return;
  const alert = kind === "folder" ? message : fileMessage;
  const label = copy ? ids.length+" file(s) copied." : kind === "folder" ? "Folder moved." : ids?.length > 1 ? ids.length + " files moved." : "File moved.";
  if (kind === "folder") sidebarFolders.refresh();
  try {
    await (kind === "folder" ? loadFolders() : loadFiles());
    alert.textContent = label;
  } catch {
    alert.textContent = label + " Refresh to reload the list.";
  }
  alert.dataset.error = "false";
  (kind === "folder" ? heading : fileHeading).focus();
});

const searchForm = document.querySelector("#search-form");
const searchResults = document.querySelector("#search-results");
const searchHeading = document.querySelector("#search-heading");
const searchStatus = document.querySelector("#search-status");
const searchList = document.querySelector("#search-list");
const searchPrev = document.querySelector("#previous-search-page");
const searchNext = document.querySelector("#next-search-page");
const driveBrowser = document.querySelector("#drive-browser");
let searchTerm = "";
let searchFilters = {};
let searchSequence = 0;

async function showSearch(page = 1) {
  const sequence = ++searchSequence;
  searchResults.hidden = false;
  driveBrowser.hidden = true;
  searchHeading.textContent = searchFilters.starred === "true" ? "Starred files" : searchFilters.recent === "true" ? "Recent files" : searchTerm ? "Results for “" + searchTerm + "”" : "Filtered results";
  searchHeading.focus();
  searchStatus.dataset.error = "false";
  searchStatus.textContent = "Searching…";
  searchList.replaceChildren();
  document.querySelector("#search-pages").hidden = true;
  try {
    const {hits, hasMore} = await request("search", {q: searchTerm, page, ...searchFilters});
    if (sequence !== searchSequence) return;
    for (const hit of hits) {
      const row = document.createElement("li");
      const title = document.createElement("span");
      const open = fileOpener(hit);
      title.append(fileTitle(hit, open), document.createTextNode(" · " + (hit.parent_name ?? "OneDock Drive")));
      const link = document.createElement("a");
      link.href = driveLink(hit.kind === "folder" ? hit.id : hit.parent_id);
      link.textContent = hit.kind === "folder" ? "Open folder" : "Open location";
      link.setAttribute("aria-label", link.textContent + " for " + hit.name);
      const actions = document.createElement("div");
      actions.className = "file-actions";
      if (hit.kind === "file") {
        actions.append(starButton(hit, () => searchFilters.starred === "true" ? showSearch(page) : undefined), downloadLink(hit));
        const officeLink = officePreviewLink(hit);
        if (officeLink) actions.append(officeLink);
      }
      actions.append(link);
      row.append(title, actions);
      searchList.append(row);
    }
    searchStatus.textContent = hits.length ? "" : "No matches on this page.";
    searchPrev.hidden = page === 1;
    searchPrev.onclick = () => showSearch(page - 1);
    searchNext.hidden = !hasMore;
    searchNext.onclick = () => showSearch(page + 1);
    document.querySelector("#search-pages").hidden = page === 1 && !hasMore;
  } catch (error) {
    if (sequence !== searchSequence) return;
    searchStatus.dataset.error = "true";
    searchStatus.textContent = error.message;
  }
}

const filterToggle = document.querySelector("#filter-toggle");
const filterPanel = document.querySelector("#filter-panel");
function setFiltersOpen(open) {
  filterPanel.hidden = !open;
  filterToggle.setAttribute("aria-expanded", String(open));
}
filterToggle.addEventListener("click", () => setFiltersOpen(filterPanel.hidden));
document.addEventListener("click", event => {
  if (!filterPanel.hidden && !event.target.closest(".search-filters")) setFiltersOpen(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !filterPanel.hidden) {
    setFiltersOpen(false);
    filterToggle.focus();
  }
});
searchForm.addEventListener("submit", event => {
  event.preventDefault();
  const input = searchForm.elements.q;
  searchTerm = input.value.trim();
  searchFilters = {type: searchForm.elements.type.value, scope: searchForm.elements.scope.value, days: searchForm.elements.days.value, folder: parentId || ""};
  setFiltersOpen(false);
  void showSearch();
});
document.querySelector("#recent-files").addEventListener("click", () => {
  searchTerm = "";
  searchFilters = {recent: "true"};
  void showSearch();
});

document.querySelector("#starred-files").addEventListener("click", () => {
  searchTerm = "";
  searchFilters = {starred: "true"};
  void showSearch();
});

async function showSharedLinks(page = 1) {
  const sequence = ++searchSequence;
  searchResults.hidden = false;
  driveBrowser.hidden = true;
  searchHeading.textContent = "Shared links";
  searchHeading.focus();
  searchList.replaceChildren();
  searchStatus.dataset.error = "false";
  searchStatus.textContent = "Loading active links…";
  document.querySelector("#search-pages").hidden = true;
  try {
    const {links, hasMore} = await request("shared-links", {page});
    if (sequence !== searchSequence) return;
    for (const item of links) {
      const row = document.createElement("li");
      const info = document.createElement("span");
      info.textContent = item.name + " · " + (item.folder_name || "My Drive") + " · Expires " + new Date(item.expires_at).toLocaleString() + " · Downloads issued: " + item.download_count + (item.download_limit ? "/" + item.download_limit : "") + (item.password_protected ? " · Password protected" : "");
      const actions = document.createElement("div");
      actions.className = "file-actions";
      const location = document.createElement("a");
      location.href = driveLink(item.folder_id);
      location.textContent = "Open location";
      const action = (label, work) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.setAttribute("aria-label", label + " for " + item.name);
        button.addEventListener("click", async () => {
          for (const control of actions.querySelectorAll("button")) control.disabled = true;
          try { await work(); } catch (error) {
            if (sequence === searchSequence) { searchStatus.dataset.error = "true"; searchStatus.textContent = error.message; }
          } finally { for (const control of actions.querySelectorAll("button")) control.disabled = false; }
        });
        return button;
      };
      if (item.url) actions.append(action("Copy link", async () => {
        try { await navigator.clipboard.writeText(item.url); searchStatus.textContent = "Link copied."; }
        catch { const d=document.createElement("dialog"),h=document.createElement("h2"),input=document.createElement("input"),close=document.createElement("button");h.textContent="Copy sharing link";input.value=item.url;input.readOnly=true;input.setAttribute("aria-label","Sharing link");close.textContent="Close";close.onclick=()=>d.close();d.append(h,input,close);document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});d.showModal();input.select(); }
      }));
      else actions.append(action("Replace legacy link", async () => {
        if (!window.confirm("Replace this link? The previous URL will stop working.")) return;
        await request("share", {id: item.id});
        await showSharedLinks(page);
      }));
      actions.append(action("Replace with custom settings", async () => {
        const settings=await new Promise(resolve=>{
          const dialog=document.createElement("dialog");
          dialog.className="share-settings-dialog";
          dialog.innerHTML='<form method="dialog"><h2>Sharing settings</h2><p>Creating a new link revokes the existing URL.</p><label>Expiry (hours)<input name="hours" type="number" min="1" max="720" value="24" required></label><label>Password (optional)<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label><label>Download limit (optional)<input name="limit" type="number" min="1" max="100000" placeholder="Unlimited"></label><div class="file-actions"><button type="button" data-cancel>Cancel</button><button type="submit">Create new link</button></div></form>';
          const form=dialog.querySelector("form");
          dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();
          let result=null;
          form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);result={hours:Number(values.get("hours")),password:String(values.get("password")),downloadLimit:values.get("limit")?Number(values.get("limit")):null};dialog.close();};
          dialog.addEventListener("close",()=>{dialog.remove();resolve(result);},{once:true});
          document.body.append(dialog);dialog.showModal();
        });
        if(!settings)return;
        await request("share",{id:item.id,...settings});
        await showSharedLinks(page);
      }), location, action("Revoke access", async () => {
        if (!window.confirm("Revoke access to " + item.name + "?")) return;
        await request("revoke-share", {id: item.id});
        await showSharedLinks(page);
      }));
      row.append(info, actions);
      searchList.append(row);
    }
    searchStatus.textContent = links.length ? "Active links · Anyone with a link can download its file." : "No active shared links on this page.";
    searchPrev.hidden = page === 1;
    searchPrev.onclick = () => showSharedLinks(page - 1);
    searchNext.hidden = !hasMore;
    searchNext.onclick = () => showSharedLinks(page + 1);
    document.querySelector("#search-pages").hidden = page === 1 && !hasMore;
  } catch (error) {
    if (sequence !== searchSequence) return;
    searchStatus.dataset.error = "true";
    searchStatus.textContent = error.message;
  }
}
document.querySelector("#shared-links").addEventListener("click", () => showSharedLinks());

document.querySelector("#close-search").addEventListener("click", () => {
  searchSequence++;
  searchResults.hidden = true;
  driveBrowser.hidden = false;
  searchForm.elements.q.focus();
  void loadFiles().catch(() => {});
});

// Give the Music destination priority over generic app-menu and media-workspace
// navigation handlers. Preserve the explicit view query instead of allowing a
// parent menu handler to fall back to the default My Drive route.
document.addEventListener("click", event => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest?.("a[href]");
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
  const target = new URL(anchor.href, location.href);
  const dedicatedMusicTarget = target.pathname === "/music";
  if (target.origin !== location.origin || target.pathname !== "/drive" && !dedicatedMusicTarget ||
      target.searchParams.get("view") !== "music" && !dedicatedMusicTarget) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (location.pathname === "/drive") navigateDrive(target.href);
  else if (["/music","/videos"].includes(location.pathname)) navigateDrive(target.href);
  else location.assign(target.href);
}, true);

function navigateDrive(href) {
  const target = new URL(href, location.href);
  if (target.href === location.href) {
    if (!searchResults.hidden) void showDriveView(true);
    return;
  }
  history.pushState(null, "", target.href);
  void showDriveView(true);
}

document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest("a[href]");
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download") || anchor.hash) return;
  if (anchor.origin !== location.origin || !["/drive","/music","/videos"].includes(anchor.pathname)) return;
  if (matchMedia("(max-width:1040px)").matches && anchor.closest(".zunko-bottom-nav,.zunko-site-header")) return;
  event.preventDefault();
  navigateDrive(anchor.href);
});
window.addEventListener("popstate", () => {const section=new URLSearchParams(location.search).get("section");managementPage=section==="management";musicHomeActive=managementPage||location.pathname==="/radio";flowPage=false;const restore=section==="playlists";void showDriveView(true).then(()=>{if(restore&&(musicView||videosView))openPlaylists.click();});});

async function showDriveView(navigating = false) {
  const revision = ++viewRevision;
  readDriveLocation();
  clearTimeout(videoSearchTimer);videoSearch.value=params.get("videoQuery")||"";videoFilter.value=["starred","recent"].includes(params.get("videoCollection"))?params.get("videoCollection"):"all";clearTimeout(photoSearchTimer);photoSearch.value=params.get("photoQuery")||"";photoKind.value=["image","video"].includes(params.get("photoKind"))?params.get("photoKind"):"all";photoCollection.value=["recent","starred","tagged"].includes(params.get("photoCollection"))?params.get("photoCollection"):"all";
  setFileLayout(trashView ? "list" : preferredLayout);
  deleteTrash.hidden = true;
  deleteTrash.disabled = true;
  searchSequence++;
  searchResults.hidden = true;
  driveBrowser.hidden = false;
  if (navigating) {
    window.scrollTo(0, 0);
    uploadForm.elements.file.value = "";
    playlists.close(true);
    previews.close();
  }

  const filesSection = document.querySelector("#files-section");
  const driveLink = document.querySelector("#drive-nav");
  const musicLink = document.querySelector("#music-nav");
  const trashLink = document.querySelector("#file-view");
  const videosLink = document.querySelector("#videos-nav");
  for (const link of [driveLink, musicLink, videosLink, trashLink]) link.removeAttribute("aria-current");
  (musicView ? musicLink : videosView ? videosLink : trashView ? trashLink : driveLink).setAttribute("aria-current", "page");
  const currentApp = musicView ? "/music" : videosView ? "/videos" : photosView ? "/photos" : "/drive";
  for (const link of document.querySelectorAll('.zunko-site-header a[href^="/drive"],.zunko-site-header a[href^="/music"],.zunko-site-header a[href^="/videos"],.zunko-app-dock a[href^="/drive"],.zunko-app-dock a[href^="/music"],.zunko-app-dock a[href^="/videos"]')) {
    if (link.getAttribute("href") === currentApp) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  heading.textContent = trashView ? "Trash" : musicView ? "OneDock Music" : videosView ? "OneDock Videos" : photosView ? "OneDock Photos" : "My Drive";
  if (navigating) heading.focus({preventScroll: true});
  fileHeading.textContent = musicView ? "Your tracks" : videosView ? "Your videos" : photosView ? "Your photos" : "Files";
  const view = musicView ? "music" : videosView ? "videos" : photosView ? "photos" : trashView ? "trash" : "drive";
  pageHeading.dataset.view = view;
  document.body.classList.toggle("music-workspace", musicView);
  musicLibrary.hidden=!musicView;
  document.title = musicView ? "Music | OneDock" : videosView ? "Videos | OneDock" : photosView ? "Photos | OneDock" : "Drive | OneDock";
  fileList.setAttribute("aria-label", musicView ? "Tracks" : "Files");
  const pageMark = pageHeading.querySelector(".page-mark .icon");
  pageMark.className = "icon icon-" + (view === "drive" ? "folder" : view === "videos" ? "video" : view === "photos" ? "image" : view);
  pageMark.textContent = musicView ? "♪" : "";
  fileCount.hidden = true;
  dropzone.hidden = true;
  fileList.dataset.view = musicView ? "music" : videosView ? "videos" : photosView ? "photos" : "";if(photosView)fileList.dataset.layout="grid";
  bulkButton.textContent = trashView ? "Restore" : "Move to Trash";
  document.querySelector("#breadcrumbs").hidden = true;
  document.querySelector("#folder-section").hidden = true;
  newButton.hidden = true;
  filesSection.hidden = true;
  uploadForm.hidden = true;
  openPlaylists.hidden = true;
  selections.clear();
  detailFiles.clear();
  updateSelection();
  folders.replaceChildren();
  videoPreviews?.disconnect();
  fileList.replaceChildren();
  player.setMusicView(musicView);
  player.setTracks([]);
  fileMessage.textContent = "";
  message.dataset.error = "false";
  message.textContent = musicView ? "Loading Music…" : videosView ? "Loading Videos…" : photosView ? "Loading Photos…" : "Loading Drive…";

  const sort = params.get("sort") ?? "";
  sortControl.value = [...sortControl.options].some(option => option.value === sort) ? sort : "";paintSortHeaders();
  try {
    const result = await loadFolders();
    if (!result || revision !== viewRevision) return;
    searchForm.hidden = false;
    for (const button of document.querySelectorAll(".discovery-nav")) button.hidden = !result.filesEnabled;
    if (!result.filesEnabled) return;

    filesSection.hidden = false;
    deleteTrash.hidden = !trashView;
    openPlaylists.hidden = !mediaView;
    musicLink.hidden = false;
    videosLink.hidden = false;
    document.querySelector("#video-note").hidden = !videosView;
    trashLink.hidden = false;
    dropzone.hidden = trashView;
    uploadForm.hidden = trashView;
    document.querySelector("#trash-note").hidden = !trashView;
    document.querySelector("#drop-hint").textContent = (musicView ? "Drop tracks here" : videosView ? "Drop videos here" : photosView ? "Drop photos here" : "Drop files here") + " · Up to 1 GB per file";
    uploadForm.elements.file.accept = musicView ? ".mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac"
      : videosView ? ".mp4,.m4v,.webm,.ogv" : photosView ? ".jpg,.jpeg,.png,.gif,.webp,.avif,.heic,.heif,.tif,.tiff,.bmp,.mp4,.mov,.webm" : "";
    try {
      const fileLoad = loadFiles();
      void loadUsage().catch(error => {
        console.warn("Drive storage usage unavailable; file browsing remains available", error);
      });
      await fileLoad;
    } catch (error) {
      if (revision !== viewRevision) return;
      fileMessage.dataset.error = "true";
      fileMessage.textContent = error.message;
    }
  } catch (error) {
    if (revision !== viewRevision) return;
    message.dataset.error = "true";
    message.textContent = error.message;
  }
}

function refreshMusicLibrary() {
  const filesSection = document.querySelector("#files-section");
  if (musicView && navigator.onLine && filesSection && !filesSection.hidden) {
    const scrollX=window.scrollX,scrollY=window.scrollY;
    void loadFiles().then(()=>window.scrollTo({left:scrollX,top:scrollY,behavior:"instant"})).catch(error => {fileMessage.textContent = error.message;});
  }
}
window.addEventListener("zunko-music-library-updated", refreshMusicLibrary);
window.addEventListener("focus", refreshMusicLibrary);
void showDriveView().then(async()=>{const target=params.get("open");if(target){let row=fileList.querySelector('[data-dashboard-target="true"]');while(!row&&!document.getElementById("file-pages").hidden){const next=document.querySelector("#next-file-page");if(!next||next.hidden||filePage>=100)break;filePage++;await loadFiles();row=fileList.querySelector('[data-dashboard-target="true"]');}if(row){row.scrollIntoView({block:"center"});row.dispatchEvent(new Event("zunko-open"));}else fileMessage.textContent="Requested file is not on this page. Use Drive search to locate it.";const url=new URL(location.href);url.searchParams.delete("open");history.replaceState(null,"",url);}const globalQuery=new URLSearchParams(location.search).get('q');if(globalQuery&&!searchForm.hidden){searchForm.elements.q.value=globalQuery.slice(0,200);searchForm.requestSubmit();}const quick=new URLSearchParams(location.search).get('quick');if(quick==='folder'&&!newButton.hidden)newButton.click();if((quick==='upload'||quick==='uploads')&&!uploadForm.hidden){const control=document.getElementById('show-drive-upload');if(quick==='uploads')control?.click();else document.getElementById('choose-upload')?.focus();}if(quick){const url=new URL(location.href);url.searchParams.delete('quick');history.replaceState(null,'',url);}}).catch(error=>{fileMessage.textContent=error.message;});

const detailPanel=document.getElementById("drive-details"),detailToggle=document.getElementById("toggle-file-details");
function setDetails(open){detailPanel.hidden=!open;detailToggle.setAttribute("aria-expanded",String(open));document.querySelector(".app-shell").classList.toggle("details-open",open);refreshDetails();}
function refreshDetails(){const host=document.getElementById("drive-detail-content");if(!host)return;document.getElementById("detail-storage").textContent=document.getElementById("quota-text").textContent;host.replaceChildren();const ids=selectedIds();if(ids.length!==1){host.textContent=ids.length?ids.length+" files selected":"Select a file to view its details.";return;}const f=detailFiles.get(ids[0]);if(!f)return;const h=document.createElement("h3");h.textContent=f.name;host.append(h);for(const [label,value] of [["Size",formatBytes(f.bytes)],["Modified",f.updated_at?new Date(f.updated_at).toLocaleString("en-GB"):"Unknown"],["Sharing",f.shared?"Active share link":"No active share link"],["Starred",f.starred?"Yes":"No"]]){const p=document.createElement("p");p.textContent=label+": "+value;host.append(p);}if(!trashView)host.append(shareButton(f),downloadLink(f),copyButton(f),moveButton("file",f),versions.button(f));}
detailToggle.onclick=()=>setDetails(detailPanel.hidden);document.getElementById("hide-file-details").onclick=()=>setDetails(false);
document.addEventListener("toggle",e=>{const menu=e.target;if(!menu.matches?.(".action-menu")||!menu.open)return;const panel=menu.querySelector(".menu-content"),r=menu.getBoundingClientRect();if(!panel)return;panel.style.position="fixed";panel.style.right="auto";panel.style.left=Math.max(8,Math.min(innerWidth-228,r.right-220))+"px";panel.style.top=Math.max(8,Math.min(r.bottom+4,innerHeight-panel.offsetHeight-8))+"px";panel.style.maxHeight="calc(100vh - 16px)";panel.style.overflowY="auto";},true);

async function showSharedWithMe(){const sequence=++searchSequence;searchResults.hidden=false;driveBrowser.hidden=true;searchHeading.textContent="Shared with me";searchHeading.focus();searchList.replaceChildren();searchStatus.textContent="Loading shared documents…";document.querySelector("#search-pages").hidden=true;try{const r=await fetch("/api/account/office/shared",{cache:"no-store"});if(!r.ok)throw Error("Shared documents unavailable.");const d=await r.json();if(sequence!==searchSequence)return;for(const f of d.documents){const li=document.createElement("li"),label=document.createElement("span"),a=document.createElement("a");label.textContent=f.title+" · "+f.access_role+" · "+new Date(f.updated_at).toLocaleDateString("en-GB");a.href="/office?id="+encodeURIComponent(f.id);a.textContent="Open document";li.append(label,a);searchList.append(li);}searchStatus.textContent=d.documents.length?"Office documents shared with your account.":"No Office documents shared with you yet.";}catch(e){if(sequence===searchSequence)searchStatus.textContent=e.message;}}
document.querySelector("#shared-with-me")?.addEventListener("click",()=>void showSharedWithMe());

document.addEventListener("zunko-pdf-share",event=>{const button=shareButton(event.detail);button.click();});

document.addEventListener("zunko-video-share",event=>shareButton(event.detail).click());
function mmEmbedId3(){
 const status=mmPanel("Write metadata into MP3"),tracks=[...musicIndex].filter(file=>/\.mp3$/i.test(file.name)).sort((a,b)=>musicTags(a).artist.localeCompare(musicTags(b).artist)||musicTags(a).title.localeCompare(musicTags(b).title));
 const label=document.createElement("label");label.textContent="Choose an MP3 track from My Music";
 const picker=document.createElement("select");picker.setAttribute("aria-label","Choose an MP3 track");
 picker.add(new Option("Select an MP3 track",""));
 for(const file of tracks){const tags=musicTags(file);picker.add(new Option(tags.artist+" — "+tags.title+" ("+file.name+")",file.id));}
 const details=document.createElement("p"),apply=mmButton("Confirm and write ID3",async()=>{
  const file=tracks.find(item=>item.id===picker.value);if(!file)return;apply.disabled=true;
  try{if(Number(file.bytes)>32*1024*1024)throw Error("Choose an MP3 up to 32 MB.");const response=await fetch(downloadLink(file,file.version_id).href);if(!response.ok)throw Error("Download failed");const blob=await response.blob();if(blob.size>32*1024*1024)throw Error("MP3 too large");const tags=musicTags(file);const rewritten=writeMusicId3(await blob.arrayBuffer(),tags);const result=await uploadFile(new File([rewritten],file.name,{type:"audio/mpeg"}),new URLSearchParams({upload:crypto.randomUUID(),replace:file.id,musicId3:"1"}));if(!result.file?.id)throw Error("Upload not confirmed");status.textContent="New MP3 version saved for "+file.name+".";await loadFiles();}catch(error){status.textContent=error.message;}finally{apply.disabled=!picker.value;}
 });
 const sync=()=>{const file=tracks.find(item=>item.id===picker.value);details.textContent=file?"Saved metadata for "+file.name+" will be written into a new MP3 version. The original version remains available.":"";apply.disabled=!file;};
 picker.onchange=sync;label.append(picker);manageMusicPage.append(label,details,apply);
 if(!tracks.length){picker.disabled=true;apply.disabled=true;status.textContent="No MP3 tracks were found in My Music. Upload or add an MP3 first.";return;}
 const selected=new Set(selectedIds()),matches=tracks.filter(file=>selected.has(file.id));picker.value=matches.length===1?matches[0].id:tracks[0].id;sync();
}


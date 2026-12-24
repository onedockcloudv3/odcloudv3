const $ = id => document.getElementById(id);
const folder = $("folder");
const filter = $("filter");
const upload = $("upload");
const list = $("tracks");
const status = $("status");
const player = $("player");
const audioName = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;
const maxUpload = 50 * 1024 * 1024;
let tracks = [];
let current;
let objectURL;
let busy = false;
let activeFolder = "";
const uploadFolder = "/selected-for-upload";
const addFiles = $("add-files");
const folderTree = $("folders");

function inFolder(track) {
  return !activeFolder || track.folder === activeFolder;
}
function selectFolder(path, label) {
  activeFolder = path;
  $("heading").textContent = label;
  filter.value = "";
  filter.disabled = !tracks.some(inFolder);
  for (const button of folderTree.querySelectorAll("button[data-path]")) {
    button.setAttribute("aria-pressed", String(button.dataset.path === path));
  }
  redraw();
}
function drawFolders() {
  const root = new Map();
  for (const track of tracks) {
    if (!track.folder || track.folder === uploadFolder) continue;
    let children = root;
    let path = "";
    for (const name of track.folder.split("/")) {
      path = path ? path + "/" + name : name;
      if (!children.has(name)) children.set(name, {path, children: new Map()});
      children = children.get(name).children;
    }
  }
  const folderButton = (name, path) => {
    const button = action(name, () => selectFolder(path, name));
    button.dataset.path = path;
    return button;
  };
  function appendFolders(list, children) {
    for (const [name, node] of children) {
      const row = document.createElement("li");
      const button = folderButton(name, node.path);
      if (node.children.size) {
        const details = document.createElement("details");
        details.open = !node.path.includes("/") || activeFolder.startsWith(node.path + "/");
        const summary = document.createElement("summary");
        button.addEventListener("click", event => event.preventDefault());
        summary.append(button);
        const sub = document.createElement("ul");
        appendFolders(sub, node.children);
        details.append(summary, sub);
        row.append(details);
      } else row.append(button);
      list.append(row);
    }
  }
  const tree = document.createElement("ul");
  const all = document.createElement("li");
  all.append(folderButton("All local tracks", ""));
  tree.append(all);
  if (tracks.some(track => track.folder === uploadFolder)) {
    const selected = document.createElement("li");
    selected.append(folderButton("Selected to upload", uploadFolder));
    tree.append(selected);
  }
  appendFolders(tree, root);
  folderTree.replaceChildren(tree);
}
function selectUploadView() {
  if (busy) return;
  drawFolders();
  selectFolder(uploadFolder, "Add music to OneDock");
  status.textContent = "Choose audio files, then upload them to OneDock Drive.";
  $("add").focus();
}


function updateUpload() {
  const count = tracks.filter(track => track.selected && !track.uploaded).length;
  upload.disabled = busy || !count;
  upload.textContent = count ? "Upload " + count + (count === 1 ? " track" : " tracks") + " to OneDock" : "Upload selected to OneDock";
}
function action(label, callback) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = callback;
  return button;
}
function stop() {
  player.pause();
  player.removeAttribute("src");
  player.load();
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = undefined;
  current = undefined;
  $("playing").textContent = "Choose a track";
}
function play(track) {
  stop();
  current = track;
  objectURL = URL.createObjectURL(track.file);
  player.src = objectURL;
  $("playing").textContent = track.file.name;
  redraw();
  void player.play().catch(() => {status.textContent = "This audio file could not be played.";});
}
function redraw() {
  const query = filter.value.trim().toLowerCase();
  const rows = document.createDocumentFragment();
  for (const track of tracks) {
    if (!inFolder(track) || !(track.file.webkitRelativePath || track.file.name).toLowerCase().includes(query)) continue;
    const row = document.createElement("li");
    row.dataset.playing = String(current === track);
    const select = document.createElement("input");
    select.type = "checkbox";
    select.checked = track.selected;
    select.disabled = busy || track.uploaded || track.file.size > maxUpload || !track.file.size;
    select.setAttribute("aria-label", "Select " + track.file.name + " for upload");
    select.onchange = () => {track.selected = select.checked; updateUpload();};
    const identity = document.createElement("div");
    identity.className = "identity";
    const title = document.createElement("strong");
    title.textContent = track.file.name;
    const path = document.createElement("span");
    path.className = "path";
    path.textContent = (track.file.webkitRelativePath || "Selected file") + (track.uploaded ? " · Uploaded" :
      track.file.size > maxUpload ? " · Over 50 MiB, play only" : "");
    identity.append(title, path);
    row.append(select, identity, action("Play", () => play(track)));
    rows.append(row);
  }
  list.replaceChildren(rows);
  updateUpload();
}
$("choose").onclick = () => folder.click();
$("add").onclick = () => addFiles.click();
folder.onchange = () => {
  stop();
  const staged = tracks.filter(track => track.folder === uploadFolder);
  const chosen = [...folder.files].filter(file => audioName.test(file.name))
    .sort((a,b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath))
    .map(file => ({
      file, id: crypto.randomUUID(), selected: false, uploaded: false,
      folder: file.webkitRelativePath.split("/").slice(0, -1).join("/"),
    }));
  tracks = [...chosen, ...staged];
  folder.value = "";
  drawFolders();
  selectFolder("", "On this device");
  status.textContent = chosen.length ? chosen.length + " tracks in the chosen folder" : "No supported music files in this folder.";
};
addFiles.onchange = () => {
  const chosen = [...addFiles.files].filter(file => audioName.test(file.name) && file.size > 0 && file.size <= maxUpload);
  const invalid = addFiles.files.length - chosen.length;
  tracks.push(...chosen.map(file => ({file, id: crypto.randomUUID(), selected: true, uploaded: false, folder: uploadFolder})));
  addFiles.value = "";
  selectUploadView();
  status.textContent = (chosen.length ? chosen.length + " selected for upload." : "No supported files selected.") +
    (invalid ? " " + invalid + " skipped. Choose supported audio up to 50 MiB each." : "");
};
filter.oninput = redraw;
player.onended = () => {
  const visible = tracks.filter(inFolder);
  const index = visible.indexOf(current);
  if (index >= 0 && visible[index + 1]) play(visible[index + 1]);
};
window.localMusic.onShowUpload(selectUploadView);
if (new URLSearchParams(location.search).get("mode") === "upload") selectUploadView();
upload.onclick = async () => {
  if (busy) return;
  busy = true;
  $("choose").disabled = true;
  $("add").disabled = true;
  redraw();
  let completed = 0;
  try {
    for (const track of tracks.filter(track => track.selected && !track.uploaded)) {
      status.textContent = "Uploading " + track.file.name + "…";
      await window.localMusic.upload({id: track.id, name: track.file.name, bytes: new Uint8Array(await track.file.arrayBuffer())});
      track.uploaded = true;
      track.selected = false;
      completed++;
    }
    status.textContent = completed + " uploaded to the Music folder in OneDock Drive.";
  } catch (error) {
    status.textContent = (completed ? completed + " uploaded. " : "") +
      error.message.replace(/^Error invoking remote method .*?: Error: /, "");
  } finally {
    busy = false;
    $("choose").disabled = false;
    $("add").disabled = false;
    redraw();
  }
};

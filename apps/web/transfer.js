import {uploadBinary, uploadResumable} from "/upload-transfer.js?v=transfer";

const $ = id => document.getElementById(id);
const sourceButtons = [...document.querySelectorAll("[data-source]")];
const sourceList = $("source-files");
const transferForm = $("transfer-form");
const uploader = $("transfer-uploader");
const signInUrl = "/account?next=%2Ftransfer";
let source = "drive";
let sourcePage = 1;
let transferPage = 1;
let sourceSequence = 0;
let listSequence = 0;
let selected;
let busy = false;
let uploadController;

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
  if (!response.ok) throw Error(result.error || "Request failed.");
  return result;
}

const transferIcons={"search":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0\"/></svg>","copy":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M8 8h13v13H8z M16 8V3H3v13h5\"/></svg>","revoke":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15\"/></svg>","prev":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m15 5-7 7 7 7\"/></svg>","next":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m9 5 7 7-7 7\"/></svg>","check":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m5 12 4 4L19 6\"/></svg>","clock":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2\"/></svg>","lock":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3\"/></svg>","download":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4\"/></svg>","link":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2\"/></svg>","upload":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5\"/></svg>","cancel":"<svg class=\"transfer-action-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6 6 18\"/></svg>"};
function button(text, onClick) {
  const control = document.createElement("button");
  control.type = "button";
  control.textContent = text;
  const actionIcon={"Copy link":"copy","Revoke link":"revoke"}[text];if(actionIcon)control.insertAdjacentHTML("afterbegin",transferIcons[actionIcon]+" ");
  control.onclick = onClick;
  return control;
}

const fileIcons={"image":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><circle cx=\"8.5\" cy=\"8.5\" r=\"1.5\"/><path d=\"m21 15-5-5L5 21\"/></svg>","audio":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 18V5l12-2v13\"/><ellipse cx=\"6\" cy=\"18\" rx=\"3\" ry=\"2\"/><ellipse cx=\"18\" cy=\"16\" rx=\"3\" ry=\"2\"/></svg>","video":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"m10 8 6 4-6 4z\"/></svg>","pdf":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6\"/></svg>","document":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6\"/></svg>","archive":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z\"/></svg>","other":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6\"/></svg>"};function fileType(name){const ext=name.split(".").pop().toLowerCase();if(/^(jpg|jpeg|png|gif|webp|heic|svg)$/.test(ext))return "image";if(/^(mp3|wav|flac|m4a|ogg)$/.test(ext))return "audio";if(/^(mp4|mov|mkv|webm|avi)$/.test(ext))return "video";if(ext==="pdf")return "pdf";if(/^(docx?|xlsx?|pptx?|csv|txt)$/.test(ext))return "document";if(/^(zip|rar|7z|tar|gz)$/.test(ext))return "archive";return "other";}
function updatePicked(item) {
  selected = item;
  $("selected-file").textContent = item ? (item.file ? (item.id ? "Saved to My Drive — ready to send: " : "Selected for upload: ") : "Selected: ") + item.name : "Choose a file to continue.";$("selected-file").classList.toggle("is-selected",!!item?.id);if(item?.id)$("selected-file").insertAdjacentHTML("afterbegin",transferIcons.check+" ");
  $("create-transfer").disabled = !item || busy || (Boolean(item.file)&&!item.id);
  for (const control of sourceList.querySelectorAll("button")) {
    control.setAttribute("aria-pressed", String(item?.id === control.dataset.file));
  }
}

function selectSource(next) {
  if (busy || source === next) return;
  sourceSequence++;
  source = next;
  $("upload-transfer-file").setAttribute("aria-pressed",String(next==="local"));
  sourcePage = 1;
  $("source-query").value = "";
  $("local-file").value = "";
  $("source-search").hidden = next === "local";
  $("local-source").hidden = next !== "local";
  $("source-pages").hidden = true;
  $("source-status").textContent = "";
  $("retry-local-upload").hidden=true;
  sourceList.replaceChildren();
  updatePicked(undefined);
  for (const control of sourceButtons) control.setAttribute("aria-pressed", String(control.dataset.source === source));
  if (source !== "local") void loadSource();
}

async function loadSource() {
  const sequence = ++sourceSequence;
  const status = $("source-status");
  const q = $("source-query").value.trim();
  status.textContent = "Loading files…";
  sourceList.replaceChildren();
  $("source-previous").disabled = $("source-next").disabled = true;
  try {
    const result = source === "drive"
      ? await request("drive/search", {type: "file", q, page: sourcePage})
      : await request("drive/files?" + new URLSearchParams({view: source, q, page: sourcePage}));
    if (sequence !== sourceSequence) return;
    const files = result.files || result.hits;
    const fragment = document.createDocumentFragment();
    for (const file of files) {
      const row = document.createElement("li");
      const choice = button(file.name, () => {
        if (!busy) updatePicked({id: file.id, name: file.name});
      });
      choice.replaceChildren();const type=fileType(file.name);const mark=document.createElement("span");mark.className="transfer-file-icon "+type;mark.innerHTML=fileIcons[type];const info=document.createElement("span");info.className="transfer-file-info";const name=document.createElement("strong");name.textContent=file.name;const detail=document.createElement("small");detail.textContent=file.parent_name||"My Drive";info.append(name,detail);choice.append(mark,info);
      choice.dataset.file = file.id;
      choice.disabled = busy;
      row.append(choice);
      fragment.append(row);
    }
    sourceList.replaceChildren(fragment);
    updatePicked(selected);
    status.textContent = files.length ? "" : "No matching files.";
    $("source-pages").hidden = sourcePage === 1 && !result.hasMore;
    $("source-page").textContent = "Page " + sourcePage;
    $("source-previous").disabled = sourcePage === 1;
    $("source-next").disabled = !result.hasMore;
  } catch (error) {
    if (sequence === sourceSequence) status.textContent = error.message;
  }
}

function updateBusy(value) {
  busy = value;
  for (const control of [...sourceButtons, ...transferForm.elements, ...sourceList.querySelectorAll("button")]) {
    control.disabled = value;
  }
  $("local-file").disabled = value;
  $("upload-transfer-file").disabled=value;
  $("retry-local-upload").disabled=value;
  for(const control of $("source-search").elements)control.disabled=value;
  $("create-transfer").disabled = value || !selected || (Boolean(selected.file)&&!selected.id);
}

async function uploadLocal(item) {
  const file = item.file;
  const controller = new AbortController();
  uploadController = controller;
  const {signal} = controller;
  const meter = $("transfer-upload-meter");
  const status = $("transfer-upload-status");
  const progress = (loaded, total) => {
    const percent = total ? Math.min(100, Math.floor(loaded / total * 100)) : 0;
    meter.value = percent;
    status.textContent = percent === 100 ? "Saving to My Drive…" : percent + "% uploaded";
  };
  $("transfer-upload-name").textContent = file.name;
  meter.removeAttribute("value");
  status.textContent = file.size > 8 * 1024 * 1024 ? "Preparing resumable upload…" : "Preparing upload…";
  if(!uploader.open)uploader.show();
  $("minimise-transfer-upload").textContent="Minimise";
  uploader.classList.remove('upload-minimised');
  try {
    const result = file.size > 8 * 1024 * 1024
      ? await uploadResumable(file, item.uploadId, null, progress, signal)
      : await uploadBinary("/api/account/drive/upload?" + new URLSearchParams({upload: item.uploadId}), file, {
        "Content-Type": "application/octet-stream",
        "X-Zunko-File-Name": encodeURIComponent(file.name),
      }, {progress, signal, saving: () => progress(1, 1)});
    if (result.skipped) {
      if (result.file?.id) return result.file.id;
      throw Error(result.reason || "Skipped: this song is already in Flow or My Music.");
    }
    if (!result.file?.id) throw Error("Drive did not confirm the file was saved.");
    return result.file.id;
  } finally {
    uploadController = undefined;
    uploader.close();
  }
}

async function copyLink(url, status, fallback) {
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = "Link copied.";
  } catch {
    if (fallback) {
      fallback.focus();
      fallback.select();
    }
    status.textContent = "Clipboard access was blocked. Copy the link manually.";
  }
}

function renderResult(result) {
  $("transfer-result").hidden = false;
  $("result-url").value = result.url;
  $("result-expiry").textContent = "Expires " + new Date(result.expiresAt).toLocaleString();
  $("creation-status").textContent = result.delivery === "sent" ? "Transfer email sent."
    : result.delivery === "failed" ? "The email couldn’t be sent. You can still copy and share the link." : "Transfer link ready.";
}

async function loadTransfers() {
  const sequence = ++listSequence;
  const status = $("transfers-status");
  status.textContent = "Loading transfers…";
  $("transfer-previous").disabled = $("transfer-next").disabled = true;
  try {
    const {links, hasMore, allowance} = await request("transfer/list", {page: transferPage});
    if (allowance) {
      const used=Number(allowance.used_bytes||0), limit=allowance.limit_bytes==null?null:Number(allowance.limit_bytes);
      const pretty=n=>n>=1024**3?(n/1024**3).toFixed(1)+" GB":n>=1024**2?(n/1024**2).toFixed(1)+" MB":(n/1024).toFixed(0)+" KB";
      $("transfer-allowance-used").textContent=pretty(used)+" used";
      $("transfer-allowance-limit").textContent=limit==null?"Unlimited monthly transfer":pretty(Math.max(0,limit-used))+" remaining of "+pretty(limit)+" this month";
      $("transfer-allowance-meter").max=limit||1;
      $("transfer-allowance-meter").value=limit==null?0:Math.min(used,limit);
      $("transfer-allowance-meter").hidden=limit==null;
    }
    if (sequence !== listSequence) return;
    const list = $("active-transfers");
    list.replaceChildren();
    for (const link of links) {
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = link.name;
      title.className="transfer-link-title";title.insertAdjacentHTML("afterbegin",transferIcons.link+" ");
      const detail = document.createElement("small");
      detail.className="transfer-meta";
      const meta=(kind,label)=>{const chip=document.createElement("span");chip.className="transfer-chip "+kind;chip.innerHTML=transferIcons[kind];chip.append(document.createTextNode(label));detail.append(chip);};
      const expired=new Date(link.expires_at).getTime()<=Date.now();meta("clock",(expired?"Expired ":"Expires ")+new Date(link.expires_at).toLocaleString());if(expired)detail.lastChild.classList.add("expired");
      if(link.password_protected)meta("lock","Password protected");
      if(link.download_limit)meta("download",link.download_count+" of "+link.download_limit+" downloads used");
      const actions = document.createElement("div");
      actions.className = "transfer-actions";
      if (link.url) {
        const url = document.createElement("input");
        url.value = link.url;
        url.readOnly = true;
        url.setAttribute("aria-label", "Link for " + link.name);
        actions.append(url, button("Copy link", () => void copyLink(link.url, status, url)));
      }
      const revoke = button("Revoke link", async () => {
        if (!confirm("Revoke this transfer link? Recipients will lose access.")) return;
        revoke.disabled = true;
        try {
          await request("transfer/revoke", {id: link.transfer_id});
          transferPage = 1;
          await loadTransfers();
        } catch (error) {
          status.textContent = error.message;
          revoke.disabled = false;
        }
      });
      revoke.className="transfer-revoke";actions.append(revoke);
      row.append(title, detail, actions);
      list.append(row);
    }
    status.textContent = links.length ? "" : "No active transfers.";
    $("transfer-pages").hidden = transferPage === 1 && !hasMore;
    $("transfer-page").textContent = "Page " + transferPage;
    $("transfer-previous").disabled = transferPage === 1;
    $("transfer-next").disabled = !hasMore;
  } catch (error) {
    if (sequence === listSequence) status.textContent = error.message;
  }
}

for (const control of sourceButtons) control.onclick = () => selectSource(control.dataset.source);
$("upload-transfer-file").onclick=()=>{if(busy)return;selectSource("local");$("local-file").click();};
async function saveSelectedLocal(){
 const item=selected;if(!item?.file||item.id||busy)return;
 updateBusy(true);$("retry-local-upload").hidden=true;$("source-status").textContent="Uploading "+item.name+" to My Drive…";
 try{item.id=await uploadLocal(item);updatePicked(item);$("source-status").textContent="File saved to My Drive. Choose your transfer settings and send it.";}
 catch(error){$("source-status").textContent=error.name==="AbortError"?"Upload cancelled. Retry when ready.":error.message;$("retry-local-upload").hidden=false;}
 finally{updateBusy(false);}
}
$("retry-local-upload").onclick=()=>void saveSelectedLocal();
$("source-search").onsubmit = event => {
  event.preventDefault();
  sourcePage = 1;
  void loadSource();
};
$("source-previous").onclick = () => { sourcePage--; void loadSource(); };
$("source-next").onclick = () => { sourcePage++; void loadSource(); };
$("local-file").onchange = () => {
  const [file] = $("local-file").files;
  if (!file) return;
  $("source-status").textContent = "";
  if (file.size > 1024 * 1024 * 1024) {
    updatePicked(undefined);
    $("local-file").value = "";
    $("source-status").textContent = "Choose a file up to 1 GB.";
    return;
  }
  updatePicked({file, name: file.name, uploadId: crypto.randomUUID()});
  void saveSelectedLocal();
};
$("minimise-transfer-upload").onclick=()=>{uploader.classList.toggle("upload-minimised");$("minimise-transfer-upload").textContent=uploader.classList.contains("upload-minimised")?"Expand":"Minimise";};
$("abort-transfer-upload").onclick = () => uploadController?.abort();
uploader.addEventListener("cancel", event => {
  event.preventDefault();
  uploadController?.abort();
});
$("copy-result").onclick = () => void copyLink($("result-url").value, $("creation-status"), $("result-url"));
$("transfer-previous").onclick = () => { transferPage--; void loadTransfers(); };
$("transfer-next").onclick = () => { transferPage++; void loadTransfers(); };

transferForm.onsubmit = async event => {
  event.preventDefault();
  if (busy || !selected?.id) return;
  const item = selected;
  const options = {
    hours: Number($("expiry").value),
    email: $("recipient").value.trim(),
    password: $("link-password").value,
    downloadLimit: $("download-limit").value ? Number($("download-limit").value) : null,
  };
  updateBusy(true);
  $("transfer-result").hidden = true;
  $("creation-status").textContent = "Preparing transfer…";
  try {
    const result = await request("transfer/create", {id: item.id, ...options});
    $("link-password").value = "";
    renderResult(result);
    transferPage = 1;
    void loadTransfers();
  } catch (error) {
    if (error.status === 401) location.replace(signInUrl);
    $("creation-status").textContent = error.name === "AbortError"
      ? "Upload cancelled. Create the transfer again to retry." : error.message;
  } finally {
    updateBusy(false);
  }
};

try {
  const response = await fetch("/api/account/session", {cache: "no-store"});
  if (response.status === 401) {
    const link = document.createElement("a");
    link.href = signInUrl;
    link.textContent = "Sign in to use OneDock Transfer";
    $("transfer-session").replaceChildren(link);
  } else {
    if (!response.ok) throw Error("Could not connect to OneDock.");
    $("transfer-session").textContent = "";
    $("transfer-workspace").hidden = false;
    void loadSource();
    void loadTransfers();
  }
} catch (error) {
  $("transfer-session").textContent = error.message;
}

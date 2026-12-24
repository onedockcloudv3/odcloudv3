import {uploadBinary} from "/upload-transfer.js";
import {deriveKey, encrypt, decrypt} from "/vault-crypto.js";
import {generateVaultPassword,VAULT_DOCUMENT_CATEGORIES,VAULT_RECORD_TEMPLATES,vaultDocumentCategoryLabel,vaultExpiryInfo,VAULT_EXPIRY_REMINDER_DAYS} from "/vault-tools.js";
import {extractVaultDocumentText,supportsVaultOcr} from "/vault-ocr.js";

const $ = id => document.getElementById(id);
const form = $("access");
const status = $("status");
const filePicker = $("files");
const uploader = $("vault-uploader");
let uploadingFiles = false;
const editor = $("entry-editor");
const entryForm = $("entry-form");
const viewer = $("entry-view");
let entryType;
let viewEntry;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const maxFileBytes = 25 * 1024 * 1024;
const idleMs = 5 * 60 * 1000;
let owner;
let configuration;
let key;
let lockTimer;
let lockDeadline;
let accessGeneration = 0;
let busy = false;
let category = "all";
let categoryFilter = "all";
let categoryEditorId = null;
let dailyBackupCheckedDay = "";
let expiryReminderItems=[];
let currentFolder=null;let folderItems=[];let vaultPremium=false;let activeItems=new Map();let purgingVault=false;let destinationDialog=null;
const selectedRows=()=>[...$("entries").children].filter(row=>!row.hidden&&row.querySelector("input").checked);
for(const item of VAULT_DOCUMENT_CATEGORIES){
  $("vault-upload-category").add(new Option(item.label,item.value));
  $("vault-category-filter").add(new Option(item.label,item.value));
  $("vault-category-choice").add(new Option(item.label,item.value));
}
$("vault-category-filter").onchange=()=>{categoryFilter=$("vault-category-filter").value;filterVault();};
$("vault-select-all").onclick=()=>{const rows=[...$("entries").children].filter(row=>!row.hidden);const checked=rows.some(row=>!row.querySelector("input").checked);for(const row of rows)row.querySelector("input").checked=checked;};
$("vault-sort").onchange=filterVault;
$("vault-download-selected").onclick=()=>void run(async()=>{const secret=key;for(const row of selectedRows()){if(key!==secret||!secret)return;if(row.dataset.type==="file")await downloadFile(secret,row.dataset.id,row.dataset.name);}});
$("vault-delete-selected").onclick=()=>void run(async()=>{const secret=key,rows=selectedRows();if(!secret||!rows.length||!confirm((vaultPremium&&category!=="trash"?"Recycle ":"Permanently delete ")+rows.length+" selected items?"))return;try{for(const row of rows){if(key!==secret)return;const item=activeItems.get(row.dataset.id);if(!item)continue;if(item.type==="folder"&&[...activeItems.values()].some(x=>x.parent===row.dataset.id))throw Error("Empty folders first.");if(vaultPremium&&!item.trashed)await updateMetadata(secret,row.dataset.id,{...item,trashed:true});else await request("remove?"+new URLSearchParams({id:row.dataset.id}),{method:"POST"});}}finally{if(key===secret)await showFiles(secret);}});

for(const id of ["add","add-password","add-secret","add-record"])$(id).addEventListener("click",()=>{$("vault-add-menu").open=false;});
function filterVault(){
  const restore=$("vault-restore-selected"),emptyTrash=$("vault-empty-trash");
  if(restore)restore.hidden=category!=="trash";
  if(emptyTrash)emptyTrash.hidden=category!=="trash";
  const query=$("vault-search").value.trim().toLocaleLowerCase();
  const sort=$("vault-sort").value;
  const list=$("entries");
  const rows=[...list.children];
  rows.sort((a,b)=>sort==="name"?a.dataset.name.localeCompare(b.dataset.name):sort==="size"?Number(b.dataset.bytes)-Number(a.dataset.bytes):sort==="type"?a.dataset.type.localeCompare(b.dataset.type):Number(a.dataset.order)-Number(b.dataset.order));
  for(const row of rows)list.append(row);
  let count=0;
  for(const row of rows){
    const trashed=row.dataset.trashed==="true";
    const favourite=row.dataset.favourite==="true";
    const inFolder=(row.dataset.parent||null)===currentFolder;
    const typeMatch=category==="all"||category===row.dataset.type||(category==="recent"&&Number(row.dataset.order)<10)||(category==="expiring"&&row.dataset.expiryAlert==="true");
    const categoryMatch=category==="trash"?trashed:category==="favourites"?favourite&&!trashed:typeMatch&&!trashed;
    const folderMatch=category==="trash"||category==="expiring"||inFolder;
    const textValue=(row.querySelector("strong").textContent+" "+vaultDocumentCategoryLabel(row.dataset.docCategory)).toLocaleLowerCase();
    const textMatch=textValue.includes(query);
    const documentCategoryMatch=row.dataset.type!=="file"||categoryFilter==="all"||row.dataset.docCategory===categoryFilter;
    row.hidden=(!vaultPremium&&(trashed||category==="favourites"))||!categoryMatch||!folderMatch||!textMatch||!documentCategoryMatch;
    if(!row.hidden)count++;
  }
  $("empty").hidden=count>0;
  $("empty").textContent=count?"":category==="password"?"No saved passwords yet.":category==="secret"?"No secure secrets yet.":category==="file"?"No secure files yet.":category==="recent"?"No recent items.":category==="expiring"?"No expiring documents in this folder.":category==="favourites"?"No favourites yet.":category==="trash"?"Your recycle bin is empty.":"Your vault is empty.";
  $("vault-count").textContent=count+" shown · "+rows.filter(row=>row.dataset.trashed!=="true").length+" stored items";
}
for(const button of document.querySelectorAll("[data-category]"))button.onclick=()=>{category=button.dataset.category;if(category==="expiring"){currentFolder=null;renderFolderPath();}for(const item of document.querySelectorAll("[data-category]"))item.setAttribute("aria-pressed",String(item===button));filterVault();};
$("vault-expiry-view").onclick=()=>{currentFolder=null;renderFolderPath();category="expiring";for(const item of document.querySelectorAll("[data-category]"))item.setAttribute("aria-pressed",String(item.dataset.category==="expiring"));filterVault();};
$("vault-search").oninput=filterVault;
for(const mode of ["list","grid"])$("vault-"+mode).onclick=()=>{$("entries").dataset.layout=mode;for(const other of ["list","grid"])$("vault-"+other).setAttribute("aria-pressed",String(other===mode));};

function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
}

function unpack(sealed) {
  return {iv: decode(sealed.iv), data: decode(sealed.data)};
}

function sessionUnavailable() {
  lock("Your existing OneDock account session could not be verified.");
  form.hidden=true;
  $("gate-title").textContent="Vault connection unavailable";
  $("vault-session-error").hidden=false;
}

async function retryVaultSession(){
  const retry=$("retry-vault-session");
  retry.disabled=true;
  $("vault-session-message").textContent="Reconnecting to your existing OneDock session…";
  try{
    await refreshConfiguration();
    status.textContent="Connected to your OneDock account.";
  }catch(error){
    sessionUnavailable();
    $("vault-session-message").textContent=error.message||"Vault could not reconnect. Please retry.";
  }finally{retry.disabled=false;}
}
$("retry-vault-session").addEventListener("click",()=>void retryVaultSession());

async function request(action, options = {}) {
  const {headers, ...init} = options;
  const response = await fetch("/api/account/vault/" + action, {
    ...init,
    headers: {...(owner ? {"X-Vault-Owner": owner} : {}), ...headers},
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 401) sessionUnavailable();
    if (response.status === 409) lock("");
    const result = await response.json().catch(() => ({}));
    throw Error(result.error || "Vault could not complete the request.");
  }
  return response;
}

async function refreshConfiguration() {
  const {owner: account, configuration: stored,premium=false} = await (await request("state")).json();vaultPremium=premium;renderVaultBrand();
  owner = account;
  configuration = stored ? {salt: decode(stored.salt), check: unpack(stored.check)} : null;
  accessScreen();
  $("vault-backup-panel").hidden=!vaultPremium;
  $("vault-backup-create").hidden=true;
  if(vaultPremium)void loadVaultBackups();
}

function accessScreen() {
  $("gate").hidden = false;
  $("library").hidden = true;
  $("entries").replaceChildren();
  $("gate-title").textContent = configuration ? "Unlock your vault" : "Create a vault";
  $("enter").textContent = configuration ? "Unlock Vault" : "Create Vault";
  $("confirm-row").hidden = Boolean(configuration);
  $("confirm").required = !configuration;
  $("passphrase-hint").hidden = Boolean(configuration);
  $("passphrase").autocomplete = configuration ? "current-password" : "new-password";
  $("passphrase").minLength = configuration ? 0 : 12;
  $("vault-session-error").hidden = true;
  form.hidden = false;
}

function lock(message = "Vault locked.") {
  accessGeneration++;
  key = undefined;
  destinationDialog?.cancel();
  $("vault-category-editor")?.close();categoryEditorId=null;
  $("vault-add-menu").open=false;
  $("vault-backup-create").hidden=true;
  $("vault-expiry-panel").hidden=true;
  $("vault-expiry-list").replaceChildren();
  expiryReminderItems=[];
  $("vault-usage").value=0;
  $("vault-usage-label").textContent="Usage unavailable";
  $("vault-search").value="";
  $("vault-count").textContent="";
  $("vault-category-filter").value="all";categoryFilter="all";
  category="all";currentFolder=null;folderItems=[];activeItems.clear();$("vault-folder-path")?.replaceChildren();
  for(const item of document.querySelectorAll("[data-category]"))item.setAttribute("aria-pressed",String(item.dataset.category==="all"));
  clearTimeout(lockTimer);
  lockDeadline = undefined;
  form.reset();
  filePicker.value = "";
  closeEditor();
  closeViewer();
  if (uploader.open) uploader.close();
  $("show-vault-upload").hidden = true;
  $("vault-upload-name").textContent = "";
  $("vault-upload-error-list").replaceChildren();
  if (owner) accessScreen();
  status.textContent = message;
}

function restartTimer() {
  if (!key) return;
  if (lockDeadline && Date.now() >= lockDeadline) {
    lock("Vault locked after inactivity.");
    return;
  }
  clearTimeout(lockTimer);
  lockDeadline = Date.now() + idleMs;
  lockTimer = setTimeout(() => lock("Vault locked after inactivity."), idleMs);
}

for (const event of ["pointerdown", "keydown"]) document.addEventListener(event, restartTimer);
document.addEventListener("visibilitychange", () => {
  if (key && Date.now() >= lockDeadline) lock("Vault locked after inactivity.");
});
window.addEventListener("pagehide", () => lock("Vault locked."));

async function run(action, feedback = status) {
  if (busy) return;
  busy = true;
  $("enter").disabled = true;
  $("add").disabled = true;
  $("save-entry").disabled = true;
  try {
    await action();
  } catch (error) {
    const output = feedback === $("entry-status") && !editor.open ? status : feedback;
    output.textContent = error.message || "Vault could not complete the operation.";
  } finally {
    busy = false;
    $("enter").disabled = false;
    $("add").disabled = false;
    $("save-entry").disabled = false;
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    const opening = accessGeneration;
    const passphrase = $("passphrase").value;
    const confirmation = $("confirm").value;
    form.reset();
    status.textContent = configuration ? "Unlocking Vault…" : "Creating Vault…";
    let secret;
    if (configuration) {
      secret = await deriveKey(passphrase, configuration.salt);
      try {
        const check = await decrypt(secret, "zunko-vault:v1:check", configuration.check);
        if (decoder.decode(check) !== "zunko-vault") throw Error();
      } catch {
        throw Error("That passphrase could not unlock the vault.");
      }
    } else {
      if (passphrase.length < 12 || passphrase !== confirmation) {
        throw Error("Use at least 12 characters and enter the same passphrase twice.");
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      secret = await deriveKey(passphrase, salt);
      const check = await encrypt(secret, "zunko-vault:v1:check", encoder.encode("zunko-vault"));
      await request("setup", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({salt: encode(salt), iv: encode(check.iv), data: encode(check.data)}),
      });
      configuration = {salt, check};
    }
    if (opening !== accessGeneration) {
      accessScreen();
      return;
    }
    key = secret;
    restartTimer();
    try {
      await showFiles(secret);
    } catch (error) {
      lock();
      throw error;
    }
    if (key === secret) status.textContent = "Vault unlocked.";
  });
});

function button(label, handler) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  const actionIcons={"Download":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4\"/></svg>","Open":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h7l2 2h9v12H3z\"/></svg>","Remove":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7\"/></svg>"};
  if(Object.hasOwn(actionIcons,label)){element.insertAdjacentHTML("afterbegin",actionIcons[label]+" ");element.classList.add("vault-entry-action");if(label==="Remove")element.classList.add("vault-danger");}
  element.onclick = handler;
  return element;
}

async function showFiles(secret) {
  const state=await (await request("state")).json();if(state.owner!==owner){lock("Account changed. Reload Vault.");return;}vaultPremium=state.premium===true;renderVaultBrand();
  $("vault-new-folder").hidden=!vaultPremium;
  for(const b of document.querySelectorAll('[data-category="favourites"],[data-category="trash"]'))b.hidden=!vaultPremium&&b.dataset.category!=="trash";
  if(!vaultPremium&&category==="favourites")category="all";
  const {files: records, usage} = await (await request("files")).json();
  const fragment = document.createDocumentFragment();folderItems=[];activeItems.clear();
  for (const [order,{id, metadata, bytes}] of records.entries()) {
    const item=await readItem(secret,id,metadata);if(key!==secret)return;activeItems.set(id,item);const {type,name,parent=null,favourite=false,trashed=false,category:docCategory="uncategorised"}=item;
    const expiryInfo=item.expiryDate?vaultExpiryInfo(item.expiryDate,item.remindDays??30):null;
    const expiryAlert=!!expiryInfo&&["expired","due"].includes(expiryInfo.status);
    const row = document.createElement("li");
    row.dataset.favourite=String(favourite);row.dataset.trashed=String(trashed);row.dataset.docCategory=VAULT_DOCUMENT_CATEGORIES.some(entry=>entry.value===docCategory)?docCategory:"uncategorised";row.dataset.expiryAlert=String(expiryAlert);if(trashed&&item.trashedAt)row.title="Scheduled for deletion "+new Date(item.trashedAt+30*86400000).toLocaleDateString();row.dataset.parent=parent||"";if(type==="folder")folderItems.push({id,name,parent});row.dataset.type=type;row.dataset.id=id;row.dataset.name=name;row.dataset.order=String(order);row.dataset.bytes=String(bytes||0);const select=document.createElement("input");select.type="checkbox";select.setAttribute("aria-label","Select "+name);
    const symbol=document.createElement("span");symbol.className="vault-item-icon";symbol.setAttribute("aria-hidden","true");symbol.innerHTML=({"file":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14 2H5v20h14V7z M14 2v6h5 M8 13h8M8 17h6\"/></svg>","password":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M15 3a6 6 0 1 0 4 10l3 3v3h-3v3h-3l-6-6 M16 7h.01\"/></svg>","secret":"<svg class=\"vault-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z M12 9v6 M9 12h6\"/></svg>"})[type==="record"?"secret":type]||"";
    const title = document.createElement("strong");
    title.textContent = name;
    if (type !== "file") {
      const badge = document.createElement("span");
      badge.className = "vault-entry-type";
      badge.textContent = type === "folder" ? "Folder" : type === "password" ? "Password" : type === "record" ? "Secure record" : "Secret";
      title.append(badge);
    }
    if(type==="file"){
      const badge=document.createElement("span");badge.className="vault-entry-type vault-document-category";
      badge.textContent=vaultDocumentCategoryLabel(row.dataset.docCategory);title.append(badge);
    }
    if(expiryInfo&&expiryInfo.status!=="none"){
      const badge=document.createElement("span");badge.className="vault-entry-type vault-expiry-badge";badge.dataset.status=expiryInfo.status;
      badge.textContent=expiryInfo.status==="expired"?"Expired":expiryInfo.status==="due"?(expiryInfo.days===0?"Expires today":expiryInfo.days===1?"Expires tomorrow":"Expires in "+expiryInfo.days+" days"):"Expiry "+new Date(item.expiryDate+"T00:00:00").toLocaleDateString();
      title.append(badge);
    }
    const action = type === "folder" ? button("Open",()=>void run(async()=>{currentFolder=id;await showFiles(secret);})) : type === "file"
      ? button("Download", () => void run(() => downloadFile(secret, id, name)))
      : button("Open", () => void run(() => openEntry(secret, id, type, name)));
    const remove = button(trashed||!vaultPremium?"Delete permanently":"Recycle", () => void run(async () => {
      if (key !== secret || !confirm(trashed||!vaultPremium?"Permanently delete this item?":"Move this item to the recycle bin?")) return;
      if(type==="folder"&&[...$("entries").children].some(r=>r.dataset.parent===id))throw Error("Empty this folder first.");
      if(vaultPremium&&!trashed)await updateMetadata(secret,id,{...item,trashed:true});else await request("remove?" + new URLSearchParams({id}), {method: "POST"});
      await showFiles(secret);
      if (key === secret) status.textContent = "Item removed.";
    }));
    action.setAttribute("aria-label", (type === "file" ? "Download " : "Open ") + name);
    remove.setAttribute("aria-label", "Remove " + name);
    if(type==="file"&&Number.isFinite(bytes)){const detail=document.createElement("span");detail.className="vault-entry-type";detail.textContent=(Math.max(0,bytes-16)/1048576).toFixed(2)+" MiB";title.append(detail);}row.append(select,symbol,title, action);
    if(type==="file"&&!trashed&&supportsVaultOcr(name))row.append(button("Scan text",()=>void run(()=>scanVaultFile(secret,id,name,item))));
    if((type==="file"||type==="record")&&!trashed)row.append(button("Details",()=>openCategoryEditor(secret,id,item)));if(type==="file"&&vaultPremium){row.append(button("Move",()=>void run(async()=>{const dest=await chooseFolder();if(dest===undefined)return;await moveVaultFile(secret,id,dest);})),button("Copy",()=>void run(async()=>{const dest=await chooseFolder();if(dest===undefined)return;const bytes=await retrieveItem(secret,id,"file");await saveItem(secret,name,"file",bytes,undefined,dest,true);await showFiles(secret);})));const rename=button("Rename",()=>void run(async()=>{if(key!==secret)return;const next=prompt("New filename",name)?.trim();if(!next||next===name)return;if(encoder.encode(next).length>512||/[\\/]/.test(next))throw Error("Choose a filename without slashes, up to 512 bytes.");const sealed=await encrypt(secret,id+":entry",encoder.encode(JSON.stringify({...item,name:next})));if(key!==secret)return;await request("rename?"+new URLSearchParams({id}),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({iv:encode(sealed.iv),data:encode(sealed.data)})});await showFiles(secret);status.textContent="File renamed."; }));rename.title="Rename encrypted file (Premium)";row.append(rename);}if(vaultPremium){row.append(button(favourite?"Unfavourite":"Favourite",()=>void run(async()=>{await updateMetadata(secret,id,{...item,favourite:!favourite});await showFiles(secret);})),...(trashed?[button("Restore",()=>void run(async()=>{await updateMetadata(secret,id,{...item,trashed:false,parent:restoreParent(parent)});await showFiles(secret);}))]:[]));if(type==="file"&&!trashed){row.draggable=true;let touchStart=null;row.addEventListener("touchstart",e=>{if(e.target.closest("button,input"))return;const t=e.touches[0];touchStart={x:t.clientX,y:t.clientY,time:Date.now()};},{passive:true});row.addEventListener("touchend",e=>{if(!touchStart)return;const start=touchStart;touchStart=null;const t=e.changedTouches[0];if(Date.now()-start.time<350||Math.hypot(t.clientX-start.x,t.clientY-start.y)<25)return;const target=document.elementFromPoint(t.clientX,t.clientY)?.closest("[data-type=folder]");if(!target||target.dataset.trashed==="true")return;void run(async()=>{await moveVaultFile(secret,id,target.dataset.id);});},{passive:true});row.addEventListener("touchcancel",()=>{touchStart=null;});row.ondragstart=e=>{e.dataTransfer.setData("application/x-zunko-vault-id",id);e.dataTransfer.effectAllowed="move";};}}if(vaultPremium&&type==="folder"&&!trashed){row.ondragover=e=>{if(e.dataTransfer.types.includes("application/x-zunko-vault-id")){e.preventDefault();row.classList.add("vault-drop-target");}};row.ondragleave=()=>row.classList.remove("vault-drop-target");row.ondrop=e=>{e.preventDefault();row.classList.remove("vault-drop-target");const source=e.dataTransfer.getData("application/x-zunko-vault-id");void run(async()=>{await moveVaultFile(secret,source,id);});};}if(trashed){for(const b of row.querySelectorAll("button"))if(b.textContent!=="Restore")b.hidden=true;}row.append(remove);
    fragment.append(row);
  }
  if (key !== secret) return;
  $("entries").replaceChildren(fragment);
  if(usage && Number.isFinite(usage.bytes) && usage.capacity>0){$("vault-usage").max=usage.capacity;$("vault-usage").value=usage.bytes;$("vault-usage-label").textContent=(usage.bytes/1048576).toFixed(2)+" MiB of "+(usage.capacity/1048576)+" MiB used";}
  renderFolderPath();filterVault();renderVaultExpiryReminders();void purgeExpiredVault(secret);
  $("gate").hidden = true;
  $("library").hidden = false;
  $("vault-expiry-panel").hidden=false;
  $("vault-backup-panel").hidden=!vaultPremium;
  $("vault-backup-create").hidden=!vaultPremium;
  if(vaultPremium)void maybeCreateDailyVaultBackup(secret);
}

function renderVaultExpiryReminders(){
  const panel=$("vault-expiry-panel"),list=$("vault-expiry-list"),empty=$("vault-expiry-empty");
  if(!key){panel.hidden=true;return;}
  const reminders=[...activeItems.entries()]
    .filter(([,item])=>!item.trashed&&item.type!=="folder"&&item.expiryDate)
    .map(([id,item])=>({id,item,info:vaultExpiryInfo(item.expiryDate,item.remindDays??30)}))
    .filter(entry=>entry.info&&["expired","due"].includes(entry.info.status))
    .sort((a,b)=>a.info.days-b.info.days||a.item.name.localeCompare(b.item.name));
  expiryReminderItems=reminders;
  const fragment=document.createDocumentFragment();
  for(const {id,item,info} of reminders){
    const row=document.createElement("li");row.className="vault-expiry-row";row.dataset.status=info.status;
    const details=document.createElement("div");details.className="vault-expiry-details";
    const name=document.createElement("strong");name.textContent=item.name;
    const date=document.createElement("span");date.className="vault-entry-type";
    const formatted=new Date(item.expiryDate+"T00:00:00").toLocaleDateString();
    date.textContent=info.status==="expired"?"Expired "+formatted+(Math.abs(info.days)===1?" ("+Math.abs(info.days)+" day ago)": " ("+Math.abs(info.days)+" days ago)"):"Expires "+formatted+(info.days===0?" · today":info.days===1?" · tomorrow":" · in "+info.days+" days");
    details.append(name,date);
    const edit=button("Details",()=>openCategoryEditor(key,id,item));
    row.append(details,edit);fragment.append(row);
  }
  list.replaceChildren(fragment);
  empty.hidden=reminders.length>0;
  empty.textContent=reminders.length?"":"No documents are due within their selected reminder windows.";
  panel.hidden=false;
}

async function readItem(secret, id, metadata) {
  const sealed = unpack(metadata);
  let entry;
  try {
    entry = await decrypt(secret, id + ":entry", sealed);
  } catch {
    return {type: "file", name: decoder.decode(await decrypt(secret, id + ":name", sealed)),category:"uncategorised",expiryDate:null,remindDays:30};
  }
  const {type,name,parent=null,favourite=false,trashed=false,trashedAt=null,category="uncategorised",expiryDate=null,remindDays=30} = JSON.parse(decoder.decode(entry));
  if (!["password", "secret","file","folder","record"].includes(type) || typeof name !== "string") throw Error("Invalid Vault entry.");
  const safeExpiryDate=typeof expiryDate==="string"&&vaultExpiryInfo(expiryDate,0) ? expiryDate : null;
  const safeReminderDays=VAULT_EXPIRY_REMINDER_DAYS.includes(remindDays)?remindDays:30;
  return {
    type,name,parent,favourite,trashed,trashedAt,
    category:VAULT_DOCUMENT_CATEGORIES.some(item=>item.value===category)?category:"uncategorised",
    expiryDate:safeExpiryDate,remindDays:safeReminderDays,
  };
}

async function retrieveItem(secret, id, type) {
  const response = await request("file?" + new URLSearchParams({id}));
  const sealed = {iv: decode(response.headers.get("X-Vault-Content-Iv")), data: await response.arrayBuffer()};
  return decrypt(secret, id + ":" + type, sealed);
}

async function saveItem(secret, name, type, bytes, transfer,parent=currentFolder,premium=false,extraMetadata={}) {
  if((premium||parent||type==="folder")&&!vaultPremium)throw Error("Premium Vault membership required. Return to Vault root to upload.");
  const id = crypto.randomUUID();
  const metadata = await encrypt(secret,id+":entry",encoder.encode(JSON.stringify({type,name,parent,...extraMetadata})));
  const sealed = await encrypt(secret, id + ":" + type, bytes);
  if (key !== secret) return false;
  const action = "save?" + new URLSearchParams({id,...(premium||parent||type==="folder"?{premium:"1"}:{})});
  const headers = {
    "Content-Type": "application/octet-stream",
    "X-Vault-Metadata-Iv": encode(metadata.iv),
    "X-Vault-Metadata": encode(metadata.data),
    "X-Vault-Content-Iv": encode(sealed.iv),
  };
  if (transfer) {
    try {
      await uploadBinary("/api/account/vault/" + action, sealed.data, {"X-Vault-Owner": owner, ...headers}, transfer);
    } catch (error) {
      if (error.status === 401) sessionUnavailable();
      if (error.status === 409) lock("");
      throw error;
    }
  } else {
    await request(action, {method: "POST", headers, body: sealed.data});
  }
  return true;
}

async function downloadFile(secret, id, name) {
  if (key !== secret) return;
  const bytes = await retrieveItem(secret, id, "file");
  if (key !== secret) return;
  const url = URL.createObjectURL(new Blob([bytes], {type: "application/octet-stream"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  status.textContent = "Download prepared.";
}

function vaultFileMime(name){
  const extension=name.toLowerCase().split(".").pop();
  return ({pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",bmp:"image/bmp",tif:"image/tiff",tiff:"image/tiff"})[extension]||"application/octet-stream";
}

async function scanVaultFile(secret,id,name,item){
  if(key!==secret||!supportsVaultOcr(name))return;
  const bytes=await retrieveItem(secret,id,"file");
  if(key!==secret)return;
  const file=new File([bytes],name,{type:vaultFileMime(name)});
  const result=await extractVaultDocumentText(file,message=>{
    if(key===secret)status.textContent=message;
  });
  if(key!==secret)return;
  if(!result.text.trim())throw new Error("No readable text was found in this document.");
  const record={
    template:"document-scan",
    fields:{sourceDocument:name,extractedText:result.text},
  };
  const title=("OCR - "+name).slice(0,120);
  const metadata={
    ...(item.category?{category:item.category}:{}),
    ...(item.expiryDate?{expiryDate:item.expiryDate,remindDays:item.remindDays??30}:{}),
  };
  const saved=await saveItem(secret,title,"record",encoder.encode(JSON.stringify(record)),undefined,item.parent??null,Boolean(item.parent),metadata);
  if(!saved||key!==secret)return;
  await showFiles(secret);
  if(key===secret)status.textContent="Text extracted locally and saved as an encrypted secure record ("+result.pages+" page"+(result.pages===1?"":"s") +").";
}


$("lock").onclick = () => lock();
$("add").onclick = () => filePicker.click();
function showVaultUpload() {
  if (!key) return;
  if (!uploader.open) uploader.showModal();
  $("show-vault-upload").hidden = true;
}

function hideVaultUpload() {
  $("show-vault-upload").hidden = !uploadingFiles || !key;
  uploader.close();
}

$("show-vault-upload").onclick = showVaultUpload;
$("hide-vault-upload").onclick = hideVaultUpload;
uploader.addEventListener("cancel", event => {
  event.preventDefault();
  hideVaultUpload();
});

filePicker.onchange = () => {
  const selected = Array.from(filePicker.files);
  filePicker.value = "";
  if (!key || !selected.length) return;
  const secret = key;
  void run(async () => {
    const total = selected.length;
    let uploaded = 0;
    let failed = 0;
    const meter = $("vault-upload-meter");
    const progress = percent => {
      if (key !== secret) return;
      meter.value = percent;
      $("vault-upload-percent").textContent = percent + "%";
    };
    const renderCount = () => {
      $("vault-upload-batch").value = uploaded;
      $("vault-upload-count").textContent = `${uploaded} of ${total} uploaded · ${Math.floor(uploaded / total * 100)}%`;
    };
    uploadingFiles = true;
    $("vault-upload-title").textContent = "Uploading to Vault";
    $("hide-vault-upload").textContent = "Hide";
    $("show-vault-upload").textContent = "View upload progress";
    $("vault-upload-errors").hidden = true;
    $("vault-upload-errors").open = false;
    $("vault-upload-error-list").replaceChildren();
    $("vault-upload-current").hidden = false;
    $("vault-upload-batch").max = total;
    renderCount();
    showVaultUpload();
    try {
      for (const [index, file] of selected.entries()) {
        if (key !== secret) return;
        $("vault-upload-name").textContent = file.name;
        meter.removeAttribute("value");
        $("vault-upload-percent").textContent = "";
        $("vault-upload-stage").textContent = `File ${index + 1} of ${total} · Encrypting…`;
        try {
          if (file.size > maxFileBytes) throw Error("Over the 25 MiB file limit.");
          const transfer = {
            progress(loaded, size) {
              if (key !== secret) return;
              progress(size ? Math.min(100, Math.floor(loaded / size * 100)) : 0);
              $("vault-upload-stage").textContent = `File ${index + 1} of ${total} · Uploading`;
            },
            saving() {
              if (key !== secret) return;
              progress(100);
              $("vault-upload-stage").textContent = `File ${index + 1} of ${total} · Saving…`;
            },
          };
          if (!await saveItem(secret,file.name,"file",await file.arrayBuffer(),transfer,currentFolder,currentFolder!==null,{category:$("vault-upload-category").value||"uncategorised"}) || key !== secret) return;
          uploaded++;
          renderCount();
        } catch (error) {
          if (key !== secret) throw error;
          failed++;
          const row = document.createElement("li");
          row.textContent = file.name + ": " + error.message;
          $("vault-upload-error-list").append(row);
          $("vault-upload-error-count").textContent = failed + " failed";
          $("vault-upload-errors").hidden = false;
        }
      }
    } finally {
      uploadingFiles = false;
      if (key === secret) {
        $("vault-upload-title").textContent = failed ? "Upload finished with errors" : "Upload complete";
        $("vault-upload-current").hidden = true;
        $("hide-vault-upload").textContent = "Close";
        $("show-vault-upload").textContent = "View upload results";
        $("show-vault-upload").hidden = uploader.open;
        if (uploaded) await showFiles(secret);
      }
    }
  });
};

function clearEditor() {
  entryForm.reset();
  $("entry-status").textContent = "";
}

function closeEditor() {
  if (editor.open) editor.close();
  clearEditor();
}

function populateRecordTemplates(){
  const select=$("record-template");
  if(select.options.length)return;
  for(const [value,template] of Object.entries(VAULT_RECORD_TEMPLATES))select.add(new Option(template.label,value));
}
function renderRecordTemplateFields(templateKey){
  const template=VAULT_RECORD_TEMPLATES[templateKey],container=$("record-template-fields");
  container.replaceChildren();
  if(!template)return;
  $("record-template-description").textContent=template.description;
  for(const field of template.fields){
    const id="record-field-"+field.key,group=document.createElement("div");group.className="vault-template-field";
    const label=document.createElement("label");label.htmlFor=id;label.textContent=field.label;
    const input=document.createElement(field.type==="textarea"?"textarea":"input");
    input.id=id;input.name=field.key;input.maxLength=field.maxLength??(field.type==="textarea"?4000:500);input.autocomplete="off";
    if(field.type==="date")input.type="date";else if(field.type==="password")input.type="password";
    if(field.key==="extractedText")input.rows=12;
    group.append(label,input);container.append(group);
  }
}
$("record-template").addEventListener("change",()=>renderRecordTemplateFields($("record-template").value));
function passwordGeneratorOptions(){
  return {length:Number($("password-length").value),lowercase:$("password-use-lower").checked,uppercase:$("password-use-upper").checked,numbers:$("password-use-numbers").checked,symbols:$("password-use-symbols").checked};
}
$("password-length").addEventListener("input",()=>{$("password-length-value").textContent=$("password-length").value;});
$("generate-password").onclick=()=>{
  try{
    $("entry-password").value=generateVaultPassword(passwordGeneratorOptions());
    $("entry-password").focus();
    $("entry-status").textContent="A strong password was generated locally. Save the entry to keep it.";
  }catch(error){$("entry-status").textContent=error.message||"Could not generate a password.";}
};
$("copy-generated-password").onclick=async()=>{
  const value=$("entry-password").value;
  if(!value){$("entry-status").textContent="Generate or enter a password first.";return;}
  try{await navigator.clipboard.writeText(value);$("entry-status").textContent="Password copied. Clipboard contents may remain available to other apps.";}
  catch{$("entry-status").textContent="Clipboard access was blocked. Select the password field to copy it manually.";}
};
function openEditor(type) {
  if (!key || busy) return;
  entryType=type;
  const isPassword=type==="password",isRecord=type==="record";
  clearEditor();
  $("entry-heading").textContent=isPassword?"Add password":isRecord?"Create secure record":"Add secret";
  $("login-fields").hidden=!isPassword;
  $("secret-fields").hidden=isPassword||isRecord;
  $("record-fields").hidden=!isRecord;
  $("entry-password").required=isPassword;
  $("entry-secret").required=!isPassword&&!isRecord;
  if(isRecord){populateRecordTemplates();renderRecordTemplateFields($("record-template").value||Object.keys(VAULT_RECORD_TEMPLATES)[0]);}
  $("password-length-value").textContent=$("password-length").value;
  editor.showModal();
  $("entry-title").focus();
}

function clearViewer() {
  viewEntry = undefined;
  $("view-title").textContent = "";
  $("view-details").replaceChildren();
  $("view-value").value = "";
  $("view-value").hidden = true;
  $("view-masked").hidden = false;
  $("view-status").textContent = "";
  $("reveal-entry").textContent = "Reveal";
}

function closeViewer() {
  if (viewer.open) viewer.close();
  clearViewer();
}

async function openEntry(secret, id, type, name) {
  if (key !== secret) return;
  const bytes = await retrieveItem(secret, id, type);
  if (key !== secret) return;
  let value,details=[],valueLabel="Secret value";
  if(type==="record"){
    const data=JSON.parse(decoder.decode(bytes));
    const template=VAULT_RECORD_TEMPLATES[data.template];
    if(!template||!data.fields||typeof data.fields!=="object"||Array.isArray(data.fields))throw Error("Invalid secure record.");
    const lines=template.fields.map(field=>[field.label,data.fields[field.key]]).filter(([,text])=>typeof text==="string"&&text.trim());
    if(!lines.length)throw Error("This secure record is empty.");
    value=lines.map(([label,text])=>label+": "+text).join("\n");
    valueLabel=template.label+" details";
  }else{
    const data=JSON.parse(decoder.decode(bytes));
    if(typeof data.value!=="string")throw Error("Invalid Vault entry.");
    value=data.value;
    details=[["Username",data.username],["Website",data.site]];
  }
  clearViewer();
  viewEntry = {value};
  $("view-title").textContent = name;
  $("value-label").textContent = valueLabel;
  for (const [label, text] of details) {
    if (typeof text !== "string" || !text) continue;
    const line = document.createElement("p");
    line.textContent = label + ": " + text;
    $("view-details").append(line);
  }
  viewer.showModal();
}

$("add-password").onclick = () => openEditor("password");
$("add-secret").onclick = () => openEditor("secret");
$("add-record").onclick = () => openEditor("record");
$("cancel-entry").onclick = closeEditor;
$("close-entry").onclick = closeViewer;
editor.addEventListener("close", clearEditor);
viewer.addEventListener("close", clearViewer);
$("reveal-entry").onclick = () => {
  if (!key || !viewEntry) return;
  const reveal = $("view-value").hidden;
  $("view-value").value = reveal ? viewEntry.value : "";
  $("view-value").hidden = !reveal;
  $("view-masked").hidden = reveal;
  $("reveal-entry").textContent = reveal ? "Hide" : "Reveal";
};
$("copy-entry").onclick = async () => {
  if (!key || !viewEntry) return;
  const active = viewEntry;
  try {
    await navigator.clipboard.writeText(active.value);
    if (viewEntry === active) $("view-status").textContent = "Copied to clipboard.";
  } catch {
    if (viewEntry === active) $("view-status").textContent = "Clipboard access was blocked. Reveal the value to copy it manually.";
  }
};

entryForm.addEventListener("submit", event => {
  event.preventDefault();
  const secret = key;
  if (!secret) return;
  const type = entryType;
  const name = $("entry-title").value.trim();
  if (!name) {
    $("entry-status").textContent = "Enter a title.";
    return;
  }
  let data;
  if(type==="record"){
    const templateKey=$("record-template").value,template=VAULT_RECORD_TEMPLATES[templateKey];
    if(!template){$("entry-status").textContent="Choose a valid record template.";return;}
    const fields={};
    for(const field of template.fields){
      const control=$("record-field-"+field.key);
      const value=control?.value.trim()??"";
      if(value)fields[field.key]=value;
    }
    if(!Object.keys(fields).length){$("entry-status").textContent="Enter at least one record detail.";return;}
    data={template:templateKey,fields};
  }else{
    const value=$(type==="password"?"entry-password":"entry-secret").value;
    if(!value){$("entry-status").textContent="Enter a value.";return;}
    data=type==="password"
      ? {value,username:$("entry-username").value.trim(),site:$("entry-site").value.trim()}
      : {value};
  }
  $("entry-status").textContent = "";
  const expiryDate=type==="record"&&data.fields
    ? data.fields.expiryDate||data.fields.renewalDate||data.fields.motExpiry||data.fields.expirationDate||null
    : null;
  const metadata=expiryDate?{expiryDate,remindDays:30}:{};
  void run(async () => {
    if (!await saveItem(secret,name,type,encoder.encode(JSON.stringify(data)),undefined,currentFolder,false,metadata) || key !== secret) return;
    closeEditor();
    await showFiles(secret);
    if (key === secret) status.textContent = type === "password" ? "Password saved." : type==="record" ? "Secure record saved." : "Secret saved.";
  }, $("entry-status"));
});

try {
  await refreshConfiguration();
} catch (error) {
  if ($("vault-session-error").hidden) {
    $("gate-title").textContent = "Vault is unavailable";
    status.textContent = error.message || "Could not connect to OneDock. Reload and try again.";
  }
}

function chooseFolder(){return new Promise(resolve=>{const dialog=document.createElement("dialog");dialog.style.cssText="max-width:min(92vw,480px);width:100%;padding:20px;border:1px solid #94a3b8;border-radius:12px;background:Canvas;color:CanvasText";const heading=document.createElement("h2");heading.textContent="Choose destination folder";dialog.append(heading);const list=document.createElement("div");list.style.cssText="display:grid;gap:8px;max-height:50vh;overflow:auto";let selected=null;const options=[{id:null,name:"Vault root",parent:null},...folderItems.filter(f=>!activeItems.get(f.id)?.trashed)];function depth(f){let n=0,p=f.parent;const seen=new Set();while(p&&!seen.has(p)){seen.add(p);n++;p=options.find(x=>x.id===p)?.parent;}return Math.min(n,8);}for(const f of options){const label=document.createElement("label");label.style.cssText="display:flex;align-items:center;gap:10px;padding:12px;border:1px solid #94a3b8;border-radius:8px;margin-left:"+depth(f)*12+"px";const radio=document.createElement("input");radio.type="radio";radio.name="vault-destination";radio.checked=f.id===null;radio.onchange=()=>{selected=f.id;};label.append(radio,document.createTextNode("📁 "+f.name));list.append(label);}dialog.append(list);const finish=value=>{destinationDialog=null;dialog.close();dialog.remove();resolve(value);};destinationDialog={cancel:()=>finish(undefined)};dialog.append(button("Cancel",()=>finish(undefined)),button("Select folder",()=>finish(selected)));dialog.oncancel=e=>{e.preventDefault();finish(undefined);};document.body.append(dialog);dialog.showModal();});}
function openCategoryEditor(secret,id,item){
  if(key!==secret||!item||!["file","record"].includes(item.type)||item.trashed)return;
  categoryEditorId=id;
  $("vault-document-category-field").hidden=item.type!=="file";
  $("vault-category-choice").value=VAULT_DOCUMENT_CATEGORIES.some(option=>option.value===item.category)?item.category:"uncategorised";
  $("vault-expiry-date").value=item.expiryDate||"";
  $("vault-expiry-remind").value=String(VAULT_EXPIRY_REMINDER_DAYS.includes(item.remindDays)?item.remindDays:30);
  $("vault-category-editor").showModal();
}
$("vault-category-cancel").onclick=()=>{$("vault-category-editor").close();categoryEditorId=null;};
$("vault-category-editor").addEventListener("close",()=>{categoryEditorId=null;});
$("vault-category-form").addEventListener("submit",event=>{
  event.preventDefault();
  const secret=key,id=categoryEditorId,item=activeItems.get(id);
  if(!secret||!id||!item)return;
  const expiryDate=$("vault-expiry-date").value||null;
  const remindDays=Number($("vault-expiry-remind").value);
  if(!VAULT_EXPIRY_REMINDER_DAYS.includes(remindDays))return;
  if(expiryDate&&!vaultExpiryInfo(expiryDate,0)){status.textContent="Choose a valid expiry date.";return;}
  const next={...item,expiryDate,remindDays};
  if(item.type==="file")next.category=$("vault-category-choice").value;
  void run(async()=>{
    await updateMetadata(secret,id,next,true);
    $("vault-category-editor").close();
    await showFiles(secret);
    if(key===secret)status.textContent=expiryDate?"Document details and expiry reminder saved.":"Document details saved.";
  });
});
async function updateMetadata(secret,id,data,allowStandard=false){
  if(data.trashed&&!data.trashedAt)data={...data,trashedAt:Date.now()};
  if(!data.trashed)data={...data,trashedAt:null};
  if(!vaultPremium&&!allowStandard)throw Error("Premium Vault membership required.");
  const sealed=await encrypt(secret,id+":entry",encoder.encode(JSON.stringify(data)));
  if(key!==secret)return;
  await request((allowStandard?"details":"rename")+"?"+new URLSearchParams({id}),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({iv:encode(sealed.iv),data:encode(sealed.data)})});
}
function renderFolderPath(){const path=$("vault-folder-path");if(!path)return;path.replaceChildren(button("Vault root",()=>void run(async()=>{currentFolder=null;await showFiles(key);})));const chain=[];let id=currentFolder;const seen=new Set();while(id&&!seen.has(id)){seen.add(id);const f=folderItems.find(x=>x.id===id);if(!f)break;chain.unshift(f);id=f.parent;}for(const f of chain)path.append(button(f.name,()=>void run(async()=>{currentFolder=f.id;await showFiles(key);})));}
$("vault-new-folder").onclick=()=>void run(async()=>{const secret=key;if(!secret)return;const name=prompt("Folder name")?.trim();if(!name)return;if(encoder.encode(name).length>512)throw Error("Folder name too long.");await saveItem(secret,name,"folder",encoder.encode("{}"),undefined,currentFolder,true);await showFiles(secret);});

$("vault-restore-selected").onclick=()=>void run(async()=>{const secret=key;if(!secret)return;for(const row of selectedRows()){const item=activeItems.get(row.dataset.id);if(item?.trashed&&key===secret)await updateMetadata(secret,row.dataset.id,{...item,trashed:false,parent:restoreParent(item.parent)});}await showFiles(secret);});
$("vault-empty-trash").onclick=()=>void run(async()=>{const secret=key;if(!secret||!vaultPremium||!confirm("Permanently delete all recycled items? This cannot be undone."))return;for(const [id,item] of activeItems){if(key!==secret)return;if(item.trashed&&![...activeItems.values()].some(x=>x.parent===id))await request("remove?"+new URLSearchParams({id}),{method:"POST"});}await showFiles(secret);});

async function purgeExpiredVault(secret){if(purgingVault||!vaultPremium||key!==secret)return;purgingVault=true;try{let changed=false;for(const [id,item] of activeItems){if(key!==secret)return;if(item.trashed&&Number.isFinite(item.trashedAt)&&item.trashedAt<=Date.now()-30*86400000&&![...activeItems.values()].some(x=>x.parent===id)){await request("remove?"+new URLSearchParams({id}),{method:"POST"});changed=true;}}if(changed&&key===secret)await showFiles(secret);}catch{status.textContent="Recycle bin cleanup will retry next time Vault opens.";}finally{purgingVault=false;}}

function restoreParent(parent){const folder=activeItems.get(parent);return folder?.type==="folder"&&!folder.trashed?parent:null;}
async function moveVaultFile(secret,id,parent){if(!vaultPremium||key!==secret)return;const item=activeItems.get(id);if(!item||item.type!=="file"||item.trashed)throw Error("Select an active encrypted file.");if(parent!==null&&restoreParent(parent)!==parent)throw Error("Destination folder unavailable.");if((item.parent||null)===parent)return;await updateMetadata(secret,id,{...item,parent});await showFiles(secret);status.textContent="Encrypted file moved.";}

async function loadVaultBackups(){
  if(!owner||!vaultPremium){$("vault-backup-panel").hidden=true;return;}
  $("vault-backup-panel").hidden=false;
  try{
    const {backups=[]}=await (await request("backups")).json();
    const list=$("vault-backup-list"),fragment=document.createDocumentFragment();
    for(const backup of backups){
      const row=document.createElement("li");row.className="vault-backup-row";
      const details=document.createElement("div");details.className="vault-backup-details";
      const heading=document.createElement("strong");
      const kind=backup.kind==="daily"?"Daily recovery point":backup.kind==="pre-restore"?"Safety copy before restore":"Manual recovery point";
      heading.textContent=kind+" · "+new Date(backup.created_at).toLocaleString();
      const summary=document.createElement("span");summary.className="vault-entry-type";
      summary.textContent=backup.file_count+" items · "+(Number(backup.total_bytes||0)/1048576).toFixed(2)+" MiB";
      details.append(heading,summary);
      const restore=button("Restore",()=>restoreVaultBackup(backup.id));
      restore.classList.add("vault-backup-restore");
      restore.setAttribute("aria-label","Restore recovery point from "+new Date(backup.created_at).toLocaleString());
      row.append(details,restore);fragment.append(row);
    }
    list.replaceChildren(fragment);
    $("vault-backup-empty").hidden=backups.length>0;
    $("vault-backup-create").hidden=!key;
  }catch(error){
    $("vault-backup-status").textContent=error.message||"Recovery points could not be loaded.";
  }
}

async function maybeCreateDailyVaultBackup(secret){
  const today=new Date().toISOString().slice(0,10);
  if(!vaultPremium||key!==secret||dailyBackupCheckedDay===today)return;
  dailyBackupCheckedDay=today;
  try{
    const result=await (await request("backup?mode=daily",{method:"POST"})).json();
    if(key!==secret)return;
    if(result.created)$("vault-backup-status").textContent="Today's encrypted recovery point has been created.";
    await loadVaultBackups();
  }catch(error){
    if(key===secret){dailyBackupCheckedDay="";$("vault-backup-status").textContent="Daily recovery point could not be created: "+(error.message||"Please try again later.");}
  }
}

$("vault-backup-create").onclick=()=>void run(async()=>{
  const secret=key;
  if(!secret||!vaultPremium)throw Error("Unlock Vault Shield to create a recovery point.");
  $("vault-backup-status").textContent="Creating an encrypted recovery point…";
  const result=await (await request("backup",{method:"POST"})).json();
  if(key!==secret)return;
  $("vault-backup-status").textContent=result.created?"Encrypted recovery point created.":"A recovery point already exists.";
  await loadVaultBackups();
},$("vault-backup-status"));

function restoreVaultBackup(id){
  if(!vaultPremium||!owner)return;
  if(!confirm("Restore this Vault recovery point? This replaces the current Vault contents. Shield first saves a separate safety copy. You will need the passphrase that was used when this recovery point was created."))return;
  void run(async()=>{
    $("vault-backup-status").textContent="Restoring encrypted recovery point…";
    const result=await (await request("restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({backupId:id})})).json();
    lock("Recovery point restored. Unlock Vault with the passphrase that was in use when that recovery point was created.");
    await refreshConfiguration();
    $("vault-backup-status").textContent="Restored "+result.fileCount+" encrypted items."+(result.safetyBackupId?" A safety copy of the previous Vault was also saved.":"");
  },$("vault-backup-status"));
}

function renderVaultBrand(){const name=vaultPremium?"Vault Shield":"Vault Standard";$("vault-plan-title").textContent=name;document.title=name+" | OneDock";const link=$("vault-plan-title").nextElementSibling;if(link){link.textContent=vaultPremium?"Manage Vault Shield":"Upgrade to Vault Shield";link.href=vaultPremium?"/storage#addons":"/addons";link.classList.toggle("vault-upgrade-button",!vaultPremium);}document.querySelector(".vault-heading")?.classList.toggle("vault-shield",vaultPremium);}

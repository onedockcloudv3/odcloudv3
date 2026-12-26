const el=id=>document.getElementById(id);
let installedComponents={sync:true,backup:true,drive:true};
window.zunko.components().then(value=>{installedComponents=value;for(const node of document.querySelectorAll("[data-component]"))if(!value[node.dataset.component])node.hidden=true;}).catch(()=>{});
function error(e){el("error").textContent=(e.message||String(e)).replace(/^Error invoking remote method .*?: Error: /,"");}
const tabs = [...document.querySelectorAll("#dashboard-nav button")];
for (const tab of tabs) tab.onclick = () => {
 for (const other of tabs) {
  const selected = other === tab;
  other.setAttribute("aria-pressed", String(selected));
  el("panel-" + other.dataset.panel).hidden = !selected;
 }
};

for(const button of document.querySelectorAll("[data-go]"))button.onclick=()=>tabs.find(tab=>tab.dataset.panel===button.dataset.go)?.click();
let wizardStep=1;
function showStep(step){if(step===2&&!installedComponents.sync)step=3;wizardStep=step;for(let i=1;i<=3;i++){el("wizard-"+i).hidden=i!==step;if(i===step)el("step-"+i).setAttribute("aria-current","step");else el("step-"+i).removeAttribute("aria-current");el("step-"+i).hidden=i===2&&!installedComponents.sync;}el("wizard-back").hidden=step===1;el("wizard-next").hidden=step===3;el("signin").hidden=step!==3;if(step===3)el("setup-review").textContent=el("email").value+" · "+el("root").value+" · "+(el("uploads").checked?"Upload local changes enabled":"Download-only sync");}
el("wizard-next").onclick=()=>{el("error").textContent="";if(wizardStep===1&&(!el("email").reportValidity()||!el("password").reportValidity()))return;if(wizardStep===2&&installedComponents.sync&&!el("root").value)return error("Choose a sync folder first.");showStep(Math.min(3,wizardStep+1));};
el("wizard-back").onclick=()=>showStep(Math.max(1,wizardStep-1));
for(const button of document.querySelectorAll("[data-sync-control]"))button.onclick=()=>window.zunko.control(button.dataset.syncControl).catch(error);
function renderStorage(value) {
 const {cloudStorage, localFree} = value;
 if (cloudStorage) {
  const {usedBytes, limitBytes} = cloudStorage;
  const gb = n => (n / 1073741824).toFixed(2) + " GiB";
  el("cloud-space").textContent = `Cloud storage: ${gb(usedBytes)} used of ${gb(limitBytes)} · ${gb(Math.max(0, limitBytes-usedBytes))} free`;
  el("overview-storage").textContent=el("cloud-space").textContent;
  const meter=el("storage-meter");meter.hidden=false;meter.max=Math.max(1,limitBytes);meter.value=usedBytes;
  el("storage-used").textContent=gb(usedBytes);el("storage-free").textContent=gb(Math.max(0,limitBytes-usedBytes));el("storage-limit").textContent=gb(limitBytes);
  el("storage-total").textContent=limitBytes>0?Math.round(usedBytes/limitBytes*100)+"% used":"No quota available";
  el("storage-warning").textContent=limitBytes>0&&usedBytes>=limitBytes?"Cloud storage is full.":limitBytes>0&&usedBytes/limitBytes>=0.9?"Cloud storage is nearly full.":"";
  const bar = el("cloud-usage");
  bar.hidden = false;
  bar.max = Math.max(1, limitBytes);
  bar.value = usedBytes;
 }
 if(localFree!=null)el("storage-local").textContent=(localFree/1073741824).toFixed(2)+" GiB";
 if (localFree != null) el("disk-space").textContent = `Local free space: ${(localFree / 1073741824).toFixed(2)} GiB`;
}

let issuesKey = "";
async function handleMissing(choice, name = null) {
 const keep = choice === "keep";
 const prompt = keep
  ? (name ? "Keep this file on this PC and clear its notice?" : "Keep these files on this PC and clear their notices?")
  : (name ? "Upload this local copy to Drive?" : "Upload the missing copies to Drive? Large batches may take time and count toward your storage allowance.");
 if (!confirm(prompt)) return;
 const message = el("resolution-status");
 message.textContent = keep ? "Saving your choice…" : "Checking Drive and uploading local copies…";
 try {
  const result = await window.zunko.resolveMissing(choice,name);
  if (keep) message.textContent = result.kept + (result.kept === 1 ? " file kept on this PC." : " files kept on this PC.");
  else {
   message.textContent = result.uploaded + (result.uploaded === 1 ? " copy uploaded." : " copies uploaded.") +
    (result.limited ? " Drive’s upload limit was reached. Wait 15 minutes, then upload the remaining copies." :
    result.quotaFull ? " Drive is out of space for the next file. Free up space or keep the remaining files on this PC." :
    result.remaining ? " Some copies remain. Check the failed files for details." : "");
  }
 } catch (failure) {
  message.textContent = failure.message.replace(/^Error invoking remote method .*?: Error: /, "");
 }
}
el("keep-missing").onclick = () => handleMissing("keep");
el("upload-missing").onclick = () => handleMissing("upload");
el("open-missing").onclick = () => document.querySelector('[data-panel="issues"]').click();

function renderIssues(value) {
 const failures = value.failures || [], conflicts = value.conflicts || [], pending = value.pendingUploads || [];
 const missing = value.missingCloudFiles || [], kept = value.keptMissingCloudFiles || [];
 const disabled = value.status === "syncing" || value.status === "paused";
 const actionable = new Set(value.resolvableConflicts || []);
 const key = JSON.stringify([failures, conflicts, pending, missing, kept, [...actionable], disabled]);
 if (key === issuesKey) return;
 issuesKey = key;
 const count = failures.length + conflicts.length;
 el("overview-issues").textContent=(count+pending.length+missing.length)+" items to review";
 el("issue-count").hidden = count === 0;
 el("issue-count").textContent = count;
 el("no-issues").hidden = count > 0 || pending.length > 0 || missing.length > 0 || kept.length > 0;
 el("open-missing").hidden = !missing.length;
 el("open-missing").textContent = missing.length + (missing.length === 1 ? " file only on this PC" : " files only on this PC");
 el("missing-issues").hidden = !missing.length;
 el("missing-heading").textContent = el("open-missing").textContent;
 el("keep-missing").disabled = el("upload-missing").disabled = disabled;
 el("kept-missing").hidden = !kept.length;
 el("kept-heading").textContent = "Kept on this PC (" + kept.length + ")";
 function missingRow(name,isKept) {
  const row = document.createElement("li");
  const title = document.createElement("p");
  title.textContent = name;
  const controls = document.createElement("div");
  controls.className = "actions";
  for (const [text,action] of [["Show in Explorer",()=>window.zunko.showConflict(name).catch(error)],["Upload to Drive",()=>handleMissing("upload",name)],...(!isKept?[["Keep on this PC",()=>handleMissing("keep",name)]]:[])]) {
   const button = document.createElement("button");
   button.type = "button";
   button.textContent = text;
   button.disabled = disabled && text !== "Show in Explorer";
   button.setAttribute("aria-label",text + ": " + name);
   button.onclick = action;
   controls.append(button);
  }
  row.append(title,controls);
  return row;
 }
 el("missing-list").replaceChildren(...missing.map(name=>missingRow(name,false)));
 el("kept-list").replaceChildren(...kept.map(name=>missingRow(name,true)));
 el("file-issues").hidden = !failures.length;
 el("issue-summary").textContent = failures.length === 1 ? "1 failed file" : failures.length + " failed files";
 el("failures").replaceChildren(...failures.map(failure => {
  const row = document.createElement("div");
  const label = document.createElement("span");
  label.textContent = failure.file + ": " + failure.message;
  const retry = document.createElement("button");
  retry.textContent = "Retry";
  retry.setAttribute("aria-label", "Retry " + failure.file);
  retry.disabled = disabled;
  retry.onclick = async () => {
   retry.disabled = true;
   try { await window.zunko.retry(failure.file); }
   catch (e) { error(e); }
   finally { if (retry.isConnected) retry.disabled = false; }
  };
  row.append(label, retry);
  return row;
 }));
 function fillList(id, values) {
  el(id).replaceChildren(...values.map(value => {
   const row = document.createElement("li");
   row.textContent = value;
   return row;
  }));
 }
 el("conflict-issues").hidden = !conflicts.length;
 el("conflict-list").replaceChildren(...conflicts.map(conflict => {
  const row = document.createElement("li");
  const name = document.createElement("span");
  const show = document.createElement("button");
  name.textContent = conflict;
  show.textContent = "Show in Explorer";
  show.setAttribute("aria-label", "Show in Explorer: " + conflict);
  show.onclick = () => window.zunko.showConflict(conflict).catch(error);
  const controls = document.createElement("div");
  controls.className = "actions";
  controls.append(show);
  if (actionable.has(conflict)) {
   for (const [choice, label, instruction, success] of [
    ["local", "Keep local", "Upload your local file as a new Drive version?", "Kept the local version and saved it to Drive."],
    ["online", "Keep online", "Use the online version here and put the local copy in recovery?", "Kept the online version. The local copy is in .zunko-recovery."],
    ["both", "Keep both", "Use the online version here and save the local version as a separate file?", "Kept both versions. The local copy has a separate filename."],
   ]) {
    const resolve = document.createElement("button");
    resolve.type = "button";
    resolve.textContent = label;
    resolve.disabled = disabled;
    resolve.setAttribute("aria-label", label + ": " + conflict);
    resolve.onclick = async () => {
     if (!confirm(instruction)) return;
     const buttons = [...controls.querySelectorAll("button")];
     for (const button of buttons) button.disabled = true;
     const feedback = el("resolution-status");
     feedback.textContent = "Resolving " + conflict + "…";
     try {
      await window.zunko.resolveConflict(conflict, choice);
      feedback.textContent = success;
     } catch (failure) {
      feedback.textContent = failure.message.replace(/^Error invoking remote method .*?: Error: /, "");
     } finally {
      for (const button of buttons) button.disabled = false;
     }
    };
    controls.append(resolve);
   }
  }
  row.append(name, controls);
  return row;
 }));
 el("pending-issues").hidden = !pending.length;
 el("pending-count").textContent = "(" + pending.length + ")";
 fillList("pending-list", pending);
}

let activityKey = "";
function renderActivity(activity = []) {
 const last = activity.find(entry => entry.failed === 0 && !entry.message);
 el("last-success").textContent = last ? "Last successful sync: " + new Date(last.at).toLocaleString() : "No successful sync recorded yet";
 el("overview-last").textContent=el("last-success").textContent;
 const key = JSON.stringify(activity);
 if (key === activityKey) return;
 activityKey = key;
 el("no-history").hidden = activity.length > 0;
 el("history").replaceChildren(...activity.map(entry => {
  const row = document.createElement("li"), time = document.createElement("time"), text = document.createElement("span");
  time.dateTime = entry.at;
  time.textContent = new Date(entry.at).toLocaleString();
  text.textContent = `${entry.downloaded} downloaded · ${entry.uploaded} uploaded · ${entry.failed} failed` +
   (entry.message ? " · " + entry.message : "");
  row.append(time, text);
  return row;
 }));
}

function render(value) {
 renderFolders(value);
 el("connection").hidden = !!value.connected;
 el("dashboard").hidden = !value.connected;
 if (!value.connected) {
  issuesKey = activityKey = ""; backupKey = backupHistoryKey = undefined;
  el("storage-meter").hidden=true;for(const id of ["storage-used","storage-free","storage-limit","storage-local"])el(id).textContent="—";el("storage-total").textContent="Awaiting server data";el("storage-warning").textContent="";el("overview-storage").textContent="Awaiting server data";
  el("cloud-usage").hidden = true;
  el("cloud-space").textContent = "Cloud storage: awaiting server data";
  el("disk-space").textContent = "";
  if (value.message) error(value.message);
  return;
 }
 renderStorage(value);
 renderIssues(value);
 renderActivity(value.activity);
 const syncing = value.status === "syncing";
 const paused = value.status === "paused";
 el("status").textContent = ({scanned:"Last scan completed",paused:"Synchronisation paused",syncing:"Synchronising…",error:"Attention required"})[value.status] || value.status;
 el("overview-sync").textContent=el("status").textContent;
 el("transfer-summary").textContent=el("status").textContent+" · "+(value.phase||"")+" · "+(value.checked??0)+"/"+(value.total??0)+" checked";
 el("transfer-file").textContent=value.filename||"";
 const overallCopy=el("transfer-overall");overallCopy.hidden=typeof value.checked!=="number";overallCopy.max=Math.max(1,value.total||0);if(value.total)overallCopy.value=value.checked;else overallCopy.removeAttribute("value");
 const currentCopy=el("transfer-current");currentCopy.hidden=!value.filename||!["Uploading","Downloading"].includes(value.phase);currentCopy.max=Math.max(1,value.fileBytes||0);currentCopy.value=value.bytes||0;
 el("transfer-rate").textContent=!currentCopy.hidden&&value.speed>0?(value.speed/1048576).toFixed(2)+" MiB/s · "+Math.ceil(value.eta||0)+" sec remaining":"";
 for(const b of document.querySelectorAll("[data-sync-control]"))b.disabled=b.dataset.syncControl==="resume"?!paused:b.dataset.syncControl==="pause"?paused:paused||syncing;
 el("folder").textContent = value.root || "";
 el("scan").disabled = syncing || paused;
 el("pause").disabled = paused;
 el("resume").disabled = !paused;
 el("downloaded").textContent = value.downloaded ?? "—";
 el("uploaded").textContent = value.uploaded ?? "—";
 el("pending").textContent = value.pendingUploads?.length ?? "—";
 el("conflicts").textContent = value.conflicts?.length ?? "—";
 el("details").textContent = value.message || "";
 el("phase").textContent = value.phase || el("status").textContent;
 const overall = el("overall");
 overall.hidden = typeof value.checked !== "number";
 overall.max = Math.max(1, value.total || 0);
 if (value.total) overall.value = value.checked;
 else overall.removeAttribute("value");
 const duration = value.overallEta == null ? "" : value.overallEta >= 60
  ? ` · approx. ${Math.ceil(value.overallEta / 60)} min remaining` : ` · approx. ${value.overallEta} sec remaining`;
 el("counts").textContent = value.total ? `${value.checked} of ${value.total} file checks${duration}`
  : syncing ? "Counting files…" : "";
 const active = Boolean(value.filename) && ["Uploading", "Downloading"].includes(value.phase);
 el("current-file").textContent = value.filename || "";
 const transfer = el("transfer");
 transfer.hidden = !active;
 transfer.max = Math.max(1, value.fileBytes || 0);
 transfer.value = value.bytes || 0;
 el("transfer-text").textContent = active
  ? `${Math.min(100, Math.round(value.bytes / transfer.max * 100))}% · ${value.bytes.toLocaleString()} / ${value.fileBytes.toLocaleString()} bytes` : "";
 el("speed").textContent = active && value.speed > 0
  ? `${(value.speed / 1048576).toFixed(2)} MiB/s · about ${Math.ceil(value.eta || 0)} seconds remaining` : "";
}
let folderKey="", backupKey, backupHistoryKey;
window.zunko.onStatus(render);window.zunko.status().then(render).catch(error);
window.zunko.startup().then(v=>el("startup").checked=v).catch(error);
el("startup").onchange=async()=>{try{el("startup").checked=await window.zunko.startup(el("startup").checked);}catch(e){error(e);}};
el("choose").onclick=async()=>{try{const root=await window.zunko.choose();if(root)el("root").value=root;}catch(e){error(e);}};
el("setup").onsubmit=async e=>{e.preventDefault();if(wizardStep!==3){el("wizard-next").click();return;}if(installedComponents.sync&&!el("root").value)return error("Choose a sync folder first.");el("signin").disabled=true;el("signin").textContent="Signing in…";el("error").textContent="";try{const r=await window.zunko.configure({root:el("root").value,email:el("email").value,password:el("password").value,code:el("code").value,uploadNew:el("uploads").checked});if(r?.twoFactorRequired){el("code-label").hidden=false;showStep(1);el("code").focus();return;}el("password").value="";el("code").value="";render(await window.zunko.status());}catch(e){error(e);}finally{el("signin").disabled=false;el("signin").textContent="Connect and start sync";}};
for(const action of ["pause","resume","open","scan"])el(action).onclick=()=>window.zunko.control(action).catch(error);

function renderFolders(v){if(!v.connected){folderKey="";return;}if(!v.folderChoices)return;const key=JSON.stringify([v.folderChoices,v.selectedFolders]);if(key===folderKey)return;folderKey=key;el("all-folders").checked=v.selectedFolders===null;const list=el("folder-choices");list.replaceChildren();for(const name of v.folderChoices){const label=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.value=name;check.checked=v.selectedFolders===null||v.selectedFolders.includes(name);label.append(check,document.createTextNode(" "+name));list.append(label);}}
el("save-folders").onclick=async()=>{try{await window.zunko.folders(el("all-folders").checked?null:[...el("folder-choices").querySelectorAll("input:checked")].map(c=>c.value));}catch(e){error(e);}};
el("disconnect").onclick=async()=>{if(!confirm("Disconnect this device? Local files will be retained."))return;try{await window.zunko.disconnect();}catch(e){error(e);}};
el("updates").onclick=()=>window.zunko.updates().catch(error);

el("change-root").onclick=async()=>{try{await window.zunko.changeRoot();}catch(e){error(e);}};
el("stop-folders").onclick=async()=>{try{await window.zunko.folders([]);}catch(e){error(e);}};
el("folder-choices").addEventListener("change",()=>{el("all-folders").checked=false;});
el("all-folders").onchange=()=>{if(el("all-folders").checked)for(const c of el("folder-choices").querySelectorAll("input"))c.checked=true;};


const backupLabels = {success: "Backup succeeded", failed: "Backup failed", missed: "Schedule missed", disconnected: "Backup drive disconnected"};
function renderBackupHistory(history) {
  const key = JSON.stringify(history);
  if (key === backupHistoryKey) return;
  backupHistoryKey = key;
  el("backup-history-empty").hidden = history.length > 0;
  el("backup-history").replaceChildren(...history.map(event => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = backupLabels[event.kind] + " · " + event.label;
    const detail = document.createElement("p");
    detail.className = "muted";
    detail.textContent = new Date(event.at).toLocaleString() +
      (event.kind === "success" ? " · " + event.files + " files checked" : "");
    item.append(title, detail);
    if (event.message) {
      const message = document.createElement("p");
      message.textContent = event.message;
      item.append(message);
    }
    return item;
  }));
}
async function refreshBackup() {
  if (el("dashboard").hidden || (el("panel-backup").hidden && el("panel-overview").hidden && el("panel-transfers").hidden)) return;
  const {jobs, history = [], error: serviceError} = await window.zunko.backupStatus();
  el("overview-backup").textContent=serviceError?"Attention required: "+serviceError:jobs.length?jobs.length+" scheduled · "+jobs.filter(j=>j.running).length+" running · "+jobs.filter(j=>j.error).length+" with errors":"No backup folders configured";
  el("transfer-backup-status").textContent=serviceError||(!jobs.length?"No backup schedules":jobs.filter(j=>j.running).length+" active · "+jobs.length+" scheduled");
  el("transfer-backup-jobs").replaceChildren(...jobs.map(job=>{const row=document.createElement("div");row.className="transfer-job";const name=document.createElement("strong");name.textContent=job.folder;const state=document.createElement("p");state.textContent=job.running?"Checking files · "+job.scanned+" processed":job.paused?"Paused":job.error?"Retry pending: "+job.error:"Next run: "+new Date(job.nextRun).toLocaleString();row.append(name,state);return row;}));
  renderBackupHistory(history);
  const key = JSON.stringify(jobs);
  if (serviceError) el("backup-message").textContent = serviceError;
  if (key === backupKey) return;
  backupKey = key;
  const list = el("backup-jobs");
  list.replaceChildren();
  function line(parent, value, tag = "p") {
    const item = document.createElement(tag);
    item.textContent = value;
    parent.append(item);
  }
  if (!jobs.length) line(list, "No folders scheduled.", "li");
  for (const job of jobs) {
    const row = document.createElement("li");
    line(row, job.folder, "strong");
    line(row, "Last successful run · " + (job.lastSuccess ? new Date(job.lastSuccess).toLocaleString() : "Never"));
    if (job.paused) line(row, "Backup paused · retained copies are unchanged");
    else if (job.running) line(row, "Checking files · " + job.scanned + " processed");
    else line(row, (job.error ? "Next retry · " : "Next run · ") + new Date(job.nextRun).toLocaleString());
    if (job.error && !job.running) line(row, job.error);
    const actions = document.createElement("div");
    actions.className = "actions";
    const select = el("backup-schedule").cloneNode(true);
    select.removeAttribute("id");
    select.setAttribute("aria-label", "Schedule for " + job.folder);
    select.value = job.schedule;
    select.disabled = job.running;
    select.onchange = () => changeBackup(() => window.zunko.backupUpdate(job.id, "schedule", select.value));
    actions.append(select);
    function button(label, handler) {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = label;
      item.disabled = job.running;
      item.onclick = handler;
      actions.append(item);
    }
    if (!job.paused) button("Run now", () => changeBackup(() => window.zunko.backupUpdate(job.id, "run")));
    button(job.paused ? "Resume backup" : "Pause backup", () => changeBackup(() => window.zunko.backupUpdate(job.id, job.paused ? "resume" : "pause")));
    button("Stop scheduling", () => {
      if (window.confirm("Stop scheduling this folder? Saved copies will remain in OneDock Backup.")) {
        changeBackup(() => window.zunko.backupUpdate(job.id, "remove"));
      }
    });
    row.append(actions);
    list.append(row);
  }
}
async function changeBackup(operation) {
  el("backup-message").textContent = "";
  try {
    await operation();
    await refreshBackup();
  } catch (err) {
    el("backup-message").textContent = err.message;
  }
}
el("backup-add-pc").onclick = async () => {
  const folders=[...document.querySelectorAll("#pc-folder-choices input:checked")].map(input=>input.value);
  if(!folders.length){el("backup-message").textContent="Select at least one Windows folder.";return;}
  const button=el("backup-add-pc");button.disabled=true;el("backup-message").textContent="Adding selected Windows folders…";
  try { const results=await window.zunko.backupAddStandard(folders,el("backup-schedule").value);const added=results.filter(x=>x.added).length;const skipped=results.filter(x=>!x.added);el("backup-message").textContent=added+" folder(s) added to automatic backup."+(skipped.length?" "+skipped.map(x=>x.name+": "+x.error).join(" · "):"");await refreshBackup(); }
  catch(err){el("backup-message").textContent=err.message;}finally{button.disabled=false;}
};
el("backup-add").onclick = async () => {
  el("backup-add").disabled = true;
  try {
    await changeBackup(() => window.zunko.backupAdd(el("backup-schedule").value));
  } finally {
    el("backup-add").disabled = false;
  }
};
let driveFolderId=null,driveBreadcrumbs=[];

async function refreshCloudProviderStatus(){
 try{const value=await window.zunko.cloudProviderStatus();el("cloud-provider-status").textContent=value.registered?"OneDock Drive is registered in Explorer: "+value.root:"OneDock Drive is not connected to Explorer.";el("cloud-provider-connect").disabled=!!value.registered;el("cloud-provider-disconnect").disabled=!value.registered;el("cloud-provider-refresh").disabled=!value.registered;}
 catch(e){el("cloud-provider-status").textContent=e.message;}
}
el("cloud-provider-connect").onclick=async()=>{el("cloud-provider-status").textContent="Registering OneDock Drive…";try{await window.zunko.cloudProviderRegister();await window.zunko.cloudProviderRefresh();await refreshCloudProviderStatus();}catch(e){el("cloud-provider-status").textContent=e.message;}};
el("cloud-provider-refresh").onclick=async()=>{el("cloud-provider-status").textContent="Refreshing Explorer placeholders…";try{const result=await window.zunko.cloudProviderRefresh();el("cloud-provider-status").textContent="Explorer refreshed: "+result.folders+" folders and "+result.files+" files."; }catch(e){el("cloud-provider-status").textContent=e.message;}};
el("cloud-provider-disconnect").onclick=async()=>{if(!confirm("Disconnect OneDock Drive from File Explorer? Cloud files will remain in your account."))return;try{await window.zunko.cloudProviderUnregister();await refreshCloudProviderStatus();}catch(e){el("cloud-provider-status").textContent=e.message;}};
window.zunko.onCloudProviderProgress(value=>{
 const progress=el("cloud-provider-progress");progress.hidden=value.phase!=="started";
 if(value.phase==="started")el("cloud-provider-status").textContent="Downloading a cloud-only file…";
 else if(value.phase==="complete"){progress.hidden=true;el("cloud-provider-status").textContent=value.message||"File downloaded.";}
 else if(value.phase==="error"){progress.hidden=true;el("cloud-provider-status").textContent=value.message||"Download failed.";}
});
refreshCloudProviderStatus();
\nfunction driveButton(label,handler){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=handler;return b;}
function driveStatus(message){el("drive-message").textContent=message;}
async function refreshDrive(){
 if(el("dashboard").hidden)return;
 driveStatus("Loading your cloud Drive…");
 try{
  const [folderData,fileData]=await Promise.all([window.zunko.driveListFolders(driveFolderId),window.zunko.driveListFiles(driveFolderId,el("drive-search").value.trim())]);
  driveBreadcrumbs=folderData.breadcrumbs||[];
  const crumbs=el("drive-breadcrumbs");crumbs.replaceChildren(driveButton("My Drive",()=>{driveFolderId=null;el("drive-search").value="";refreshDrive();}));
  for(const crumb of driveBreadcrumbs){crumbs.append(driveButton("› "+crumb.name,()=>{driveFolderId=crumb.id;el("drive-search").value="";refreshDrive();}));}
  const list=el("drive-list");list.replaceChildren();
  const row=(name,meta,actions)=>{const item=document.createElement("div");item.className="drive-row";const info=document.createElement("div");const title=document.createElement("div");title.className="drive-name";title.textContent=name;const detail=document.createElement("div");detail.className="drive-meta";detail.textContent=meta;info.append(title,detail);const controls=document.createElement("div");controls.className="actions";for(const action of actions)controls.append(action);item.append(info,controls);list.append(item);};
  for(const folder of folderData.folders||[])row("📁 "+folder.name,"Folder",[
   driveButton("Open",()=>{driveFolderId=folder.id;el("drive-search").value="";refreshDrive();}),
   driveButton("Rename",async()=>{const name=prompt("New folder name",folder.name);if(!name||name===folder.name)return;try{await window.zunko.driveManageFolder("rename",folder.id,null,name);await refreshDrive();}catch(e){driveStatus(e.message);}}),
   driveButton("Move",async()=>{const dest=prompt("Enter destination folder ID, or leave blank for My Drive",folderData.folder?.parent_id||"");if(dest===null)return;try{await window.zunko.driveManageFolder("move",folder.id,dest||null);await refreshDrive();}catch(e){driveStatus(e.message);}})
  ]);
  for(const file of fileData.files||[]){
   const size=Number(file.bytes||0),meta=(size/1048576).toFixed(size<1048576?3:1)+" MB"+(file.updated_at?" · "+new Date(file.updated_at).toLocaleDateString():"");
   row("📄 "+file.name,meta,[
    driveButton("Download",async()=>{try{driveStatus("Preparing download…");const result=await window.zunko.driveDownload(file.id,file.name);driveStatus(result.cancelled?"Download cancelled.":"File saved to "+result.path);}catch(e){driveStatus(e.message);}}),
    driveButton("Rename",async()=>{const name=prompt("New file name",file.name);if(!name||name===file.name)return;try{await window.zunko.driveManageFile("rename-file",file.id,null,name);await refreshDrive();}catch(e){driveStatus(e.message);}}),
    driveButton("Move",async()=>{const dest=prompt("Enter destination folder ID, or leave blank for My Drive",driveFolderId||"");if(dest===null)return;try{await window.zunko.driveManageFile("move-file",file.id,dest||null);await refreshDrive();}catch(e){driveStatus(e.message);}}),
    driveButton("Delete",async()=>{if(!confirm("Move "+file.name+" to Drive Trash?"))return;try{await window.zunko.driveManageFile("trash-file",file.id);await refreshDrive();}catch(e){driveStatus(e.message);}})
   ]);
  }
  if(!(folderData.folders||[]).length&&!(fileData.files||[]).length){const empty=document.createElement("p");empty.className="muted";empty.textContent="This folder is empty.";list.append(empty);}
  driveStatus((folderData.folders||[]).length+" folders · "+(fileData.files||[]).length+" files"+(fileData.hasMore?" · More files are available in Drive on the web":""));
 }catch(error){driveStatus(error.message);}
}
el("drive-refresh").onclick=refreshDrive;
el("drive-search-button").onclick=refreshDrive;
el("drive-search").onkeydown=event=>{if(event.key==="Enter")refreshDrive();};
el("drive-new-folder").onclick=async()=>{const name=prompt("Name for the new folder");if(!name)return;try{await window.zunko.driveCreateFolder(name,driveFolderId);await refreshDrive();}catch(e){driveStatus(e.message);}};
el("drive-upload-button").onclick=()=>el("drive-upload-input").click();
el("drive-upload-input").onchange=async()=>{const files=[...el("drive-upload-input").files];el("drive-upload-input").value="";for(const file of files){try{driveStatus("Uploading "+file.name+"…");await window.zunko.driveUpload(driveFolderId,file.name,new Uint8Array(await file.arrayBuffer()));}catch(e){driveStatus(file.name+": "+e.message);return;}}await refreshDrive();};
document.querySelector('[data-panel="drive"]').addEventListener("click",()=>refreshDrive());
window.zunko.onBackupOpen?.(() => document.querySelector('[data-panel="backup"]').click());
document.querySelector('[data-panel="backup"]').addEventListener("click", () => changeBackup(refreshBackup));
setInterval(() => {
  refreshBackup().catch(err => { el("backup-message").textContent = err.message; });
}, 2000);

window.zunko.onPanel?.(panel=>tabs.find(tab=>tab.dataset.panel===panel)?.click());

const themeMedia=matchMedia("(prefers-color-scheme: dark)");
function applyTheme(){document.documentElement.dataset.theme=el("theme").value==="system"?(themeMedia.matches?"dark":"light"):el("theme").value;}
themeMedia.addEventListener("change",applyTheme);
const preferenceIds=["theme","notify-sync","notify-backup","notify-quota"];
function showPreferences(p){el("theme").value=p.theme;el("notify-sync").checked=p.sync;el("notify-backup").checked=p.backup;el("notify-quota").checked=p.quota;applyTheme();}
for(const id of preferenceIds)el(id).disabled=true;
window.zunko.preferences().then(p=>{showPreferences(p);for(const id of preferenceIds)el(id).disabled=false;}).catch(error);
for(const id of preferenceIds)el(id).onchange=async()=>{const next={theme:el("theme").value,sync:el("notify-sync").checked,backup:el("notify-backup").checked,quota:el("notify-quota").checked};applyTheme();for(const key of preferenceIds)el(key).disabled=true;try{showPreferences(await window.zunko.preferences(next));el("settings-message").textContent="Preferences saved.";}catch(e){el("settings-message").textContent=e.message;try{showPreferences(await window.zunko.preferences());}catch{}}finally{for(const key of preferenceIds)el(key).disabled=false;}};
el("notify-test").onclick=async()=>{try{el("settings-message").textContent=await window.zunko.testNotification()?"Notification requested. Check Windows notification settings if it does not appear.":"Windows notifications are unavailable.";}catch(e){el("settings-message").textContent=e.message;}};

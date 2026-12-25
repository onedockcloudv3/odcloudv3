export async function runUploadBatch(entries, upload, onChange) {
  let uploaded = 0;
  let failed = 0;
  let removed = 0;
  let skipped = 0;
  const pending = entries.values();

  async function transfer() {
    for (const entry of pending) {
      if(entry.status==="removed"){removed++;continue;}
      if(entry.status==="paused"&&entry.skipBatch){entry.skipBatch=false;failed++;onChange(entry,uploaded,failed);continue;}
      entry.pauseRequested = false;
      entry.status = "uploading";
      entry.controller = new AbortController();
      entry.loaded = 0;
      entry.total = entry.file.size;
      entry.speed = 0;
      const started = performance.now();
      onChange(entry, uploaded, failed);
      try {
        const outcome = await upload(entry.file, entry.id, entry.destination, (loaded, total) => {
          entry.loaded = loaded;
          entry.total = total;
          entry.speed = loaded / Math.max(0.1, (performance.now() - started) / 1000);
          onChange(entry, uploaded, failed);
        }, entry.controller.signal);
        if (outcome?.skipped) {
          entry.status = "skipped";
          entry.file = null;
          entry.error = outcome.reason || "Skipped: this song is already in My Music or Flow.";
          skipped++;
        } else {
          entry.status = "uploaded";
          entry.file = null;
          entry.error = "";
          uploaded++;
        }
      } catch (error) {
        if(entry.cancelAllRequested){entry.status="removed";entry.controller=null;removed++;onChange(entry,uploaded,failed);continue;}
        entry.status = entry.pauseRequested ? "paused" : "failed";
        entry.error = error?.name === "AbortError" ? "Cancelled. Retry to check or restart upload." : error instanceof Error ? error.message : "Upload failed.";
        failed++;
      }
      entry.controller = null;
      onChange(entry, uploaded, failed);
    }
  }

  await Promise.all(Array.from({length: Math.min(1, entries.length)}, transfer));
  return {uploaded, failed, removed};
}

export function bindUploadQueue({form, dropzone, upload, refresh, getDestination, getDestinationName}) {
  const input = form.elements.file;
  const picker = form.querySelector("#choose-upload");

  const start = document.querySelector("#start-upload");
  const summary = document.querySelector("#upload-summary");
  const panel = document.querySelector("#upload-panel");
  const title = document.querySelector("#upload-title");
  const meter = document.querySelector("#drive-upload-meter");
  const result = document.querySelector("#upload-batch-result");
  const list = document.querySelector("#upload-queue");
  const toast = document.querySelector("#upload-toast");
  const items = new Map();
  let persistenceAvailable = true;
  const dbReady = (async()=>{
    const response=await fetch("/api/account/session",{cache:"no-store"});
    if(!response.ok)throw new Error("Sign in required");
    const {user}=await response.json();
    if(!user?.id)throw new Error("Account unavailable");
    return new Promise((resolve,reject)=>{
    const open=indexedDB.open("zunko-upload-queue-"+user.id,1);
    open.onupgradeneeded=()=>open.result.createObjectStore("entries",{keyPath:"id"});
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
    });
  })();
  async function persist(entry, remove=false){
    try{
      const db=await dbReady;
      const tx=db.transaction("entries","readwrite");
      if(remove)tx.objectStore("entries").delete(entry.id);
      else tx.objectStore("entries").put({id:entry.id,file:entry.file,destination:entry.destination,destinationName:entry.destinationName,status:entry.status,error:entry.error});
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    }catch{persistenceAvailable=false;summary.textContent="Browser could not save the upload queue.";}
  }
  let busy = false;
  let toastTimer;
  let completed = false;
  const close = document.querySelector("#upload-close");
  const cancelAll=document.querySelector("#upload-cancel-all");
  cancelAll.addEventListener("click",()=>{
    const entries=[...items.keys()].filter(entry=>entry.status!=="uploaded"&&entry.status!=="removed"&&entry.status!=="skipped");
    if(!entries.length||!window.confirm("Cancel all unfinished uploads? Completed files will remain in Drive."))return;
    for(const entry of entries){entry.cancelAllRequested=true;if(entry.status==="uploading"){entry.controller?.abort();}else{entry.status="removed";remove(entry);}}
    result.textContent=busy?"Cancelling unfinished uploads…":"All pending uploads cancelled.";
    updateControls();
  });
  const removePending = document.querySelector("#upload-remove-pending");
  removePending.addEventListener("click",()=>{
    const pending=stagedFiles();
    if(!pending.length||!window.confirm(`Remove ${pending.length} pending uploads? Active uploads will continue.`))return;
    for(const entry of pending){entry.status="removed";remove(entry);}
    result.textContent=`${pending.length} pending uploads removed.`;
    updateControls();
  });
  function openPanel() {
    if (!panel.open) panel.show();
    if(!busy&&!items.size&&!completed){title.textContent="Uploads";summary.textContent="No active uploads.";result.textContent="";}
    panel.classList.remove("upload-minimised");
    updateControls();
  }
  function closePanel() {
    if (!busy && !items.size) {
      completed=false;
      summary.textContent="";
      result.textContent="";
    }
    panel.close();
    updateControls();
  }
  close.addEventListener("click", () => {if(busy){panel.classList.toggle("upload-minimised");updateControls();}else closePanel();});
  panel.addEventListener("cancel", event => {
    event.preventDefault();
    closePanel();
  });

  const retryAll=document.createElement("button");retryAll.type="button";retryAll.textContent="Resume / retry all";start.after(retryAll);
  retryAll.onclick=()=>void run([...items.keys()].filter(e=>["paused","failed"].includes(e.status)));
  const pauseAll=document.createElement("button");pauseAll.type="button";pauseAll.textContent="Pause batch";start.after(pauseAll);
  pauseAll.onclick=()=>{for(const e of items.keys()){if(e.status==="uploading"){e.pauseRequested=true;e.controller?.abort();}else if(e.status==="queued"){e.status="paused";e.skipBatch=true;e.render();void persist(e);}}updateControls();};
  function stagedFiles() {
    return [...items.keys()].filter(entry => entry.status === "queued");
  }

  function updateControls() {
    const staged = stagedFiles().length;
    retryAll.hidden=busy||![...items.keys()].some(e=>["paused","failed"].includes(e.status));pauseAll.hidden=!busy;
    close.textContent = busy ? (panel.classList.contains("upload-minimised") ? "Expand" : "Minimise") : "Close";
    removePending.hidden = staged === 0;
    cancelAll.hidden = ![...items.keys()].some(entry=>entry.status!=="uploaded"&&entry.status!=="removed"&&entry.status!=="skipped"&&!entry.cancelAllRequested);
    start.hidden = busy || staged === 0;
    start.disabled = busy || staged === 0;

    picker.disabled = input.disabled = busy;
    for (const button of list.querySelectorAll("button")) button.disabled = busy && button.dataset.cancel !== "true";
  }

  function remove(entry) {
    void persist(entry,true);
    items.get(entry).remove();
    items.delete(entry);
  }

  function showSuccess(count) {
    clearTimeout(toastTimer);
    toast.textContent = count === 1 ? "1 file uploaded." : count + " files uploaded.";
    toastTimer = setTimeout(() => {toast.textContent = "";}, 4500);
  }

  function makeEntry(file, destination, destinationName, savedId, savedStatus, savedError) {
    const entry = {file, destination, id: savedId || crypto.randomUUID(), destinationName, name: file.name, status: ["failed","paused"].includes(savedStatus) ? savedStatus : "queued", error: savedError || ""};
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = entry.name;
    name.className = "upload-name";
    const detail = document.createElement("span");
    const actions = document.createElement("div");
    actions.className = "file-actions";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.setAttribute("aria-label", "Retry upload of " + entry.name);
    retry.addEventListener("click", () => run([entry]));
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Remove";
    dismiss.setAttribute("aria-label", "Remove " + entry.name + " from the upload queue");
    dismiss.addEventListener("click", () => {
      if (busy) return;
      remove(entry);
      updateControls();
      if (!panel.open && !picker.closest("[hidden]")) picker.focus();
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.dataset.cancel = "true";
    cancel.setAttribute("aria-label", "Cancel upload of " + entry.name);
    cancel.addEventListener("click", () => {entry.cancelAllRequested=true;entry.controller?.abort();});
    const pause = document.createElement("button");
    pause.type = "button";
    pause.textContent = "Pause";
    pause.dataset.cancel = "true";
    pause.setAttribute("aria-label", "Pause upload of " + entry.name);
    pause.addEventListener("click", () => {
      entry.pauseRequested = true;
      entry.controller?.abort();
    });
    const meter = document.createElement("progress");
    meter.max = 100;
    meter.setAttribute("aria-label", "Upload progress for " + entry.name);
    actions.append(detail, meter, pause, cancel, retry, dismiss);
    row.append(name, actions);

    entry.render = () => {
      detail.textContent = {
        queued: "Ready for " + destinationName,
        uploading: entry.total && entry.loaded >= entry.total ? "Processing on server…" : `${entry.total ? Math.min(100, Math.floor(entry.loaded / entry.total * 100)) : 0}% · ${(entry.speed / 1048576).toFixed(2)} MB/s`,
        uploaded: "Uploaded",
        skipped: entry.error || "Skipped: this song is already in My Music or Flow.",
        failed: entry.error,
        paused: "Paused — resume to retry transfer",
        removed: "Cancelled",
      }[entry.status];
      meter.hidden = entry.status !== "uploading";
      meter.value = entry.total ? Math.min(100, entry.loaded / entry.total * 100) : 0;
      cancel.hidden = entry.status !== "uploading";
      detail.dataset.error = entry.status === "failed";
      pause.hidden = entry.status !== "uploading";
      retry.textContent = entry.status === "paused" ? "Resume" : "Retry";
      retry.hidden = entry.status !== "failed" && entry.status !== "paused";
      dismiss.hidden = entry.status === "uploading" || entry.status === "uploaded" || entry.status === "skipped";
    };
    entry.render();
    list.append(row);
    items.set(entry, row);
    if(!savedId) void persist(entry);
  }

  async function run(entries) {
    if (busy || !entries.length) return;
    for(const e of entries)e.skipBatch=false;
    busy = true;
    completed = false;
    title.textContent = "Uploading to Drive";
    result.textContent = "";
    meter.max = entries.length;
    meter.value = 0;
    meter.hidden = false;
    function updateBatch(done) {
      const percentage = Math.floor(done / entries.length * 100);
      summary.textContent = `${done} of ${entries.length} uploaded · ${percentage}%`;
      meter.value = done;
    }
    updateBatch(0);
    openPanel();
    try {
      const {uploaded, failed, removed} = await runUploadBatch(entries, upload, (entry, done) => {
        entry.render();
        if (entry.status === "failed" || entry.status === "paused") void persist(entry);
        if (entry.status === "uploaded" || entry.status === "removed" || entry.status === "skipped") void persist(entry,true);
        updateBatch(done);
      });
      for (const entry of entries) if ((entry.status === "uploaded" || entry.status==="removed") && items.has(entry)) remove(entry);
      const skipped = entries.filter(entry => entry.status === "skipped").length;
      title.textContent = failed || removed || skipped ? "Upload finished" : "Upload complete";
      const skippedNotes = entries.filter(entry => entry.status === "skipped").map(entry => entry.error).filter(Boolean);
      result.textContent = [failed ? `${failed} interrupted or failed.` : "", removed ? `${removed} cancelled or removed.` : "", skipped ? `${skipped} skipped as duplicate${skipped === 1 ? "" : "s"}.` : "", ...skippedNotes].filter(Boolean).join(" ");
      completed = true;
      if (uploaded && !skipped) {
        showSuccess(uploaded);
        // The upload dialog is modal: its backdrop blocks clicks on the refreshed
        // Drive list. Close it as soon as transfer completion is confirmed, before
        // waiting for the file list and quota refresh requests.
        closePanel();
        try {
          await refresh();
        } catch {
          result.textContent += " Refresh Drive to reload the file list.";
        }
      }
    } finally {
      busy = false;
      updateControls();
      if(!items.size && title.textContent==="Upload complete")setTimeout(()=>{if(!busy&&!items.size&&title.textContent==="Upload complete")closePanel();},1800);
    }
  }

  function queue(files) {
    if (busy || !files.length) return;
    const destination = getDestination();
    const destinationName = getDestinationName();
    for (const file of files) {if([...items.keys()].some(e=>e.destination===destination&&e.file?.name===file.name&&e.file?.size===file.size&&e.file?.lastModified===file.lastModified))continue;makeEntry(file, destination, destinationName);}
    form.reset();
    void run(stagedFiles());
  }

  // Restore only from the authenticated account database.
  dbReady.then(db=>{
    const request=db.transaction("entries","readonly").objectStore("entries").getAll();
    request.onsuccess=()=>{
      const entries=request.result;
      if(!entries.length)return;
      if(!window.confirm("Restore unfinished uploads for your OneDock account? Cancel discards these unfinished uploads.")){
        const tx=db.transaction("entries","readwrite");
        for(const entry of entries)if(![...items.keys()].some(item=>item.id===entry.id))tx.objectStore("entries").delete(entry.id);
        tx.onerror=()=>{summary.textContent="Could not clear unfinished uploads. Please try again.";};
        return;
      }
      {
        for(const entry of entries) {
          if (![...items.keys()].some(item=>item.id===entry.id)) makeEntry(entry.file,entry.destination,entry.destinationName,entry.id,entry.status,entry.error);
        }
        if (!busy) {
          title.textContent="Uploads";
          result.textContent="Unfinished uploads restored.";
          openPanel();
        }
      }
    };
  }).catch(()=>{persistenceAvailable=false;summary.textContent="Upload recovery unavailable in this browser.";});
  window.addEventListener("beforeunload", event => {
    if (busy || (!persistenceAvailable && items.size)) { event.preventDefault(); event.returnValue = ""; }
  });
  start.addEventListener("click", () => run(stagedFiles()));

  const draggingFiles = event => Array.from(event.dataTransfer?.types ?? []).includes("Files");
  let dragDepth = 0;
  dropzone.addEventListener("dragenter", event => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    dropzone.dataset.dragging = String(!busy);
  });
  dropzone.addEventListener("dragleave", event => {
    if (!draggingFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) delete dropzone.dataset.dragging;
  });
  dropzone.addEventListener("dragover", event => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? "none" : "copy";
  });
  dropzone.addEventListener("drop", event => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    delete dropzone.dataset.dragging;
    if (busy) {
      result.textContent = "Wait for the current upload before dropping more files.";
      openPanel();
    } else {
      queue(event.dataTransfer.files);
    }
  });
  function filesOutsideUploadTarget(event) {
    return draggingFiles(event) && !dropzone.contains(event.target) && !event.target.matches?.('input[type="file"]');
  }
  document.addEventListener("dragover", event => {
    if (filesOutsideUploadTarget(event)) event.preventDefault();
  });
  document.addEventListener("drop", event => {
    if (!filesOutsideUploadTarget(event)) return;
    event.preventDefault();
    dragDepth = 0;
    delete dropzone.dataset.dragging;
  });

  picker.addEventListener("click", () => input.click());
  input.addEventListener("change", () => queue(input.files));
  form.addEventListener("submit", event => event.preventDefault());
}

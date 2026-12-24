import {createHash, randomUUID} from "node:crypto";
import {lstat, open, readdir, readFile, realpath, rename, writeFile} from "node:fs/promises";
import path from "node:path";
import {hashLargeBackup, uploadLargeBackup, partBytes, maxBackupBytes} from "./large-backup.mjs";

const intervals = {hourly: 3600000, daily: 86400000, weekly: 604800000};
const retryDelay = 300000;
const snapshotLimit = 10_000;
const missedGrace = 15 * 60_000;
const folderLabel = folder => path.basename(folder) || path.parse(folder).root.replace(/[\\/]+$/, "");
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;
const identity = stat => [String(stat.dev), String(stat.ino)].join(":");

async function directory(folder) {
  const stat = await lstat(folder, {bigint: true});
  const resolved = await realpath(folder);
  const equal = process.platform === "win32" ? resolved.toLowerCase() === folder.toLowerCase() : resolved === folder;
  if (!stat.isDirectory() || !equal) throw new Error("Choose a physical folder or drive.");
  return stat;
}

export async function startFolderBackup({origin, token, statePath, onAlert = () => {}}) {
  let jobs = [];
  let history = [];
  let pending = [];
  try {
    const state = JSON.parse(await readFile(statePath, "utf8"));
    if (Array.isArray(state)) jobs = state;
    else ({jobs, history, pending} = state);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const controller = new AbortController();
  let writes = Promise.resolve();
  let running;
  let sending;
  let nextReport = 0;
  let current;
  let progress = 0;
  const errors = new Map();
  const persist = () => {
    const snapshot = JSON.stringify({jobs, history, pending});
    const operation = writes.catch(() => {}).then(async () => {
      await writeFile(statePath + ".tmp", snapshot, {mode: 0o600});
      await rename(statePath + ".tmp", statePath);
    });
    writes = operation;
    return operation;
  };

  async function request(action, body, options) {
    const response = await fetch(new URL("/api/account/" + action, origin), {
      method: "POST",
      ...options,
      headers: {Authorization: "Bearer " + token, ...options.headers},
      body, redirect: "error",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(options.timeout || 45000)]),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Backup request failed.");
    return data;
  }

  const setAction = body => request("sync-backup", JSON.stringify(body), {
    headers: {"Content-Type": "application/json"},
  });

  async function checkFolder(job) {
    try {
      if (identity(await directory(job.folder)) === job.identity) return;
    } catch (error) {
      if (!["ENOENT", "ENODEV", "EIO", "ENOTDIR"].includes(error.code)) throw error;
    }
    throw Object.assign(new Error("Waiting for the original folder or external drive to reconnect."), {code: "BACKUP_DISCONNECTED"});
  }

  async function* files(job, folder = job.folder) {
    controller.signal.throwIfAborted();
    const stat = await directory(folder);
    if (String(stat.dev) !== job.identity.split(":")[0]) throw new Error("A nested drive is unavailable. Select it as a separate backup folder.");
    for (const entry of await readdir(folder, {withFileTypes: true})) {
      controller.signal.throwIfAborted();
      if (entry.isSymbolicLink() || entry.name.toLowerCase().startsWith(".zunko-")) continue;
      if (folder === path.parse(folder).root && ["system volume information", "$recycle.bin"].includes(entry.name.toLowerCase())) continue;
      const absolute = path.join(folder, entry.name);
      if (entry.isDirectory()) yield* files(job, absolute);
      else if (entry.isFile()) yield absolute;
    }
  }

  async function backupFile(job, absolute, manifest) {
    const relative = path.relative(job.folder, absolute).split(path.sep).join("/");
    const before = await lstat(absolute, {bigint: true});
    if (!before.isFile()) throw new Error("A file changed during backup.");
    if (before.size > BigInt(maxBackupBytes)) throw new Error("Backup files may be up to 20 GiB.");
    const file = await open(absolute, "r");
    try {
      const opened = await file.stat({bigint: true});
      if (!sameFile(before, opened)) throw new Error("A file changed during backup.");
      if (opened.size > BigInt(maxBackupBytes)) throw new Error("Backup files may be up to 20 GiB.");
      const verify = async () => {
        const current = await file.stat({bigint:true});
        if (current.size !== opened.size || current.mtimeNs !== opened.mtimeNs || current.ctimeNs !== opened.ctimeNs) {
          throw new Error("The file changed during backup.");
        }
      };
      const backedUp = manifest.get(relative);
      if (opened.size >= BigInt(partBytes)) {
        const hashes = await hashLargeBackup(file, Number(opened.size), controller.signal);
        await verify();
        if (backedUp?.content_sha256 === hashes.hash) return backedUp.id;
        await checkFolder(job);
        return await uploadLargeBackup({request,file,set:job.id,path:relative,base:backedUp?.id,hashes,
          signal:controller.signal,verify:async () => { await verify(); await checkFolder(job); }});
      }
      const hash = createHash("sha256");
      let size = 0;
      for await (const chunk of file.createReadStream({autoClose: false, start: 0, signal: controller.signal})) {
        hash.update(chunk);
        size += chunk.length;
      }
      const fingerprint = hash.digest("hex");
      if (BigInt(size) !== opened.size) throw new Error("A file changed during backup.");
      await verify();
      if (backedUp?.content_sha256 === fingerprint) return backedUp.id;
      await checkFolder(job);
      const query = new URLSearchParams({set: job.id, upload: randomUUID()});
      const stream = size ? file.createReadStream({autoClose: false, start: 0, end: size - 1, signal: controller.signal}) : null;
      try {
        const {file: uploaded} = await request("sync-backup-upload?" + query, stream || Buffer.alloc(0), {
          duplex: "half",
          timeout: 1800000,
          headers: {"Content-Type": "application/octet-stream", "Content-Length": String(size),
            "X-OneDock-File-Name": encodeURIComponent(path.basename(absolute)),
            "X-OneDock-Backup-Path": encodeURIComponent(relative), "X-OneDock-Backup-Hash": fingerprint},
        });
        return uploaded.id;
      } finally {
        stream?.destroy();
      }
    } catch (error) {
      throw new Error(relative + " · " + error.message);
    } finally {
      await file.close();
    }
  }

  function record(job, kind, message, at = Date.now()) {
    const alert = kind === "missed" || kind !== "success" && job.issue !== kind;
    const event = {id: randomUUID(), set: job.id, label: folderLabel(job.folder), kind,
      at: new Date(at).toISOString(), files: kind === "missed" ? 0 : progress, alert};
    history = [{...event, message}, ...history].slice(0, 100);
    pending = [...pending, event].slice(-500);
    if (kind !== "missed") job.issue = kind === "success" ? null : kind;
    if (alert) {
      try { onAlert(event); } catch { /* History remains available if the desktop alert fails. */ }
    }
  }

  function report() {
    if (sending || !pending.length || controller.signal.aborted || Date.now() < nextReport) return;
    const events = pending.slice(0, 15);
    sending = (async () => {
      await writes;
      await setAction({action: "history", events});
      const sent = new Set(events.map(event => event.id));
      pending = pending.filter(event => !sent.has(event.id));
      await persist();
    })().catch(() => { nextReport = Date.now() + 30_000; }).finally(() => { sending = null; });
  }

  async function run(job) {
    current = job.id;
    progress = 0;
    try {
      if (!job.retrying && Date.now() - job.nextRun >= missedGrace && job.missedDue !== job.nextRun) {
        job.missedDue = job.nextRun;
        record(job, "missed", "The backup did not start within 15 minutes of its scheduled time.", job.nextRun);
        await persist();
      }
      await checkFolder(job);
      const label = folderLabel(job.folder);
      const snapshot = randomUUID();
      const {files: inventory} = await setAction({action: "start", id: job.id, label, snapshot});
      const manifest = new Map(inventory.map(item => [item.relative_path, item]));
      let batch = [];
      const saveBatch = async () => {
        if (!batch.length) return;
        await setAction({action: "snapshot-files", id: job.id, snapshot, files: batch});
        batch = [];
      };
      let failed = 0;
      let firstError;
      for await (const absolute of files(job)) {
        let backedUp;
        try {
          backedUp = await backupFile(job, absolute, manifest);
        } catch (error) {
          controller.signal.throwIfAborted();
          await checkFolder(job);
          failed++;
          firstError ??= error.message;
        }
        progress++;
        if (backedUp && progress <= snapshotLimit) {
          batch.push(backedUp);
          if (batch.length === 100) await saveBatch();
        }
      }
      if (failed) throw new Error(failed + " files could not be backed up. " + firstError);
      await checkFolder(job);
      if (progress <= snapshotLimit) await saveBatch();
      const snapshotDetails = progress <= snapshotLimit ? {snapshot, count: progress} : {discardSnapshot: snapshot};
      const {lastSuccess} = await setAction({action: "complete", id: job.id, ...snapshotDetails});
      job.lastSuccess = lastSuccess;
      job.nextRun = Date.now() + intervals[job.schedule];
      errors.delete(job.id);
      job.retrying = false;
      record(job, "success", progress > snapshotLimit ? "Files were backed up. Recovery points support up to 10,000 files per set." : undefined);
    } catch (error) {
      if (controller.signal.aborted) return;
      errors.set(job.id, error.message);
      job.nextRun = Date.now() + retryDelay;
      job.retrying = true;
      record(job, error.code === "BACKUP_DISCONNECTED" ? "disconnected" : "failed", String(error.message).slice(0, 500));
    } finally {
      current = null;
    }
    await persist();
  }

  function poll() {
    report();
    if (running || controller.signal.aborted) return;
    const due = jobs.filter(job => !job.paused && job.nextRun <= Date.now()).sort((a,b) => a.nextRun - b.nextRun)[0];
    if (!due) return;
    running = run(due).catch(error => errors.set(due.id, error.message)).finally(() => { running = null; });
  }

  const timer = setInterval(poll, 5000);
  poll();

  return {
    history: () => history,
    status: () => jobs.map(job => ({
      id: job.id, folder: job.folder, schedule: job.schedule, lastSuccess: job.lastSuccess,
      paused: job.paused === true, nextRun: job.nextRun, running: current === job.id, scanned: current === job.id ? progress : 0,
      error: errors.get(job.id),
    })),
    async add(folder, schedule) {
      if (!Object.hasOwn(intervals, schedule)) throw new Error("Choose a backup schedule.");
      const resolved = path.resolve(folder);
      if (jobs.some(job => job.folder.toLowerCase() === resolved.toLowerCase())) throw new Error("This folder is already scheduled.");
      const stat = await directory(resolved);
      controller.signal.throwIfAborted();
      if (jobs.some(job => job.folder.toLowerCase() === resolved.toLowerCase())) throw new Error("This folder is already scheduled.");
      jobs.push({id: randomUUID(), folder: resolved, identity: identity(stat), schedule, nextRun: Date.now(), lastSuccess: null});
      await persist();
      poll();
    },
    async update(id, action, schedule) {
      const job = jobs.find(job => job.id === id);
      if (!job || job.id === current) throw new Error("Wait for the backup to finish.");
      if (action === "remove") {
        jobs = jobs.filter(item => item !== job);
        errors.delete(id);
      } else if (action === "pause") {
        job.paused = true;
      } else if (action === "resume") {
        job.paused = false;
        job.nextRun = Date.now();
        job.retrying = true;
      } else if (action === "run") {
        if (job.paused) throw new Error("Resume this backup folder before running it.");
        job.retrying = true;
        job.nextRun = Date.now();
      } else if (action === "schedule" && Object.hasOwn(intervals, schedule)) {
        job.schedule = schedule;
        job.retrying = false;
        job.nextRun = Date.now() + intervals[schedule];
      } else throw new Error("Choose a valid backup action.");
      await persist();
      poll();
    },
    async stop() {
      clearInterval(timer);
      controller.abort();
      await Promise.allSettled([running, sending]);
      await writes.catch(() => {});
    },
  };
}

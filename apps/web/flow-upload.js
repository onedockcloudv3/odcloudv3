const flowAudioName = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;

export function flowAudioFiles(files){
 return Array.from(files).filter(file=>file.size>0 && flowAudioName.test(file.name));
}

// Folder picks include artwork, lyrics, playlists and hidden files. Keep each one with the reason it cannot be published.
export function flowDisplayName(file){
 return file?.webkitRelativePath || file?.name || "Unnamed file";
}

export function flowSelectionIssue(file){
 const name = String(file?.name || "");
 if (!flowAudioName.test(name)) {
  const ext = /\.([^./\\]+)$/.exec(name)?.[1];
  return {category:"Unsupported file type", reason: ext ? "Unsupported file type (."+ext.toLowerCase()+")" : "Unsupported file type (no extension)"};
 }
 if (!(Number(file?.size) > 0)) return {category:"Empty file", reason:"Empty file"};
 return null;
}

export function classifyFlowSelection(files){
 const accepted = [], rejected = [];
 for (const file of Array.from(files || [])) {
  const issue = flowSelectionIssue(file);
  if (issue) rejected.push({name: flowDisplayName(file), ...issue});
  else accepted.push(file);
 }
 return {accepted, rejected};
}

function matchedName(reason){
 const match = /\((.+)\)\.?\s*$/.exec(String(reason || ""));
 return match ? match[1] : "";
}

export function flowSkipReason(result = {}){
 const raw = String(result.reason || "");
 const name = matchedName(raw);
 if (result.duplicateOf === "my_music" || /my music/i.test(raw)) {
  return {category:"Duplicate in My Music", reason:"Duplicate in My Music" + (name ? " ("+name+")" : "")};
 }
 if (result.duplicateOf === "flow" || /already in flow|already published/i.test(raw) || !result.duplicateOf) {
  return {category:"Duplicate in Flow", reason:"Duplicate in Flow" + (name ? " ("+name+")" : "")};
 }
 return {category:"Already published in Flow", reason: raw || "Already published in Flow"};
}

export function flowFailureReason(error, saved){
 const status = Number(error?.status) || 0;
 const message = String(error?.message || "Unknown error").trim() || "Unknown error";
 if (status === 429 || /too many attempts|rate limit/i.test(message)) return {category:"Rate limited", reason:"Rate limited — retry shortly"};
 if (status === 413 || /up to 1 GB|size limit|too large/i.test(message)) return {category:"File too large", reason:"File too large" + (/1 GB/i.test(message) ? " (files may be up to 1 GB)" : "")};
 if (saved) return {category:"Publish error", reason:"Publish error: " + message};
 return {category:"Upload error", reason:"Upload error: " + message};
}

export function flowNotUploadedSummary({published = 0, total = 0, items = [], phase = "done"} = {}){
 const groups = new Map();
 for (const item of items) {
  const category = item.category || "Not uploaded";
  groups.set(category, (groups.get(category) || 0) + 1);
 }
 const breakdown = [...groups.entries()].map(([category, count]) => count + " " + category).join(", ");
 if (phase === "selected") {
  const songs = published;
  let text = songs + (songs === 1 ? " song" : " songs") + " selected from " + total + (total === 1 ? " file." : " files.");
  if (items.length) text += " " + items.length + " not uploaded: " + breakdown + ".";
  return text;
 }
 let text = "Published " + published + " of " + total + (total === 1 ? " file." : " files.");
 if (items.length) text += " " + items.length + " not uploaded" + (breakdown ? ": " + breakdown : "") + ".";
 return text;
}

export async function flowRequest(body) {
  const response = await fetch("/api/account/drive/flow-uploads", body ? {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  } : {cache:"no-store"});
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error || "Flow is unavailable. Try again."),{status:response.status});
  return data;
}

// Keep the Drive version on the queue item so a publishing retry never uploads it twice.
export async function publishTrack(item, artist, album, progress) {
  if (!item.saved) {
    const {uploadBinary} = await import("./upload-transfer.js");
    item.uploadId ??= crypto.randomUUID();
    const result = await uploadBinary("/api/account/drive/upload?upload=" + item.uploadId, item.file, {
      "Content-Type":"application/octet-stream", "X-Zunko-File-Name":encodeURIComponent(item.file.name)
    }, {progress});
    if (result.skipped) {
      // Already published to Flow: do not store or publish another copy.
      if (result.duplicateOf === "flow" || !result.file?.version_id) {
        item.skipped = true;
        item.skipReason = result.reason || "Skipped: this song is already in Flow.";
        return {skipped:true, duplicateOf:result.duplicateOf || "flow", reason:item.skipReason};
      }
      // Already in this account's Drive music: publish that existing file instead of uploading a second copy.
      item.saved = result.file;
    } else item.saved = result.file;
  }
  const path = (item.file?.webkitRelativePath || "").split("/");
  const hints = {};
  if(path.length>1) {
    const disc = /^(?:cd|disc|disk)\s*(\d+)$/i.exec(path.at(-2));
    if (disc && path.length>2) {
      hints.folderDisc = disc[1];
      path.splice(-2,1);
    }
    hints.folder = path.at(-2);
    if(path.length===3 && !/^(music|downloads|albums|songs|audio)$/i.test(path[0])) hints.folderArtist = path[0];
    if(path.length===4) {
      hints.folderArtist = path[1];
      if(!/^(music|downloads|albums|songs|audio)$/i.test(path[0])) hints.folderGenre = path[0];
    }
  }
  if(item.genre) hints.genre=item.genre;
  if(item.albumArtist) hints.albumArtist=item.albumArtist;
  const published = await flowRequest({id:item.saved.id, version:item.saved.version_id, artist, album, ...hints});
  if (published?.skipped) {
    item.skipped = true;
    item.skipReason = published.reason || "Skipped: this song is already in Flow.";
    return published;
  }
  return published;
}

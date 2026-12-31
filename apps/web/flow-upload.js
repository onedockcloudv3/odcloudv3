export function flowAudioFiles(files){
 return Array.from(files).filter(file=>file.size>0 && /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i.test(file.name));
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
  const published = await flowRequest({id:item.saved.id, version:item.saved.version_id, artist:item.artist?.trim() || artist, album:item.album?.trim() || album, ...hints, ...(item.genre?.trim()?{genre:item.genre.trim()}:{}), ...(item.albumArtist?.trim()?{albumArtist:item.albumArtist.trim()}:{})});
  if (published?.skipped) {
    item.skipped = true;
    item.skipReason = published.reason || "Skipped: this song is already in Flow.";
    return published;
  }
  return published;
}

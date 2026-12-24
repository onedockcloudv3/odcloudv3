const activityEvent=(type,detail)=>{try{window.dispatchEvent(new CustomEvent("onedock:upload",{detail:{type,...detail}}));}catch{}};
function uploadErrorMessage(status){if(status===401)return "Sign in again to continue.";if(status===413)return "Upload exceeds the server size limit.";if(status===429||status>=500)return "Upload service temporarily unavailable (HTTP "+status+"). Retry to resume.";return "Unexpected upload response (HTTP "+status+"). Retry to check the transfer.";}
export function uploadBinary(url, body, headers, {progress, saving, signal, activityId} = {}) {
  const id=activityId||crypto.randomUUID(),rawName=headers["X-Zunko-File-Name"]||"Upload",name=(()=>{try{return decodeURIComponent(rawName);}catch{return rawName;}})(),total=body.size??body.byteLength??0;
  const retry=()=>uploadBinary(url,body,headers,{progress,saving,activityId:id});
  activityEvent("start",{id,name,total,retry});
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    if (signal?.aborted) {
      reject(new DOMException("Upload cancelled.", "AbortError"));
      return;
    }
    xhr.open("POST", url);
    xhr.responseType = "json";
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = event => {const loaded=event.loaded,bytes=event.lengthComputable?event.total:total;progress?.(loaded,bytes);activityEvent("progress",{id,name,loaded,total:bytes});};
    xhr.upload.onload = () => {saving?.();activityEvent("saving",{id,name,loaded:total,total});};
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
        activityEvent("success",{id,name,total,loaded:total});
        resolve(xhr.response);
        return;
      }
      const error = new Error(xhr.response?.error || uploadErrorMessage(xhr.status));
      error.status = xhr.status;
      activityEvent("failure",{id,name,error:error.message,retry});
      reject(error);
    };
    xhr.onerror = () => {const error=new Error("Network error. Try uploading this file again.");activityEvent("failure",{id,name,error:error.message,retry});reject(error);};
    xhr.onabort = () => {const error=new DOMException("Upload cancelled.", "AbortError");activityEvent("failure",{id,name,error:error.message,retry});reject(error);};
    xhr.onloadend = () => signal?.removeEventListener("abort", abort);
    signal?.addEventListener("abort", abort, {once: true});
    xhr.send(body);
  });
}

export async function uploadResumable(file, id, destination, progress, signal) {
  if (file.size > 1024 * 1024 * 1024) throw new Error("Choose a file up to 1 GB.");
  const activityId=id||crypto.randomUUID(),retry=()=>uploadResumable(file,id,destination,progress);
  activityEvent("start",{id:activityId,name:file.name,total:file.size,retry});
  const check = () => {if(signal?.aborted) throw new DOMException("Upload paused or cancelled","AbortError");};
  try {
  // Hash bounded chunks, then hash the sequence of hashes to identify the selected file.
  const hashes = [];
  for(let pos=0;pos<file.size;pos+=8*1024*1024){
    check();
    hashes.push(...new Uint8Array(await crypto.subtle.digest("SHA-256",await file.slice(pos,pos+8*1024*1024).arrayBuffer())));
  }
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(hashes))),b=>b.toString(16).padStart(2,"0")).join("");
  const send = async (action,body,headers={"Content-Type":"application/json"}) => {
    check();
    const response=await fetch("/api/account/drive/upload-"+action,{method:"POST",headers,body,signal});
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data){const error=new Error(data?.error||uploadErrorMessage(response.status));error.status=response.status;throw error;}
    return data;
  };
  const started=await send("start",JSON.stringify({id,name:file.name,size:file.size,folder:destination,fingerprint}));
  if(started.done){activityEvent("success",{id:activityId,name:file.name,total:file.size,loaded:file.size});return {...started,file:{id}};}
  let offset=started.offset;
  if(!Number.isSafeInteger(offset)||offset<0||offset>file.size)throw new Error("Server returned an invalid upload offset. Retry to resume.");
  progress(offset,file.size);activityEvent("progress",{id:activityId,name:file.name,loaded:offset,total:file.size});
  while(offset<file.size){
    const part=file.slice(offset,offset+8*1024*1024);
    const result=await send("part?"+new URLSearchParams({id,offset}),part,{"Content-Type":"application/octet-stream"});
    if(!Number.isSafeInteger(result.offset)||result.offset<=offset||result.offset>file.size)throw new Error("Server did not confirm the uploaded part. Retry to resume.");
    offset=result.offset;
    progress(offset,file.size);activityEvent("progress",{id:activityId,name:file.name,loaded:offset,total:file.size});
  }
  const result=await send("finish",JSON.stringify({id}));activityEvent("success",{id:activityId,name:file.name,total:file.size,loaded:file.size});return result;
  } catch(error) {activityEvent("failure",{id:activityId,name:file.name,error:error?.message||"Upload failed",retry});throw error;}
}

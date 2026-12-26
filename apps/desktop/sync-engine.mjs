import {readdir,lstat,mkdir,readFile,writeFile,rename,link,unlink,realpath,statfs,copyFile} from "node:fs/promises";
import {createReadStream,createWriteStream,watch,constants} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import {pipeline} from "node:stream/promises";
import {Readable,Transform} from "node:stream";
import path from "node:path";
export function syncError(error){
 const code=error.code||error.cause?.code;
 if(code==="ENOSPC"||code==="EDQUOT")return "Not enough free disk space. Free up space in your sync drive, then select Sync now.";
 if(code==="EACCES"||code==="EPERM")return "Windows denied access to a file or folder. Check folder permissions and whether another application is using the file.";
 if(error.name==="TimeoutError"||code==="ETIMEDOUT"||code==="UND_ERR_CONNECT_TIMEOUT")return "The connection timed out. Check your internet connection and select Sync now.";
 if(error.message==="fetch failed"||["ENOTFOUND","ECONNRESET","ECONNREFUSED","EAI_AGAIN"].includes(code))return "Could not connect to OneDock or its storage server. Check your internet connection and try again.";
 return error.message||"Unexpected synchronisation error.";
}
export async function fingerprint(file){
 const hash=createHash("sha256");
 for await(const chunk of createReadStream(file))hash.update(chunk);
 return hash.digest("hex");
}
export async function scan(root,directories=[]){
 const files=Object.create(null);
 async function visit(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
 if(entry.name.startsWith(".zunko-")||entry.isSymbolicLink())continue;
 const full=path.join(dir,entry.name);
 if(entry.isDirectory()){directories.push(path.relative(root,full).split(path.sep).join("/"));await visit(full);}
 else if(entry.isFile()){
 const stat=await lstat(full);
 files[path.relative(root,full).split(path.sep).join("/")]= {bytes:stat.size,mtime:stat.mtimeMs,hash:await fingerprint(full)};
 }
 }
 }
 await visit(root);return files;
}
export function safeName(name){
 if(typeof name!=="string"||!name||name==="."||name===".."||/[<>:"/\\|?*\x00-\x1f]/.test(name)||/[. ]$/.test(name)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)||name.startsWith(".zunko-"))throw new Error("Unsupported cloud filename");
 return name;
}
const missingSuffix = " (cloud file missing; local copy retained)";
const pathKey = value => value.normalize("NFC").toLowerCase();

function conflictCopyName(name, version){
 return name.slice(0,140)+".cloud-conflict-"+safeName(version);
}
export async function startSync({root,origin,token,interval=60000,uploadNew=false,selectedFolders=null,onStatus=console.log}){
 if(new URL(origin).protocol!=="https:")throw new Error("HTTPS required");
 await mkdir(root,{recursive:true});root=await realpath(root);
 const statePath=path.join(root,".zunko-state.json");
 const binding=createHash("sha256").update(origin+"\0"+token).digest("hex");
 let state={binding,files:{}};
 try{state=JSON.parse(await readFile(statePath,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
 if(state.binding!==binding)throw new Error("Folder belongs to a different device credential.");
 state.pending=Object.assign(Object.create(null),state.pending||{});
 async function checkpoint(){const temp=path.join(root,".zunko-"+randomUUID());await writeFile(temp,JSON.stringify(state),{flag:"wx",mode:0o600});await rename(temp,statePath);}
 let running=false,closed=false,paused=false,timer;
 async function retry(operation,onRetry=()=>{}){
 for(let attempt=0;;attempt++){
 try{return await operation();}catch(error){
 const code=error.code||error.cause?.code;
 const transient=error.name==="TimeoutError"||error.message==="fetch failed"||["ECONNRESET","ETIMEDOUT","EAI_AGAIN","UND_ERR_CONNECT_TIMEOUT","UND_ERR_SOCKET"].includes(code)||[408,429,500,502,503,504].includes(error.httpStatus);
 if(!transient||attempt>=3||paused||closed)throw error;
 const delay=1000*2**attempt;onRetry(attempt+1,delay);
 await new Promise(resolve=>setTimeout(resolve,delay));
 if(paused||closed)throw new Error("Retry interrupted by pause or shutdown.");
 }
 }
 }
 async function api(action,body){
 const response=await fetch(new URL("/api/account/"+action,origin),{method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Object.assign(new Error(response.status===401||response.status===403?"Device access was denied. Check your connected devices in OneDock account settings.":response.status===429?"Too many requests. Wait a few minutes and retry.":response.status>=500?"OneDock is temporarily unavailable. Try again shortly.":"Sync request failed (HTTP "+response.status+")."),{httpStatus:response.status});
 return response.json();
 }
 let knownConflicts=Array.isArray(state.conflicts)?state.conflicts.filter(value=>typeof value==="string").slice(0,10000):[];
 let knownMissing=Array.isArray(state.missingCloudFiles) ? state.missingCloudFiles :
  knownConflicts.filter(entry=>entry.endsWith(missingSuffix)).map(entry=>entry.slice(0,-missingSuffix.length));
 knownConflicts=knownConflicts.filter(entry=>!entry.endsWith(missingSuffix));
 let keptMissing=Array.isArray(state.keptMissingCloudFiles) ? state.keptMissingCloudFiles : [];
 let knownPending=Array.isArray(state.pendingUploads)?state.pendingUploads.filter(value=>typeof value==="string").slice(0,10000):[];
 let failedFiles=Array.isArray(state.failures)?state.failures.filter(f=>typeof f?.file==="string"&&typeof f?.message==="string").slice(0,10000):[];
 function resolvable(){
  const known=new Set(knownConflicts);
  return [...new Set(Object.values(state.files)
   .filter(file=>file.conflictVersion&&file.conflictHash&&file.localConflictHash&&known.has(file.path))
   .map(file=>file.path))];
 }
 let actionable=resolvable();
 function resolutionStatus(){
  return {failures:failedFiles,pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing};
 }
 async function checkedFile(filename, hash){
  const info=await lstat(filename);
  if(!info.isFile()||info.isSymbolicLink()||await realpath(filename)!==filename||await fingerprint(filename)!==hash){
   throw new Error("A conflict copy changed. Sync again to review both versions.");
  }
  return info;
 }
 function resolutionRequestId(value){
  const hex=createHash("sha256").update(binding+"\0"+value).digest("hex").slice(0,32);
  return [hex.slice(0,8),hex.slice(8,12),"4"+hex.slice(13,16),"8"+hex.slice(17,20),hex.slice(20)].join("-");
 }
 async function conflictManifest(id, relative, version){
  const manifest=await retry(()=>api("sync-manifest"));
  const folders=new Map(manifest.folders.map(folder=>[folder.id,folder]));
  function filePath(file){
   const parts=[safeName(file.name)];
   const seen=new Set();
   let folderId=file.folder_id;
   while(folderId){
    const folder=folders.get(folderId);
    if(!folder||seen.has(folderId)||seen.size>=100)throw new Error("Invalid folder hierarchy.");
    seen.add(folderId);
    parts.unshift(safeName(folder.name));
    folderId=folder.parent_id;
   }
   return parts.join("/");
  }
  const file=manifest.files.find(item=>item.id===id);
  if(!file||file.version_id!==version||filePath(file)!==relative){
   throw new Error("The online file changed. Sync again before resolving this conflict.");
  }
  const normalized=relative.normalize("NFC").toLowerCase();
  const duplicate=manifest.files.some(item=>{
   if(item.id===id)return false;
   try{return filePath(item).normalize("NFC").toLowerCase()===normalized;}catch{return false;}
  });
  if(duplicate)throw new Error("More than one online file uses this path. Rename the files in Drive first.");
  return file;
 }
 async function resolveConflict(relative, choice){
  if(running||paused||closed)throw new Error("Wait for the scan to finish or resume sync first.");
  if(!["local","online","both"].includes(choice)||!resolvable().includes(relative)){
   throw new Error("This conflict does not have two verified versions. Sync again or review it in Explorer.");
  }
  const matches=Object.entries(state.files).filter(([,entry])=>entry.path===relative&&entry.conflictVersion&&entry.conflictHash&&entry.localConflictHash);
  if(matches.length!==1)throw new Error("This conflict is ambiguous. Review the files in Explorer.");
  const [[id, conflict]]=matches;
  const parts=relative.split("/").map(safeName);
  const name=parts.at(-1);
  const target=path.join(root,...parts);
  const dir=path.dirname(target);
  const online=path.join(dir,conflictCopyName(name,conflict.conflictVersion));
  const temporary=[];
  running=true;
  onStatus({status:"syncing",phase:"Resolving conflict",filename:relative,...resolutionStatus()});
  try{
   if(await realpath(dir)!==dir)throw new Error("Unsafe local directory.");
   const cloud=await conflictManifest(id,relative,conflict.conflictVersion);
   await checkedFile(online,conflict.conflictHash);
   const localInfo=await checkedFile(target,conflict.localConflictHash);
   const requestId=resolutionRequestId([choice,id,conflict.conflictVersion,conflict.localConflictHash].join(":"));
   const extension=path.extname(name).slice(0,32);
   const copyName=safeName(path.basename(name,path.extname(name)).slice(0,120)+" (local copy "+requestId.slice(0,8)+")"+extension);
   const copyPath=path.join(dir,copyName);
   const copyRelative=[...parts.slice(0,-1),copyName].join("/");
   let uploaded;
   if(choice!=="online"){
    const localStage=path.join(dir,".zunko-"+randomUUID());
    temporary.push(localStage);
    await copyFile(target,localStage,constants.COPYFILE_EXCL);
    await checkedFile(localStage,conflict.localConflictHash);
    await checkedFile(target,conflict.localConflictHash);
    if(choice==="both"){
     const existing=await lstat(copyPath).catch(error=>{if(error.code!=="ENOENT")throw error;return null;});
     if(existing)await checkedFile(copyPath,conflict.localConflictHash);
    }
    const query=new URLSearchParams({upload:requestId});
    if(cloud.folder_id)query.set("folder",cloud.folder_id);
    if(choice==="local"){query.set("replace",id);query.set("baseVersion",conflict.conflictVersion);}
    uploaded=await retry(async()=>{
     if(paused||closed)throw new Error("Conflict resolution was interrupted.");
     const response=await fetch(new URL("/api/account/sync-upload?"+query,origin),{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/octet-stream",
       "Content-Length":String(localInfo.size),"x-zunko-file-name":encodeURIComponent(choice==="both"?copyName:name)},
      body:createReadStream(localStage),duplex:"half",redirect:"error",signal:AbortSignal.timeout(300000),
     });
     if(!response.ok){
      await response.body?.cancel();
      throw Object.assign(new Error(response.status===409?"An online file changed. Sync again before resolving this conflict.":"Could not save the local copy to Drive (HTTP "+response.status+")."),{httpStatus:response.status});
     }
     const {file}=await response.json();
     if(file?.id!==(choice==="local"?id:requestId))throw new Error("Drive could not confirm the saved copy.");
     return file;
    });
    if(choice==="both"){
     try{await link(localStage,copyPath);}
     catch(error){if(error.code!=="EEXIST")throw error;await checkedFile(copyPath,conflict.localConflictHash);}
     state.files[uploaded.id]={path:copyRelative,version:uploaded.version_id??null,hash:conflict.localConflictHash};
     await checkpoint();
    }
   }
   if(choice==="local"){
    state.files[id]={path:relative,version:uploaded.version_id??null,hash:conflict.localConflictHash};
   }else{
    const recovery=path.join(root,".zunko-recovery");
    await mkdir(recovery,{recursive:true});
    if(await realpath(recovery)!==recovery)throw new Error("Unsafe recovery directory.");
    const onlineStage=path.join(dir,".zunko-"+randomUUID());
    temporary.push(onlineStage);
    await copyFile(online,onlineStage,constants.COPYFILE_EXCL);
    await checkedFile(onlineStage,conflict.conflictHash);
    await conflictManifest(id,relative,conflict.conflictVersion);
    if(paused||closed)throw new Error("Conflict resolution was interrupted.");
    await checkedFile(target,conflict.localConflictHash);
    // Keep the local bytes recoverable before replacing the active file.
    const saved=path.join(recovery,randomUUID()+"-"+name.slice(0,100));
    await link(target,saved);
    await checkedFile(target,conflict.localConflictHash);
    await rename(onlineStage,target);
    state.files[id]={path:relative,version:conflict.conflictVersion,hash:conflict.conflictHash};
   }
   delete state.pending[relative];
   knownConflicts=knownConflicts.filter(entry=>entry!==relative);
   state.conflicts=knownConflicts;
   actionable=resolvable();
   await checkpoint();
   // Remove the conflict suffix from the active folder while keeping the saved copy recoverable.
   try{
    await checkedFile(online,conflict.conflictHash);
    const recovery=path.join(root,".zunko-recovery");
    await mkdir(recovery,{recursive:true});
    if(await realpath(recovery)===recovery)await rename(online,path.join(recovery,randomUUID()+"-online-"+name.slice(0,100)));
   }catch{ /* An edited or moved conflict copy stays where the user left it. */ }
   return {choice};
  }finally{
   await Promise.all(temporary.map(file=>unlink(file).catch(()=>{})));
   running=false;
   if(!closed&&!paused)void tick();
   else onStatus({status:"paused",...resolutionStatus()});
  }
 }
 async function resolveMissing(choice, relative=null){
  if(running||paused||closed)throw new Error("Wait for the scan to finish or resume sync first.");
  if(!["keep","upload"].includes(choice))throw new Error("Choose how to handle the local copies.");
  const missing=choice==="upload" ? [...knownMissing,...keptMissing] : knownMissing;
  const selected=relative===null ? missing : missing.filter(item=>item===relative);
  if(!selected.length)throw new Error("No matching local copies. Run Sync now to refresh the list.");
  const paths=new Set(selected);
  if(choice==="upload")return tick(null,paths);
  running=true;
  const previousFailures=failedFiles;
  const changed=Object.values(state.files).filter(entry=>paths.has(entry.path)&&!entry.localOnly);
  try{
   for(const entry of changed)entry.localOnly=true;
   failedFiles=failedFiles.filter(file=>!paths.has(file.file));
   state.failures=failedFiles;
   state.missingCloudFiles=knownMissing.filter(name=>!paths.has(name));
   state.keptMissingCloudFiles=[...new Set([...keptMissing,...selected])];
   await checkpoint();
   knownMissing=state.missingCloudFiles;
   keptMissing=state.keptMissingCloudFiles;
   onStatus({status:"scanned",phase:"Local copies kept",...resolutionStatus()});
   return {kept:selected.length};
  }catch(error){
   for(const entry of changed)delete entry.localOnly;
   failedFiles=state.failures=previousFailures;
   state.missingCloudFiles=knownMissing;
   state.keptMissingCloudFiles=keptMissing;
   throw error;
  }finally{running=false;}
 }
 async function tick(only=null,uploadMissing=null){
 if(running||closed||paused)return;running=true;const progress={checked:0,total:0,downloaded:0,uploaded:0,filename:"",bytes:0,fileBytes:0,phase:"Scanning local files",failures:[],speed:0,eta:null,localFree:null};const startedScan=Date.now();const report=()=>{const elapsed=(Date.now()-startedScan)/1000;progress.overallEta=progress.checked>=3&&progress.total>progress.checked&&elapsed>=3?Math.ceil(elapsed/progress.checked*(progress.total-progress.checked)+(progress.eta||0)):null;onStatus({status:paused?"paused":"syncing",...progress,failures:progress.failures.length?[...new Map([...failedFiles,...progress.failures].map(f=>[f.file,f])).values()]:failedFiles,pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing});};report();
 function meter(){let last=0;const started=Date.now();return new Transform({transform(chunk,encoding,callback){progress.bytes+=chunk.length;const now=Date.now();progress.speed=progress.bytes/Math.max(0.1,(now-started)/1000);progress.eta=Math.max(0,progress.fileBytes-progress.bytes)/progress.speed;if(now-last>250){last=now;report();}callback(null,chunk);}});}
 try{
 const diskInfo=await statfs(root,{bigint:true});progress.localFree=Number(diskInfo.bavail*diskInfo.bsize);report();
 const directories=[];
 const local=await scan(root,directories);
 const manifest=await retry(()=>api("sync-manifest"));progress.cloudStorage=manifest.storage??null;
 progress.total=manifest.files.length+Object.keys(local).length;progress.phase="Checking folders";report();
 const folders=new Map(manifest.folders.map(f=>[f.id,f]));
 function folderParts(id,seen=new Set()){
 if(!id)return [];
 if(seen.has(id)||!folders.has(id)||seen.size>100)throw new Error("Invalid folder hierarchy");
 seen.add(id);const f=folders.get(id);return [...folderParts(f.parent_id,seen),safeName(f.name)];
 }
 const pending=new Set(),conflicts=[];
 progress.folderChoices=manifest.folders.filter(f=>!f.parent_id).map(f=>safeName(f.name));progress.selectedFolders=selectedFolders;report();
 const selected=relative=>(!selectedFolders||selectedFolders.some(folder=>relative===folder||relative.startsWith(folder+"/")))&&(!only||relative===only||only.startsWith(relative+"/"));
 async function ensureLocalRecovery(dir){await mkdir(dir,{recursive:true});const stat=await lstat(dir);if(!stat.isDirectory()||stat.isSymbolicLink()||await realpath(dir)!==dir)throw new Error("Unsafe recovery directory");}
 async function ensureLocal(parts){
 let dir=root;
 for(const part of parts){dir=path.join(dir,safeName(part));await mkdir(dir,{recursive:true});const stat=await lstat(dir);if(!stat.isDirectory()||stat.isSymbolicLink()||await realpath(dir)!==dir)throw new Error("Unsafe local directory");}
 return dir;
 }
 for(const folder of manifest.folders){if(paused||closed)break;const parts=folderParts(folder.id);if(selected(parts.join("/")))await ensureLocal(parts);}
 if(uploadNew&&!uploadMissing)for(const relative of directories){
 if(paused||closed)break;
 if(!selected(relative))continue;
 let parent=null;
 for(const name of relative.split("/")){safeName(name);let matches=manifest.folders.filter(f=>f.parent_id===parent&&f.name.toLowerCase()===name.toLowerCase());if(matches.length>1)throw new Error("Ambiguous folder");if(!matches.length){const created=await api("sync-folder",{name,parentId:parent});manifest.folders.push(created);folders.set(created.id,created);matches=[created];}parent=matches[0].id;}
 }
 const cloudPaths=new Set();
 const replacements=new Map();
 const seenPaths=new Set();
 for(const file of manifest.files){
 if(paused||closed)break;
 progress.checked++;progress.phase="Checking cloud files";progress.filename=file.name;progress.bytes=0;progress.fileBytes=0;progress.eta=null;progress.speed=0;report();
 const parts=[...folderParts(file.folder_id),safeName(file.name)];
 const relative=parts.join("/");
 cloudPaths.add(relative.normalize("NFC").toLowerCase());
 if(!selected(relative)||(only&&relative!==only))continue;
 const normalized=relative.normalize("NFC").toLowerCase();
 if(seenPaths.has(normalized)){conflicts.push(relative);continue;}seenPaths.add(normalized);
 const old=state.files[file.id];
 if(old?.localOnly)delete old.localOnly;
 let existing=local[relative];
 if(old&&old.path!==relative){
 if(!existing&&local[old.path]?.hash===old.hash&&old.version===file.version_id&&!old.conflictVersion){
 const source=path.join(root,...old.path.split("/").map(safeName));
 const dir=await ensureLocal(parts.slice(0,-1));
 const target=path.join(dir,parts.at(-1));
 const stat=await lstat(source);
 if(!stat.isFile()||stat.isSymbolicLink()||await realpath(source)!==source||await fingerprint(source)!==old.hash){conflicts.push(relative);continue;}
 await link(source,target);
 const recovery=path.join(root,".zunko-recovery");await ensureLocalRecovery(recovery);
 await rename(source,path.join(recovery,randomUUID()+"-"+parts.at(-1).slice(0,100)));
 // Keep original in recovery until state is durable; never overwrite a destination.
 state.files[file.id]={...old,path:relative};await checkpoint();
 // Retain original as a recoverable copy rather than risk deleting a concurrent edit.
 delete local[old.path];local[relative]=existing={hash:old.hash};
 continue;
 }
 conflicts.push(relative);continue;
 }
 if(existing && old?.version===null && old.hash===existing.hash){old.version=file.version_id;continue;}
 if(existing && old?.version===file.version_id && old.hash===existing.hash)continue;
 if(existing && old?.version===file.version_id){if(uploadNew && old.path===relative && !old.conflictVersion)replacements.set(relative,file);else conflicts.push(relative);continue;}
 if(!existing && old){conflicts.push(relative);continue;}
 const cleanUpdate=Boolean(existing&&old&&old.path===relative&&old.hash===existing.hash&&!old.conflictVersion);
 const conflict=Boolean(existing&&!cleanUpdate);
 const sidecarName=conflict?conflictCopyName(parts.at(-1),file.version_id):null;
 const sidecar=sidecarName?local[[...parts.slice(0,-1),sidecarName].join("/")]:null;
 if(conflict&&old?.conflictVersion===file.version_id&&old.conflictHash&&sidecar){
 if(old.conflictHash===existing.hash){
  state.files[file.id]={path:relative,version:file.version_id,hash:existing.hash};
 }else{
  old.localConflictHash=sidecar.hash===old.conflictHash?existing.hash:undefined;
  conflicts.push(relative);
 }
 continue;
 }
 let dir=root;
 for(const part of parts.slice(0,-1)){
 dir=path.join(dir,part);await mkdir(dir,{recursive:true});
 const stat=await lstat(dir);if(!stat.isDirectory()||stat.isSymbolicLink()||await realpath(dir)!==dir)throw new Error("Unsafe local directory");
 }
 const target=path.join(dir,sidecarName??parts.at(-1));
 const temp=path.join(dir,".zunko-"+randomUUID());
 try{
 progress.phase="Downloading";progress.fileBytes=Number(file.bytes);report();
 const disk=await statfs(dir,{bigint:true});
 if(disk.bavail*disk.bsize<BigInt(file.bytes))throw Object.assign(new Error("Not enough free disk space"),{code:"ENOSPC"});
 await retry(async()=>{
 progress.phase="Downloading";progress.bytes=0;await unlink(temp).catch(e=>{if(e.code!=="ENOENT")throw e;});
 const {url}=await api("sync-download?"+new URLSearchParams({id:file.id,version:file.version_id}));
 if(new URL(url).protocol!=="https:")throw new Error("Unsafe download URL");
 const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(300000)});
 if(!response.ok||!response.body)throw Object.assign(new Error(response.status===403?"Download access expired or was denied. Select Sync now to request a fresh link.":response.status>=500?"Cloud storage is temporarily unavailable. Try again shortly.":"Download failed (HTTP "+response.status+")."),{httpStatus:response.status});
 await pipeline(Readable.fromWeb(response.body),meter(),createWriteStream(temp,{flags:"wx",mode:0o600}));
 if((await lstat(temp)).size!==Number(file.bytes))throw new Error("Download size mismatch");
 },(attempt,delay)=>{progress.phase="Retrying download";progress.retryAttempt=attempt;report();});progress.phase="Downloading";
 const hash=await fingerprint(temp);
 if(conflict&&existing.hash===hash){
  state.files[file.id]={path:relative,version:file.version_id,hash};
  await checkpoint();
  continue;
 }
 if(cleanUpdate){
 const current=await lstat(target);
 if(!current.isFile()||current.isSymbolicLink()||await fingerprint(target)!==old.hash)throw new Error("Local file changed during download");
 // Preserve the previous local bytes before publishing a new cloud revision.
 const backup=path.join(dir,".zunko-backup-"+randomUUID());
 await link(target,backup);
 try{await rename(temp,target);}catch(error){throw error;}
 await unlink(backup).catch(()=>{});
 }else try{await link(temp,target);}catch(error){if(error.code!=="EEXIST"||!conflict)throw error;const stat=await lstat(target);if(!stat.isFile()||stat.isSymbolicLink()||await fingerprint(target)!==hash)throw error;} // Recover a previously published conflict copy.
 if(conflict){conflicts.push(relative);state.files[file.id]={...old,path:relative,conflictVersion:file.version_id,conflictHash:hash,localConflictHash:existing.hash};}
 else state.files[file.id]={path:relative,version:file.version_id,hash};
 await checkpoint();progress.downloaded++;report();
 }catch(error){progress.failures.push({file:relative,message:syncError(error)});report();}finally{await unlink(temp).catch(()=>{});}
 }
 const liveIds=new Set(manifest.files.map(file=>file.id));
 const missing=new Map();
 for(const [id,old] of Object.entries(state.files)){
  if(liveIds.has(id)||!selected(old.path)||!local[old.path]||cloudPaths.has(pathKey(old.path)))continue;
  const entries=missing.get(old.path)??[];
  entries.push([id,old]);
  missing.set(old.path,entries);
 }
 let recovered=0,limited=false,quotaFull=false;
 const tracked=new Set(Object.values(state.files).map(f=>f.path));
 for(const name of Object.keys(local)){
 if(paused||closed)break;
 progress.checked++;progress.phase="Checking local files";progress.filename=name;progress.bytes=0;progress.fileBytes=0;progress.eta=null;progress.speed=0;report();
 if(name.includes(".cloud-conflict-"))continue;
 const replacement=replacements.get(name);
 const restoreMissing=uploadMissing?.has(name)&&missing.has(name);
 if((uploadMissing&&!restoreMissing)||(tracked.has(name)&&!replacement&&!restoreMissing)||!selected(name)||(only&&name!==only))continue;
 if(!restoreMissing)pending.add(name);
 if(!restoreMissing&&(!uploadNew||(!replacement&&cloudPaths.has(pathKey(name)))))continue;
 try{
 const parts=name.split("/");parts.forEach(safeName);
 let parent=null,valid=true;
 for(const part of parts.slice(0,-1)){
 const matches=manifest.folders.filter(f=>f.parent_id===parent&&(restoreMissing ? pathKey(f.name)===pathKey(part) : f.name===part));
 if(matches.length>1){valid=false;break;}
 if(!matches.length){const folder=await api("sync-folder",{name:part,parentId:parent});manifest.folders.push(folder);parent=folder.id;}else parent=matches[0].id;
 }
 if(!valid){if(restoreMissing)throw new Error("More than one cloud folder matches this path. Resolve the folder names in Drive.");continue;}
 const full=path.join(root,...parts);
 const stat=await lstat(full);
 if(!stat.isFile()||stat.isSymbolicLink()||await realpath(full)!==full||stat.size!==local[name].bytes||stat.mtimeMs!==local[name].mtime)continue;
 state.pending??={};
 const previous=state.pending[name];
 const base=replacement?.version_id??null;
 const mode=restoreMissing?"restore-missing":undefined;
 const id=previous?.hash===local[name].hash&&previous.base===base&&previous.mode===mode?previous.id:randomUUID();
 state.pending[name]={id,hash:local[name].hash,base,mode};
 await checkpoint();
 const query=new URLSearchParams({upload:id});if(parent)query.set("folder",parent);
 if(replacement){query.set("replace",replacement.id);query.set("baseVersion",base);}
 if(restoreMissing)query.set("ifAbsent","1");
 progress.phase="Uploading";progress.fileBytes=stat.size;report();
 const response=await retry(async()=>{
 const current=await lstat(full);if(current.size!==stat.size||current.mtimeMs!==stat.mtimeMs||await fingerprint(full)!==local[name].hash)throw new Error("Local file changed before upload retry.");progress.bytes=0;progress.phase="Uploading";
 const result=await fetch(new URL("/api/account/sync-upload?"+query,origin),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/octet-stream","Content-Length":String(stat.size),"x-zunko-file-name":encodeURIComponent(parts.at(-1))},body:createReadStream(full).pipe(meter()),duplex:"half",redirect:"error",signal:AbortSignal.timeout(300000)});
 if(restoreMissing&&result.status===429)return result;
 if([408,429,500,502,503,504].includes(result.status)){await result.body?.cancel();throw Object.assign(new Error("Temporary upload failure"),{httpStatus:result.status});}return result;
 },(attempt)=>{progress.phase="Retrying upload";progress.retryAttempt=attempt;report();});
 if(restoreMissing&&response.status===429){
  await response.body?.cancel();limited=true;break;
 }
 if(restoreMissing&&!response.ok){
  const result=await response.json().catch(()=>({}));
  if(response.status===409&&result.error==="This upload would exceed your storage limit."){
   quotaFull=true;
   break;
  }
  throw new Error(result.error||"Restore upload failed (HTTP "+response.status+").");
 }
 if(response.status===409){conflicts.push(name);continue;}
 if(!response.ok)throw new Error(response.status===413?"This file exceeds the upload size limit.":response.status===507?"Your OneDock cloud storage may be full. Check your storage allowance.":response.status>=500?"OneDock could not complete the upload. Try again shortly.":"Upload failed (HTTP "+response.status+"). Check your cloud storage and connection.");
 const result=await response.json();
 // Reconcile the actual version on the next manifest, rather than guessing it.
 if(restoreMissing){
  if(result.file?.id!==id)throw new Error("Drive could not confirm the uploaded copy.");
  for(const [oldId] of missing.get(name))delete state.files[oldId];
  missing.delete(name);recovered++;
 }
 state.files[result.file.id]={path:name,version:result.file.version_id??null,hash:local[name].hash};
 delete state.pending[name];
 pending.delete(name);
 await checkpoint();progress.uploaded++;report();
 }catch(error){progress.failures.push({file:name,message:syncError(error)});report();}
 }

 const currentMissing=[...missing].filter(([,entries])=>entries.some(([,entry])=>!entry.localOnly)).map(([name])=>name);
 const currentKept=[...missing].filter(([,entries])=>entries.every(([,entry])=>entry.localOnly)).map(([name])=>name);
 const mergeMissing=(previous,current)=>{
  if(paused||closed)return [...new Set([...previous,...current])];
  return only?[...new Set([...previous.filter(value=>value!==only),...current])]:current;
 };
 knownMissing=mergeMissing(knownMissing,currentMissing);
 keptMissing=mergeMissing(keptMissing,currentKept);
 state.missingCloudFiles=knownMissing;
 state.keptMissingCloudFiles=keptMissing;
 failedFiles=paused||closed?[...new Map([...failedFiles,...progress.failures].map(f=>[f.file,f])).values()]:uploadMissing?[...failedFiles.filter(f=>!uploadMissing.has(f.file)),...progress.failures]:only?[...failedFiles.filter(f=>f.file!==only),...progress.failures]:progress.failures;
 const mergePaths=(previous,current)=>{
 if(paused||closed)return [...new Set([...previous,...current])];
 if(!only)return [...new Set(current)];
 return [...new Set([...previous.filter(value=>value!==only&&value!==only+" (cloud file missing; local copy retained)"),...current])];
 };
 knownConflicts=mergePaths(knownConflicts,conflicts).slice(0,10000);
 if(!uploadMissing)knownPending=mergePaths(knownPending,pending).slice(0,10000);
 state.failures=failedFiles.slice(0,10000);
 state.conflicts=knownConflicts;
 state.pendingUploads=knownPending;
 actionable=resolvable();
 await checkpoint();
 progress.failures=failedFiles;progress.overallEta=null;
 onStatus({status:paused?"paused":progress.failures.length?"error":"scanned",...progress,phase:paused?"Paused":"Scan complete",filename:"",pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing});
 return {uploaded:recovered,limited,...(quotaFull?{quotaFull:true}:{}),remaining:uploadMissing ? [...missing.keys()].filter(name=>uploadMissing.has(name)).length : 0};
 }catch(error){onStatus({status:"error",...progress,failures:progress.failures.length?[...new Map([...failedFiles,...progress.failures].map(f=>[f.file,f])).values()]:failedFiles,pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing,message:syncError(error)});if(uploadMissing)throw error;}finally{running=false;}
 }
 let watcher;
 try{watcher=watch(root,{recursive:true},(_event,name)=>{if(name&&String(name).split(/[\\/]/).some(part=>part.startsWith(".zunko-")))return;clearTimeout(timer);timer=setTimeout(tick,1000);});watcher.on("error",()=>watcher.close());}catch{}
 const poll=setInterval(tick,Math.max(15000,interval));
 onStatus({status:"scanned",failures:failedFiles,pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing});void tick();
 return {resolveConflict,resolveMissing,pause(){paused=true;onStatus({status:"paused",failures:failedFiles,pendingUploads:knownPending,conflicts:knownConflicts,resolvableConflicts:actionable,missingCloudFiles:knownMissing,keptMissingCloudFiles:keptMissing});},resume(){paused=false;void tick();},close(){closed=true;clearInterval(poll);clearTimeout(timer);watcher?.close();},scan:()=>tick(),setFolders:async folders=>{if(running)throw new Error("Wait for the current scan to finish.");selectedFolders=folders;},stop:async()=>{closed=true;clearInterval(poll);clearTimeout(timer);watcher?.close();while(running)await new Promise(resolve=>setTimeout(resolve,100));},retryFile:async name=>{if(running||paused||closed)throw new Error("Wait for the current scan to finish or resume sync first.");if(!failedFiles.some(f=>f.file===name))throw new Error("File is not in the failed transfer list.");await tick(name);}};
}

import {app,BrowserWindow,Tray,Menu,nativeImage,Notification,ipcMain,dialog,safeStorage,shell} from "electron";
import {readFile,writeFile,rename,unlink,realpath,lstat} from "node:fs/promises";
import {createWriteStream} from "node:fs";
import {execFile,spawn} from "node:child_process";
import {promisify} from "node:util";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {hostname} from "node:os";
import {startFolderBackup} from "./folder-backup.mjs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {safeName,startSync} from "./sync-engine.mjs";
const here=path.dirname(fileURLToPath(import.meta.url));
const execFileAsync=promisify(execFile);
const origin="https://onedock.cloud";
let backup, backupError;
let preferences={theme:"system",sync:true,backup:true,quota:true},prefsPath,prefsWrites=Promise.resolve(),quotaNotice="",conflictNotice="";
function desktopNotice(title,body,panel){if(!Notification.isSupported())return false;const notice=new Notification({title,body});notice.on("click",()=>openPanel(panel));notice.show();return true;}
let activeConfig,activeToken,busy=false;let window,tray,engine,root,quitting=false,status={status:"Not configured"};let components={sync:true,backup:true,drive:true};
let activity=[],activityPath,activityWrites=Promise.resolve();
 let lastNotice="";function publish(value){if(value.phase==="Scan complete"||value.status==="error"&&value.message){const entry={at:new Date().toISOString(),downloaded:value.downloaded||0,uploaded:value.uploaded||0,failed:value.failures?.length||0,message:value.message||"",failures:(value.failures||[]).slice(0,100).map(f=>({file:f.file,message:f.message}))};activity=[entry,...activity].slice(0,100);if(activityPath){const snapshot=JSON.stringify(activity);activityWrites=activityWrites.then(async()=>{await writeFile(activityPath+".tmp",snapshot,{mode:0o600});await rename(activityPath+".tmp",activityPath);}).catch(()=>{console.warn("Could not save sync activity history");});}}if(value.phase==="Scan complete"&&value.failures?.length&&Notification.isSupported()){const message=value.failures.length+" files could not sync. Open OneDock for details.";if(message!==lastNotice){lastNotice=message;if(preferences.sync)desktopNotice("OneDock sync needs attention",message,"issues");}}else if(value.status==="scanned")lastNotice="";if(value.phase==="Scan complete"){const count=value.conflicts?.length||0;const key=count?String(count):"";if(key&&key!==conflictNotice&&preferences.sync)desktopNotice("OneDock sync conflicts",count+" files need review.","issues");conflictNotice=key;}if(value.cloudStorage?.limitBytes>0){const ratio=value.cloudStorage.usedBytes/value.cloudStorage.limitBytes;const level=ratio>=1?"full":ratio>=.9?"nearly full":"";if(level&&level!==quotaNotice&&preferences.quota)desktopNotice("OneDock storage "+level,"Review your cloud storage allowance.","storage");quotaNotice=level;}status={...value,folderChoices:value.folderChoices??status.folderChoices,selectedFolders:activeConfig?.selectedFolders??null,activity,connected:Boolean(activeToken),root,components};tray?.setToolTip("OneDock — "+value.status);refreshTray();if(window&&!window.isDestroyed())window.webContents.send("sync:status",status);}
function notifyBackup(event) {
 const titles = {failed: "Backup failed", missed: "Backup schedule missed", disconnected: "Backup drive disconnected"};
 if (!preferences.backup || !Notification.isSupported() || !titles[event.kind]) return;
 const notice = new Notification({title: titles[event.kind], body: event.label + " · Open OneDock to see the backup history."});
 notice.on("click", () => {
   show();
   if (window && !window.isDestroyed()) window.webContents.send("backup:open");
 });
 notice.show();
}
function show(){window?.show();window?.focus();}
function openPanel(panel){show();if(window&&!window.isDestroyed())window.webContents.send("desktop:panel",panel);}
function refreshTray(){if(!tray)return;const connected=Boolean(activeToken),paused=status.status==="paused",jobs=backup?.status()||[];const items=[{label:"OneDock",enabled:false},{label:connected?"Account connected":"Not connected",enabled:false},{type:"separator"},{label:"Open dashboard",click:()=>openPanel("overview")}];if(components.sync)items.push({label:"Sync: "+status.status,enabled:false},{label:"Transfers",enabled:connected,click:()=>openPanel("transfers")},{label:"Sync now",enabled:connected&&!paused&&status.status!=="syncing",click:()=>{Promise.resolve(engine?.scan()).catch(console.warn);}},{label:"Pause sync",enabled:connected&&!paused,click:()=>engine?.pause()},{label:"Resume sync",enabled:connected&&paused,click:()=>engine?.resume()},{label:"Open sync folder",enabled:connected&&!!root,click:()=>{if(root)void shell.openPath(root);}});if(components.drive)items.push({label:"Cloud storage",enabled:connected,click:()=>openPanel("storage")});if(components.backup)items.push({label:"Backup: "+jobs.filter(j=>j.running).length+" active / "+jobs.length+" scheduled",enabled:false},{label:"Manage backups",enabled:connected,click:()=>openPanel("backup")});items.push({type:"separator"},{label:"Quit OneDock",click:()=>{quitting=true;app.quit();}});tray.setContextMenu(Menu.buildFromTemplate(items));}
async function launch(config){
 if(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==="basic_text")throw new Error("Secure credential storage unavailable.");
 const token=safeStorage.decryptString(Buffer.from(config.secret,"base64"));
 root=config.root||"";activeConfig=config;activeToken=token;
 activityPath=path.join(app.getPath("userData"),"activity-"+(await import("node:crypto")).createHash("sha256").update(token).digest("hex")+".json");
 try{const saved=JSON.parse(await readFile(activityPath,"utf8"));activity=Array.isArray(saved)?saved.slice(0,100):[];}catch{activity=[];}
 status={status:"Starting…"};
 if(components.sync){engine=await startSync({root,origin,token,uploadNew:config.uploadNew===true,selectedFolders:config.selectedFolders??null,onStatus:publish});}else{engine=null;status={status:"Account connected",connected:true,components};}publish(status);
 if (components.backup&&!backup) {
   try {
     backup = await startFolderBackup({origin, token, statePath: activityPath + ".backup", onAlert: notifyBackup});
     backupError = null;
   } catch (error) {
     backupError = error.message;
   }
 }
}
if(!app.requestSingleInstanceLock())app.quit();
else {
app.on("second-instance",show);
app.whenReady().then(async()=>{
 if (process.platform === "win32") app.setAppUserModelId("com.digitaloriginstudios.onedock");
 try{const appData=app.getPath("appData");let selected;try{selected=await readFile(path.join(appData,"OneDock","components.ini"),"utf8");}catch{selected=await readFile(path.join(appData,"OneDock Sync","components.ini"),"utf8");}const enabled=name=>new RegExp("^"+name+"=1$","m").test(selected);components={sync:enabled("Sync"),backup:enabled("Backup"),drive:enabled("Drive")};}catch{}
 prefsPath=path.join(app.getPath("userData"),"desktop-preferences.json");try{const saved=JSON.parse(await readFile(prefsPath,"utf8"));for(const k of ["sync","backup","quota"])if(typeof saved[k]==="boolean")preferences[k]=saved[k];if(["system","light","dark"].includes(saved.theme))preferences.theme=saved.theme;}catch{}
 window=new BrowserWindow({title:"OneDock",show:!process.argv.includes("--background"),width:1000,height:760,minWidth:420,minHeight:540,webPreferences:{preload:path.join(here,"preload.cjs"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 window.webContents.setWindowOpenHandler(()=>({action:"deny"}));
 window.webContents.on("will-navigate",event=>event.preventDefault());
 window.on("close",event=>{if(!quitting&&tray){event.preventDefault();window.hide();}});
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="#2766ce"/><path d="M8 9h16L8 23h16" stroke="white" stroke-width="3" fill="none"/></svg>';
 const pixels=Buffer.alloc(32*32*4);
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4;const white=(x>=7&&x<=24&&(y>=7&&y<=10||y>=22&&y<=25))||(y>10&&y<22&&Math.abs(x-(30-y))<=2);pixels[i]=white?255:206;pixels[i+1]=white?255:102;pixels[i+2]=white?255:39;pixels[i+3]=255;}
 const fallback=nativeImage.createFromBitmap(pixels,{width:32,height:32});const branded=nativeImage.createFromPath(path.join(here,"build","icon.ico"));const image=branded.isEmpty()?fallback:branded.resize({width:32,height:32});
 if(image.isEmpty())throw new Error("Tray icon unavailable");
 tray=new Tray(image);
 tray.setToolTip("OneDock Drive");
 refreshTray();tray.on("right-click",refreshTray);
 tray.on("double-click",show);
 const configPath=path.join(app.getPath("userData"),"sync-config.json");
 function trusted(event){if(event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error("Invalid sender");}
 ipcMain.handle("desktop:components",event=>{trusted(event);return {...components};});
 ipcMain.handle("desktop:preferences",async(event,next)=>{trusted(event);if(next!==undefined){if(!next||!["system","light","dark"].includes(next.theme)||!["sync","backup","quota"].every(k=>typeof next[k]==="boolean"))throw Error("Invalid preferences");const snapshot={theme:next.theme,sync:next.sync,backup:next.backup,quota:next.quota};const write=prefsWrites.catch(()=>{}).then(async()=>{await writeFile(prefsPath+".tmp",JSON.stringify(snapshot),{mode:0o600});await rename(prefsPath+".tmp",prefsPath);preferences=snapshot;});prefsWrites=write;await write;}return {...preferences};});
 ipcMain.handle("desktop:test-notification",event=>{trusted(event);return desktopNotice("OneDock","Windows notifications are working.","settings");});
 ipcMain.handle("sync:startup",(event,enabled)=>{trusted(event);if(process.platform!=="win32")return false;if(typeof enabled==="boolean")app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath,args:["--background"]});return app.getLoginItemSettings({path:process.execPath,args:["--background"]}).openAtLogin;});
 ipcMain.handle("backup:status", event => {
   trusted(event);
   return {jobs: backup?.status() || [], history: backup?.history() || [], error: backupError};
 });
 ipcMain.handle("backup:add", async (event, schedule) => {
   trusted(event);
   const service = backup;
   if (!service) throw new Error("Connect this device before setting up backup.");
   const picked = await dialog.showOpenDialog(window, {properties: ["openDirectory"]});
   if (!picked.canceled && backup === service) await service.add(picked.filePaths[0], schedule);
 });
 ipcMain.handle("backup:add-standard", async (event, folders, schedule) => {
   trusted(event);
   if (!backup) throw new Error("Connect this device before setting up backup.");
   if (!Array.isArray(folders) || folders.length < 1 || folders.length > 5 || folders.some(name => !["desktop","documents","downloads","pictures","videos"].includes(name))) throw new Error("Choose one or more standard Windows folders.");
   const paths = {desktop:"desktop",documents:"documents",downloads:"downloads",pictures:"pictures",videos:"videos"};
   const results=[];
   for (const name of folders) {
     const folder=app.getPath(paths[name]);
     try { await backup.add(folder,schedule); results.push({name,folder,added:true}); }
     catch (error) { results.push({name,folder,added:false,error:error.message}); }
   }
   return results;
 });
 ipcMain.handle("backup:update", async (event, id, action, schedule) => {
   trusted(event);
   if (!backup) throw new Error("Connect this device before setting up backup.");
   await backup.update(id, action, schedule);
 });
 const driveRequest=async(action,query="",method="GET",payload)=>{
   if(!activeToken)throw new Error("Connect OneDock before opening Drive.");
   const response=await fetch(new URL("/api/account/"+action+(query?"?"+query:""),origin),{
     method,headers:{Authorization:"Bearer "+activeToken,...(payload?{"Content-Type":"application/json"}:{})},
     body:payload?JSON.stringify(payload):undefined,redirect:"error",signal:AbortSignal.timeout(30000)
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||"Drive request failed (HTTP "+response.status+").");
   return result;
 };

 const cloudRoot=path.join(app.getPath("home"),"OneDock","Drive");
 const cloudProviderExe=app.isPackaged?path.join(process.resourcesPath,"onedock-cloud-provider.exe"):path.join(here,"native","bin","onedock-cloud-provider.exe");
 const cloudProviderStatePath=path.join(app.getPath("userData"),"cloud-provider.json");
 let cloudProviderState={registered:false,root:cloudRoot,lastRefresh:null,error:null};
 let cloudProviderProcess=null,cloudProviderProgress={phase:"idle",message:""};
 async function runCloudProvider(command,...args){
   if(process.platform!=="win32")throw new Error("Windows Explorer integration is only available on Windows 10/11.");
   try{await execFileAsync(cloudProviderExe,[command,...args],{windowsHide:true,timeout:60000});}
   catch(error){throw new Error(error.stderr?.trim()||error.message||"OneDock Windows provider failed.");}
 }

 async function stopCloudProviderService(){
   if(!cloudProviderProcess)return;
   const child=cloudProviderProcess;cloudProviderProcess=null;
   try{child.stdin.write("stop\n");child.stdin.end();}catch{}
   await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill();resolve();},5000);child.once("exit",()=>{clearTimeout(timer);resolve();});});
 }
 async function startCloudProviderService(){
   if(process.platform!=="win32"||!cloudProviderState.registered||!activeToken||cloudProviderProcess)return;
   cloudProviderProgress={phase:"starting",message:"Starting OneDock Drive"};\n   const child=spawn(cloudProviderExe,["serve",cloudRoot],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
   cloudProviderProcess=child;let pending="";
   child.stdout.setEncoding("utf8");child.stdout.on("data",chunk=>{
     pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop()||"";
     for(const line of lines){try{const event=JSON.parse(line);if(event.type==="download"){cloudProviderProgress={phase:event.phase,message:event.message||""};if(window&&!window.isDestroyed())window.webContents.send("cloud-provider:progress",cloudProviderProgress);if(event.phase==="error"&&Notification.isSupported())desktopNotice("OneDock Drive download failed",cloudProviderProgress.message,"storage");}}catch{}}
   });
   child.stderr.setEncoding("utf8");child.stderr.on("data",chunk=>{cloudProviderState.error=String(chunk).slice(0,1000);});
   child.once("error",error=>{cloudProviderState.error=error.message;cloudProviderProcess=null;});
   child.once("exit",(code)=>{if(cloudProviderProcess===child)cloudProviderProcess=null;if(code&&code!==0)cloudProviderState.error="OneDock Cloud Files provider stopped (code "+code+").";});
   child.stdin.write(activeToken+"\n");
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error("OneDock Explorer provider did not start in time.")),10000);const check=()=>{if(cloudProviderProcess!==child){clearTimeout(timer);reject(new Error(cloudProviderState.error||"OneDock Explorer provider failed to start."));}else if(cloudProviderProgress.phase==="ready"){clearTimeout(timer);resolve();}else setTimeout(check,100);};check();});
   return true;
 }
\n async function saveCloudProviderState(){await writeFile(cloudProviderStatePath+".tmp",JSON.stringify(cloudProviderState),{mode:0o600});await rename(cloudProviderStatePath+".tmp",cloudProviderStatePath);}
 ipcMain.handle("cloud-provider:status",event=>{trusted(event);return {...cloudProviderState,available:process.platform==="win32"&&components.drive,root:cloudRoot};});
 ipcMain.handle("cloud-provider:register",async event=>{
   trusted(event);if(!components.drive)throw new Error("Enable OneDock Drive in the installer to use Explorer integration.");
   if(!activeToken)throw new Error("Connect your OneDock account first.");
   await runCloudProvider("register",cloudRoot);
   cloudProviderState={registered:true,root:cloudRoot,lastRefresh:cloudProviderState.lastRefresh,error:null};await saveCloudProviderState();
   await startCloudProviderService();return {...cloudProviderState};
 });
 ipcMain.handle("cloud-provider:unregister",async event=>{
   trusted(event);await stopCloudProviderService();if(cloudProviderState.registered)await runCloudProvider("unregister",cloudRoot);
   cloudProviderState={registered:false,root:cloudRoot,lastRefresh:null,error:null};await saveCloudProviderState();return {...cloudProviderState};
 });
 ipcMain.handle("cloud-provider:refresh",async event=>{
   trusted(event);if(!cloudProviderState.registered)throw new Error("Register OneDock Drive in Explorer first.");
   if(!activeToken)throw new Error("Connect your OneDock account first.");
   const [folderResult,fileResult]=await Promise.all([driveRequest("sync-drive-folders"),driveRequest("sync-drive-files")]);
   const folders=Array.isArray(folderResult.folders)?folderResult.folders:[];
   const files=Array.isArray(fileResult.files)?fileResult.files:[];
   const rows=[];
   for(const folder of folders){if(typeof folder.name==="string"&&typeof folder.id==="string"&&!/[\\/\\t\\r\\n]/.test(folder.name))rows.push(["D",folder.name,folder.id,0].join("\\t"));}
   for(const file of files){if(typeof file.name==="string"&&typeof file.id==="string"&&!/[\\/\\t\\r\\n]/.test(file.name)){const identity=[file.id,file.version_id||""].join("|");rows.push(["F",file.name,identity,Math.max(0,Number(file.bytes)||0)].join("\\t"));}}
   const manifest=path.join(app.getPath("temp"),"onedock-placeholders-"+process.pid+".tsv");
   await writeFile(manifest,rows.join("\\n"),{encoding:"utf8",mode:0o600});
   try{await runCloudProvider("placeholders",cloudRoot,manifest);}finally{await unlink(manifest).catch(()=>{});}
   cloudProviderState={...cloudProviderState,lastRefresh:new Date().toISOString(),error:null};await saveCloudProviderState();
   await startCloudProviderService();return {folders:folders.length,files:files.length,lastRefresh:cloudProviderState.lastRefresh};
 });
 try{cloudProviderState={...cloudProviderState,...JSON.parse(await readFile(cloudProviderStatePath,"utf8"))};}catch{}

 ipcMain.handle("drive:list-folders",async(event,parentId)=>{trusted(event);const q=new URLSearchParams();if(parentId)q.set("folder",parentId);return driveRequest("sync-drive-folders",q.toString());});
 ipcMain.handle("drive:list-files",async(event,parentId,term)=>{trusted(event);const q=new URLSearchParams();if(parentId)q.set("folder",parentId);if(term)q.set("q",String(term).slice(0,200));return driveRequest("sync-drive-files",q.toString());});
 ipcMain.handle("drive:create-folder",async(event,name,parentId)=>{trusted(event);return driveRequest("sync-drive-folder","", "POST",{name,parentId:parentId||null});});
 ipcMain.handle("drive:manage-folder",async(event,operation,id,parentId,name)=>{trusted(event);return driveRequest("sync-drive-folder","", "POST",{action:operation,id,...(operation==="move"?{parentId:parentId||null}:{}),...(operation==="rename"?{name}:{})});});
 ipcMain.handle("drive:manage-file",async(event,operation,id,parentId,name)=>{trusted(event);return driveRequest("sync-drive-manage-file","", "POST",{action:operation,id,...(operation==="move-file"?{parentId:parentId||null}:{}),...(operation==="rename-file"?{name}:{})});});
 ipcMain.handle("drive:upload",async(event,parentId,name,bytes)=>{
   trusted(event);
   if(!activeToken||typeof name!=="string"||!name.trim()||name.length>200||/[\\x00-\\x1f\\x7f/\\\\]/.test(name)||!(bytes instanceof Uint8Array)||bytes.byteLength>1073741824)throw new Error("Choose a valid file up to 1 GB.");
   const id=crypto.randomUUID(),q=new URLSearchParams({upload:id});if(parentId)q.set("folder",parentId);
   const response=await fetch(new URL("/api/account/sync-upload?"+q,origin),{method:"POST",headers:{Authorization:"Bearer "+activeToken,"Content-Type":"application/octet-stream","Content-Length":String(bytes.byteLength),"x-zunko-file-name":encodeURIComponent(name)},body:bytes,redirect:"error",signal:AbortSignal.timeout(300000)});
   const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"Upload failed (HTTP "+response.status+").");return result;
 });
 ipcMain.handle("drive:download",async(event,id,name,version)=> {
   trusted(event);const q=new URLSearchParams({id});if(version)q.set("version",version);
   const {url}=await driveRequest("sync-download",q.toString());
   if(!url||new URL(url).protocol!=="https:")throw new Error("Drive returned an invalid download link.");
   const picked=await dialog.showSaveDialog(window,{defaultPath:name});
   if(picked.canceled||!picked.filePath)return {cancelled:true};
   const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(300000)});
   if(!response.ok||!response.body)throw new Error("Download failed (HTTP "+response.status+").");
   await pipeline(Readable.fromWeb(response.body),createWriteStream(picked.filePath,{flags:"w",mode:0o600}));
   return {saved:true,path:picked.filePath};
 });
 ipcMain.handle("sync:status",event=>{trusted(event);return status;});
 ipcMain.handle("sync:choose",async event=>{trusted(event);const result=await dialog.showOpenDialog(window,{properties:["openDirectory","createDirectory"]});return result.canceled?null:result.filePaths[0];});
 ipcMain.handle("sync:configure",async(event,config)=>{trusted(event);
 if(activeToken)throw new Error("Already configured. Restart after removing existing configuration.");
 if((components.sync&&(typeof config.root!=="string"||!path.isAbsolute(config.root)))||typeof config.email!=="string"||typeof config.password!=="string")throw new Error(components.sync?"Choose a folder and enter your sign-in details.":"Enter your OneDock sign-in details.");
 if(!safeStorage.isEncryptionAvailable()||safeStorage.getSelectedStorageBackend?.()==="basic_text")throw new Error("Secure credential storage unavailable.");
 const response=await fetch(new URL("/api/account/sync-login",origin),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:config.email,password:config.password,code:config.code||"",name:("OneDock Drive · " + hostname()).slice(0,80),platform:process.platform==="win32"?"windows":process.platform==="darwin"?"macos":"linux"}),redirect:"error",signal:AbortSignal.timeout(30000)});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||"Sign-in failed.");
 if(result.twoFactorRequired)return {twoFactorRequired:true};
 if(!/^[A-Za-z0-9_-]{43}$/.test(result.token))throw new Error("Invalid sign-in response.");
 const saved={root:config.root||"",secret:safeStorage.encryptString(result.token).toString("base64"),uploadNew:config.uploadNew===true};
 await writeFile(configPath+".tmp",JSON.stringify(saved),{mode:0o600});await rename(configPath+".tmp",configPath);await launch(saved);await startCloudProviderService();return true;
 });
 async function checkUpdates(manual=false){
 try{
 const response=await fetch("https://api.github.com/repos/digitaloriginstudios/onedock/releases/latest",{headers:{Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error("No published update is available.");
 const release=await response.json();const match=/^desktop-v(\d+\.\d+\.\d+)$/.exec(release.tag_name||"");
 const version=app.getVersion().split(".").map(Number),next=match?.[1].split(".").map(Number);
 const newer=next&&next.some((n,i)=>n>version[i]&&next.slice(0,i).every((v,j)=>v===version[j]));
 if(newer){const result=await dialog.showMessageBox(window,{type:"info",message:"OneDock Drive "+match[1]+" is available",detail:"Automatic installation is disabled until trusted code signing is configured.",buttons:["View release","Later"]});if(result.response===0)await shell.openExternal("https://github.com/digitaloriginstudios/onedock/releases/tag/"+release.tag_name);}
 else if(manual)await dialog.showMessageBox(window,{message:"No newer stable desktop release found."});
 }catch(error){if(manual)throw error;}
 }
 ipcMain.handle("sync:updates",event=>{trusted(event);return checkUpdates(true);});
 setTimeout(()=>void checkUpdates(),30000);
 const updateTimer=setInterval(()=>void checkUpdates(),86400000);updateTimer.unref();
 ipcMain.handle("sync:change-root",async event=>{trusted(event);if(!engine||busy)throw new Error("Device unavailable.");busy=true;try{
 const choice=await dialog.showOpenDialog(window,{properties:["openDirectory","createDirectory"]});if(choice.canceled)return;
 const next=choice.filePaths[0];if(path.resolve(next)===path.resolve(root))return;
 const previous=activeConfig;await engine.stop();engine=null;
 try{await launch({...previous,root:next});await writeFile(configPath+".tmp",JSON.stringify(activeConfig),{mode:0o600});await rename(configPath+".tmp",configPath);}
 catch(error){await engine?.stop();engine=null;await launch(previous);throw error;}
 }finally{busy=false;}});
 ipcMain.handle("sync:folders",async(event,folders)=>{trusted(event);if(!engine||busy)throw new Error("Device unavailable.");if(folders!==null&&(!Array.isArray(folders)||folders.some(f=>typeof f!=="string"||!status.folderChoices?.includes(f))))throw new Error("Invalid folder selection.");busy=true;try{await engine.setFolders(folders);activeConfig={...activeConfig,selectedFolders:folders};await writeFile(configPath+".tmp",JSON.stringify(activeConfig),{mode:0o600});await rename(configPath+".tmp",configPath);publish({...status,phase:"Folder selection saved"});void engine.scan();}finally{busy=false;}});
 ipcMain.handle("sync:disconnect",async event=>{trusted(event);if(!engine||busy)throw new Error("Device unavailable.");busy=true;try{await engine.stop();const response=await fetch(new URL("/api/account/sync-disconnect",origin),{method:"POST",headers:{Authorization:"Bearer "+activeToken,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(30000),redirect:"error"});if(!response.ok)throw new Error("Could not revoke device. Retry disconnect when online.");await backup?.stop();backup=null;backupError=null;await unlink(configPath);engine=null;activeConfig=null;activeToken=null;root=null;activity=[];activityPath=null;status={};publish({status:"Not configured"});}finally{busy=false;}});
 ipcMain.handle("sync:retry",async(event,name)=>{trusted(event);if(typeof name!=="string"||!engine)throw new Error("No active sync device.");return engine.retryFile(name);});
 ipcMain.handle("sync:resolve-conflict",async(event,entry,choice)=>{
  trusted(event);
  if(!components.sync||!engine||busy||typeof entry!=="string"||!["local","online","both"].includes(choice))throw new Error("Choose an active conflict and a resolution.");
  return engine.resolveConflict(entry,choice);
 });
 ipcMain.handle("sync:resolve-missing",async(event,choice,entry)=>{
  trusted(event);
  if(!components.sync||!engine||busy||!["keep","upload"].includes(choice)||(entry!==null&&typeof entry!=="string"))throw new Error("Choose an active local copy and an action.");
  return engine.resolveMissing(choice,entry);
 });
 ipcMain.handle("sync:show-conflict",async(event,entry)=>{
  trusted(event);
  if(!components.sync||!engine||!root||typeof entry!=="string"||![...(status.conflicts||[]),...(status.missingCloudFiles||[]),...(status.keptMissingCloudFiles||[])].includes(entry))throw new Error("This conflict is no longer in the sync list.");
  const parts=entry.split("/").map(safeName);
  const syncRoot=await realpath(root);
  const requested=path.join(syncRoot,...parts);
  function contained(candidate){
   const child=path.relative(syncRoot,candidate);
   return child!==".."&&!child.startsWith(".."+path.sep)&&!path.isAbsolute(child);
  }
  const parent=await realpath(path.dirname(requested));
  if(!contained(parent))throw new Error("This conflict is outside the sync folder.");
  const candidate=path.join(parent,parts.at(-1));
  const info=await lstat(candidate).catch(error=>{if(error.code!=="ENOENT")throw error;return null;});
  if(info?.isFile()&&!info.isSymbolicLink()&&contained(await realpath(candidate)))shell.showItemInFolder(candidate);
  else{
   const message=await shell.openPath(parent);
   if(message)throw new Error(message);
  }
 });
 ipcMain.handle("sync:control",(event,action)=>{trusted(event);if(action==="pause")engine?.pause();else if(action==="resume")engine?.resume();else if(action==="scan")return engine?.scan();else if(action==="open"&&root){return shell.openPath(root).then(message=>{if(message)throw new Error(message);});}});
 await window.loadFile(path.join(here,"index.html"));
 try{await launch(JSON.parse(await readFile(configPath,"utf8")));await startCloudProviderService();}catch(error){if(error.code!=="ENOENT")publish({status:"error",message:error.message});}
});
let flushed=false;app.on("before-quit",event=>{quitting=true;engine?.close();if(!flushed){event.preventDefault();Promise.allSettled([stopCloudProviderService(),activityWrites,prefsWrites,backup?.stop()]).then(()=>{flushed=true;app.quit();});}});
}

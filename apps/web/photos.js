import {uploadBinary,uploadResumable} from "/upload-transfer.js";
import {jpegMetadata} from "/photo-exif.js";
const photoSession=await fetch("/api/account/session",{credentials:"same-origin",cache:"no-store"}).then(async response=>{if(!response.ok)throw Error("Sign in required");return response.json();}).catch(()=>null);
if(!photoSession?.user?.id){location.replace("/account?next=photos");throw Error("Account unavailable");}
const photoStorageKey=name=>name+":"+photoSession.user.id;
const $=id=>document.getElementById(id);
$("kind").value="image";
const selected=new Set();
let page=1,items=[],unfilteredPhotos=[],index=0,revision=0,trigger;
const photoAnalysis=new Map();
let selecting=false;
let refreshAfterViewer=false;
const gallery=$("gallery");
const trashView=new URLSearchParams(location.search).get("view")==="trash";
const photoQuery=new URLSearchParams(location.search);
let managementPageActive=photoQuery.get("section")==="management";
const defaultMediaKind="image";
const mobilePhotos=window.matchMedia("(max-width: 760px)");
let activeAlbumAccessToken="";
if(photoQuery.get("duplicates")==="true")$("duplicates").checked=true;
if(["blur","similar"].includes(photoQuery.get("photoQuality")))$("photo-quality-filter").value=photoQuery.get("photoQuality");

const layouts=["grid","list","timeline"], sizes=[96,128,170,220,300], sizeLabels=["Tiny","Small","Medium","Large","Extra large"];
let layout="grid", thumbnailSize=2;
try{const pref=JSON.parse(localStorage.getItem(photoStorageKey("zunko-photo-display"))||"{}");if(layouts.includes(pref.layout))layout=pref.layout;if(Number.isInteger(pref.size)&&pref.size>=0&&pref.size<5)thumbnailSize=pref.size;}catch{}
function applyPhotoLayout(){
 gallery.dataset.layout=layout;
 gallery.style.setProperty("--photo-size",sizes[thumbnailSize]+"px");
 gallery.style.setProperty("--photo-list-size",Math.round(sizes[thumbnailSize]*0.45)+"px");
 for(const b of document.querySelectorAll("[data-photo-layout]"))b.setAttribute("aria-pressed",String(b.dataset.photoLayout===layout));
 $("photo-size").value=String(thumbnailSize);$("photo-size-label").textContent=sizeLabels[thumbnailSize];$("photo-size").setAttribute("aria-valuetext",sizeLabels[thumbnailSize]);
 try{localStorage.setItem(photoStorageKey("zunko-photo-display"),JSON.stringify({layout,size:thumbnailSize}));}catch{}
}
applyPhotoLayout();
for(const b of document.querySelectorAll("[data-photo-layout]"))b.onclick=()=>{if(layout===b.dataset.photoLayout)return;const old=layout;layout=b.dataset.photoLayout;applyPhotoLayout();if(layout==="timeline"||old==="timeline"){page=1;void load();}};
$("photo-size").oninput=()=>{thumbnailSize=Number($("photo-size").value);applyPhotoLayout();};
function photoSort(){const sort=$("sort").value;return layout==="timeline"&&!["capture-newest","capture-oldest","newest","oldest"].includes(sort)?"capture-newest":sort;}


const photoMenu=document.createElement("div");
photoMenu.className="photo-context-menu";photoMenu.hidden=true;photoMenu.setAttribute("role","group");photoMenu.setAttribute("aria-label","Photo actions");document.body.append(photoMenu);
let menuTrigger;
function closePhotoMenu(restore=false){photoMenu.hidden=true;photoMenu.replaceChildren();if(restore&&menuTrigger?.isConnected)menuTrigger.focus();}
document.addEventListener("pointerdown",e=>{if(!photoMenu.contains(e.target))closePhotoMenu();});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!photoMenu.hidden){e.preventDefault();closePhotoMenu(true);}});
window.addEventListener("resize",()=>closePhotoMenu());
window.addEventListener("scroll",()=>closePhotoMenu(),true);
function renamePhoto(file){
 const dialog=document.createElement("dialog"),form=document.createElement("form"),label=document.createElement("label"),input=document.createElement("input"),save=document.createElement("button"),cancel=document.createElement("button"),feedback=document.createElement("p");
 dialog.setAttribute("aria-label","Rename file");label.textContent="File name";input.value=file.name;input.required=true;input.maxLength=255;label.append(input);save.textContent="Rename";save.type="submit";cancel.textContent="Cancel";cancel.type="button";feedback.setAttribute("role","status");form.append(label,feedback,save,cancel);dialog.append(form);document.body.append(dialog);
 cancel.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
 form.onsubmit=async e=>{e.preventDefault();const name=input.value.trim();if(!name)return;save.disabled=cancel.disabled=true;try{await post("rename-file",{id:file.id,name});dialog.close();await load();$("operation").textContent="File renamed.";}catch(error){feedback.textContent=error.message;}finally{save.disabled=cancel.disabled=false;}};
 dialog.showModal();input.focus();const dot=file.name.lastIndexOf(".");input.setSelectionRange(0,dot>0?dot:file.name.length);
}
function openPhotoMenu(file,i,x,y,anchor,check){
 closePhotoMenu();menuTrigger=anchor;
 const add=(label,action,danger=false)=>{const b=document.createElement("button");b.type="button";b.textContent=label;if(danger)b.className="photo-danger";b.onclick=()=>{closePhotoMenu();action();};photoMenu.append(b);};
 add("Open",()=>{index=i;trigger=anchor;show();viewer.showModal();});
 add("Rename",()=>renamePhoto(file));
 if(file.image_preview){add("Edit photo",()=>openPhotoEditor(file));add("Restore previous image",()=>restorePhotoVersion(file));}
 if(file.image_preview){const hiddenView=$("photo-smart-collection").value==="hidden"||new URLSearchParams(location.search).get("hidden")==="true";add(hiddenView?"Unhide photo":"Hide photo",()=>run(async()=>{await post("hide-photo",{id:file.id,hidden:!hiddenView});await load();}));}
 add("Properties",()=>photoProperties(file));
 if(file.image_preview)add("Analyse image",()=>analysePhotoDialog(file));
 add("Edit tags",()=>editPhotoTags(file));
 add("Move to folder",()=>folderOperation([file],"move"));
 add("Copy to folder",()=>folderOperation([file],"copy"));
 add("Download original",()=>{const a=document.createElement("a");a.href=endpoint("download",file.id);a.download=file.name;a.click();});
 add("Toggle favourite",()=>run(()=>toggleFavourite(file)));
 add("Select item",()=>{if(!selecting)selectionMode(true);check.checked=true;check.onchange();});
 add("Move to Trash",()=>run(async()=>{if(!confirm("Move "+file.name+" to Trash?"))return;await post("trash-files",{ids:[file.id]});await load();}),true);
 photoMenu.hidden=false;photoMenu.style.left=Math.max(8,Math.min(x,innerWidth-photoMenu.offsetWidth-8))+"px";photoMenu.style.top=Math.max(8,Math.min(y,innerHeight-photoMenu.offsetHeight-8))+"px";photoMenu.querySelector("button").focus({preventScroll:true});
}
function updateSelection(){
 $("selection-count").textContent=selected.size+" selected";
 $("select-all").disabled=!items.length;
 for(const id of ["clear-selection","download-items","add-items","trash-items","move-photo-items","copy-photo-items","rename-photo-items"]) $(id).disabled=!selected.size;
 $("remove-items").disabled=!selected.size||!$("album").value;
 $("set-cover").disabled=selected.size!==1||!$("album").value;
}

function selectionMode(enabled){
 selecting=enabled;
 gallery.classList.toggle("is-selecting",enabled);
 $("selection").hidden=!enabled;
 $("select-mode").setAttribute("aria-pressed",String(enabled));
 $("select-mode").innerHTML="<svg class=\"photo-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12l4 4L19 6\"/></svg>"+(enabled?" Done":" Select");
 if(!enabled){
  for(const check of gallery.querySelectorAll("input[type=checkbox]")){check.checked=false;check.onchange();}
 }
 for(const tile of gallery.querySelectorAll(".tile")){
  tile.setAttribute("aria-label",(enabled?"Select ":"Open ")+tile.querySelector(".filename").textContent);
  if(enabled)tile.setAttribute("aria-pressed","false");
  else tile.removeAttribute("aria-pressed");
 }
 updateSelection();
}

let suppressHoldClick=false;
// The selection bar shifts the gallery, so the release click can land on a different control.
document.addEventListener("pointerdown",()=>{suppressHoldClick=false;},true);
document.addEventListener("click",event=>{
 if(!suppressHoldClick||(!event.pointerType&&event.detail===0))return;
 suppressHoldClick=false;
 event.preventDefault();
 event.stopImmediatePropagation();
},true);

function bindMediaTile(tile, check, itemIndex) {
 let holdTimer, start;

 function cancelHold() {
  clearTimeout(holdTimer);
  start=undefined;
 }

 tile.addEventListener("pointerdown", event=>{
  cancelHold();
  if(selecting||!event.isPrimary||event.button!==0||!["touch","pen"].includes(event.pointerType))return;
  start={x:event.clientX,y:event.clientY};
  holdTimer=setTimeout(()=>{
   start=undefined;
   if(!tile.isConnected||selecting)return;
   suppressHoldClick=true;
   selectionMode(true);
   check.checked=true;
   check.onchange();
  },450);
 });
 tile.addEventListener("pointermove",event=>{
  if(start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)cancelHold();
 });
 for(const event of ["pointerup","pointercancel","pointerleave"])tile.addEventListener(event,cancelHold);
 tile.addEventListener("contextmenu",event=>{
  if(start||suppressHoldClick||event.pointerType==="touch"||event.pointerType==="pen")event.preventDefault();
 });
 tile.addEventListener("click",()=>{
  if(selecting){check.checked=!check.checked;check.onchange();return;}
  index=itemIndex;
  trigger=tile;
  show();
  viewer.showModal();
 });
}

function updateFilterCount(){
 const count=Number($("kind").value!==defaultMediaKind)+Number(Boolean($("folder").value))+Number($("sort").value!=="capture-newest")+
  Number($("favorites").checked)+Number($("duplicates").checked);
 $("filter-count").textContent=count?" "+count:"";
}
const viewer=$("viewer");
const endpoint=(action,id)=>"/api/account/drive/"+action+"?"+new URLSearchParams({id});
async function request(action,params){
 const response=await fetch("/api/account/drive/"+action+"?"+params);
 if(response.status===401){location.replace("/account?next=photos");throw Error("Sign in to continue.");}
 let data;try{data=await response.json();}catch{throw Error("The Photos service returned an invalid response.");}if(!response.ok)throw Error(data.error||"Request failed.");return data;
}
async function folders(){
 // Browse folders recursively on demand, keeping a bounded number of requests.
 const select=$("folder"),previous=select.value;select.replaceChildren(new Option("All Drive folders",""));let pending=[{id:"",name:""}],seen=new Set(),requests=0;
 while(pending.length&&requests<100){const parent=pending.shift();if(seen.has(parent.id))continue;seen.add(parent.id);
 let n=1,more=true;while(more&&requests<100){requests++;const q=new URLSearchParams({page:n++});if(parent.id)q.set("folder",parent.id);const result=await request("folders",q);more=result.hasMore;
 for(const f of result.folders){const name=parent.name?parent.name+" / "+f.name:f.name;select.add(new Option(name,f.id));pending.push({id:f.id,name});}}}
 const appearance=await request("photo-folder-details",new URLSearchParams());for(const o of select.options){const d=appearance.folders.find(f=>f.folder_id===o.value);if(d){o.style.color=d.colour==="grey"?"#64748b":d.colour;o.textContent=(d.thumbnail_id?"▣ ":"● ")+o.textContent;}}if([...select.options].some(o=>o.value===previous))select.value=previous;
 if(pending.length||requests>=100){const option=new Option("Additional folders available in Drive","");option.disabled=true;select.add(option);}
}
async function load(){
 photoThumbObserver.disconnect();thumbnailQueue.length=0;closePhotoMenu();selected.clear();items=[];updateSelection();updateFilterCount();const rev=++revision;$("status").textContent="Loading media…";$("previous").disabled=$("next").disabled=true;$("gallery").replaceChildren();
 try{const q=new URLSearchParams({view:"photos",kind:"image",page,pageSize:"24"});if($("folder").value)q.set("folder",$("folder").value);if($("album").value)q.set("album",$("album").value);q.set("starred",String($("favorites").checked));q.set("sort",photoSort());q.set("q",$("search").value);const collection=$("photo-smart-collection").value;if(collection==="screenshots")q.set("q","screenshot");if(collection==="downloads")q.set("q","download");if(collection==="recent")q.set("sort","newest");if(collection==="hidden")q.set("hidden","true");if($("album").value&&albumDetails[$("album").value]?.passwordProtected){if(!activeAlbumAccessToken){const password=window.prompt("Enter this album password");if(password===null){$("album").value="";return;}const grant=await post("album-access",{id:$("album").value,password});activeAlbumAccessToken=grant.accessToken;}q.set("albumAccessToken",activeAlbumAccessToken);}q.set("duplicates",String($("duplicates").checked));
 q.set("photoFilter",$("photo-local-filter").value);q.set("tag",$("photo-tag-search").value);let data=await request("files",q);if(rev!==revision)return;void (async()=>{try{const details=await request("photo-library-details",new URLSearchParams());if(rev!==revision)return;await migrateLegacyPhotoTags(details.tags||{});if(rev!==revision)return;for(const key of Object.keys(photoTags))delete photoTags[key];Object.assign(photoTags,details.tags||{});recentPhotos.splice(0,recentPhotos.length,...(details.recent||[]));}catch(detailsError){console.warn("Photo library details unavailable",detailsError);}})();const deepLink=new URLSearchParams(location.search).get("open");if(deepLink){while(data.hasMore&&!data.files.some(f=>f.id===deepLink)&&page<100){if(rev!==revision)return;q.set("page",String(++page));data=await request("files",q);}}if(rev!==revision)return;items=data.files;unfilteredPhotos=items.slice();
 items=items.filter(matchesAdvancedPhoto);const requested=new URLSearchParams(location.search).get("open");if(requested){const found=items.findIndex(f=>f.id===requested);if(found>=0){index=found;show();if(!viewer.open)viewer.showModal();const url=new URL(location.href);url.searchParams.delete("open");history.replaceState(null,"",url);}else{$("operation").textContent="Requested media was not found in the accessible gallery.";}}let group="";for(const [i,file] of items.entries()){if(layout==="timeline"){const date=new Date(photoSort().startsWith("capture")&&file.captured_at?file.captured_at:file.updated_at);const label=Number.isNaN(date.getTime())?"Unknown date":date.toLocaleDateString(undefined,{day:"numeric",month:"long",year:"numeric"});if(label!==group){group=label;const heading=document.createElement("h2");heading.className="date-group";heading.textContent=label;$("gallery").append(heading);}}const tile=document.createElement("button");tile.className="tile";tile.type="button";tile.setAttribute("aria-label","Open "+file.name);
 const thumb=document.createElement(file.image_preview?"img":"span");if(file.image_preview){thumb.loading="lazy";thumb.decoding="async";thumb.fetchPriority="low";thumb.alt="";thumb.dataset.file=file.id;queueThumbnail(thumb,file);thumb.addEventListener("error",()=>{const fallback=document.createElement("span");fallback.className="placeholder";fallback.textContent="Image unavailable";thumb.replaceWith(fallback);});}else{thumb.className="placeholder";thumb.textContent="▶ Video";const observer=new IntersectionObserver(entries=>{if(!entries.some(e=>e.isIntersecting))return;observer.disconnect();if(!thumb.isConnected)return;const video=document.createElement("video");video.preload="metadata";video.muted=true;video.addEventListener("loadedmetadata",()=>{if(Number.isFinite(video.duration)){const seconds=Math.floor(video.duration);thumb.textContent="▶ "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");}video.removeAttribute("src");video.load();},{once:true});video.addEventListener("error",()=>{video.removeAttribute("src");},{once:true});video.src=endpoint("watch",file.id);},{rootMargin:"100px"});observer.observe(thumb);}
 const name=document.createElement("span");
 name.className="filename";
 name.textContent=file.name;
 const details=document.createElement("span");details.className="photo-list-details";const date=new Date(file.captured_at||file.updated_at);details.textContent=[file.image_preview?"Photo":"Video",Number.isFinite(Number(file.bytes))?(Number(file.bytes)/1048576).toFixed(2)+" MiB":"",Number.isNaN(date.getTime())?"":date.toLocaleDateString()].filter(Boolean).join(" · ");const textBlock=document.createElement("span");textBlock.className="photo-tile-text";textBlock.append(name,details);const badge=document.createElement("span");badge.className="photo-kind-badge";badge.setAttribute("aria-hidden","true");badge.innerHTML=file.image_preview?'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.3"/><path d="m3 16 5-4 4 3 3-2 6 5"/></svg>':'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="14" height="12" rx="2"/><path d="m17 9 4-2v10l-4-2z"/></svg>';tile.append(thumb,badge,textBlock);
 tile.setAttribute("aria-label",(selecting?"Select ":"Open ")+file.name);
 if(selecting)tile.setAttribute("aria-pressed","false");
 const card=document.createElement("article");card.dataset.kind=file.image_preview?"photo":"video";
 const actions=document.createElement("div");
 actions.className="tile-actions";
 const check=document.createElement("input");
 check.type="checkbox";
 check.setAttribute("aria-label","Select "+file.name);
 check.onchange=()=>{
  if(check.checked)selected.add(file.id);else selected.delete(file.id);
  if(selecting)tile.setAttribute("aria-pressed",String(check.checked));
  updateSelection();
 };
 bindMediaTile(tile, check, i);
 const star=document.createElement("button");
 star.type="button";
 star.dataset.favouriteId=file.id;
 paintFavourite(star,file);
 star.onclick=()=>run(()=>toggleFavourite(file));
 const more=document.createElement("button");more.type="button";more.className="photo-more";more.innerHTML="<svg class=\"photo-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 12h1m6 0h1m6 0h1\"/></svg>";more.setAttribute("aria-label","Actions for "+file.name);more.onclick=()=>{const rect=more.getBoundingClientRect();openPhotoMenu(file,i,rect.left,rect.bottom,more,check);};card.addEventListener("contextmenu",event=>{if(event.pointerType==="touch"||event.pointerType==="pen"||suppressHoldClick)return;event.preventDefault();openPhotoMenu(file,i,event.clientX,event.clientY,tile,check);});
 actions.append(check,star,more);
 card.append(tile,actions);card.draggable=true;card.addEventListener("dragstart",e=>{e.dataTransfer.setData("application/x-zunko-photo",JSON.stringify(selected.has(file.id)?[...selected]:[file.id]));e.dataTransfer.effectAllowed="move";});const tags=photoTags[file.id]||[];if(tags.length){const label=document.createElement("small");label.className="photo-tags";label.textContent=tags.join(" · ");card.append(label);}
 gallery.append(card);
 }
 updateSelection();
 $("status").textContent=items.length?items.length+" items on this page":"No supported photos or videos in this selection."; $("page").textContent="Page "+page;$("previous").disabled=page===1;$("next").disabled=!data.hasMore;
 }catch(error){if(rev===revision)$("status").textContent=error.message;}
}
function clear(){const video=$("media").querySelector("video");if(video){video.pause();video.removeAttribute("src");video.load();}$("media").replaceChildren();}
function show(){if(document.querySelector(".quick-photo-edit"))resetQuickEdit();clear();const file=items[index];if(!file)return;rememberPhoto(file);$("edit-photo").hidden=!file.image_preview;paintFavourite($("viewer-favourite"),file,true);$("title").textContent=file.name;$("viewer-meta").textContent=file.name.split(".").pop().toUpperCase()+" · "+(Number(file.bytes)/1048576).toFixed(2)+" MiB";viewer.classList.toggle("image-preview",!!file.image_preview);$("info").textContent=[file.name,(Number(file.bytes)/1048576).toFixed(2)+" MiB","Last updated: "+new Date(file.updated_at).toLocaleString(),file.image_preview?"Photo":"Video"].join(" · ");$("download").href=endpoint("download",file.id);$("viewer-status").textContent="";$("metadata-status").textContent="";$("metadata-file").value="";if(file.captured_at)$("info").textContent+=" · Captured: "+file.captured_at;if(file.camera)$("info").textContent+=" · "+[file.camera.camera_make,file.camera.camera_model].filter(Boolean).join(" ");
 const media=document.createElement(file.image_preview?"img":"video");if(file.image_preview){media.alt=file.name;media.addEventListener("load",()=>{if(media.isConnected){const dimensions=media.naturalWidth+" × "+media.naturalHeight+" px";$("info").textContent+=" · "+dimensions;$("viewer-meta").textContent+=" · "+dimensions;}});}else{media.controls=true;media.preload="metadata";media.addEventListener("loadedmetadata",()=>{if(media.isConnected)$("info").textContent+=" · "+media.videoWidth+" × "+media.videoHeight+" px · "+Math.round(media.duration)+" sec";});}
 media.addEventListener("error",()=>{$("viewer-status").textContent="Unable to preview. Download the original instead.";});media.src=endpoint(file.image_preview?"preview":"watch",file.id)+"&opened=true";$("media").append(media);
 $("position").textContent=(index+1)+" / "+items.length;$("back").disabled=index===0;$("forward").disabled=index===items.length-1;}
function step(n){if(items[index+n]){index+=n;show();}}
$("close").onclick=()=>viewer.close();viewer.addEventListener("close",()=>{
 clear();
 if(discoveryPrevious){items=discoveryPrevious.items;index=discoveryPrevious.index;discoveryPrevious=null;}
 if(refreshAfterViewer){
  refreshAfterViewer=false;
  load().then(()=>$("favorites").closest("details").querySelector("summary").focus());
 }else trigger?.focus();
});$("back").onclick=()=>step(-1);$("forward").onclick=()=>step(1);
viewer.addEventListener("keydown",e=>{if(e.target.tagName==="VIDEO")return;if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();step(e.key==="ArrowLeft"?-1:1);}});
function paintFavourite(button,file,inViewer=false){
 button.innerHTML="<svg class=\"photo-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z\"/></svg>"+(inViewer?(file.starred?" Favourited":" Favourite"):"");button.classList.toggle("photo-starred",!!file.starred);
 button.setAttribute("aria-pressed",String(Boolean(file.starred)));
 if(!inViewer)button.setAttribute("aria-label","Favourite "+file.name);
}
async function toggleFavourite(file){
 await post("star-file",{id:file.id,starred:!file.starred});
 file.starred=!file.starred;
 const button=[...gallery.querySelectorAll("[data-favourite-id]")].find(control=>control.dataset.favouriteId===file.id);
 if(button)paintFavourite(button,file);
 if(viewer.open&&items[index]===file)paintFavourite($("viewer-favourite"),file,true);
 if($("favorites").checked){
  if(viewer.open)refreshAfterViewer=true;
  else await load();
 }
}
$("viewer-favourite").onclick=()=>{const file=items[index];if(file)void run(()=>toggleFavourite(file),$("viewer-status"));};

let swipe;
const mediaArea=$("media");
mediaArea.addEventListener("pointerdown",event=>{
 if(event.pointerType!=="touch"||event.target.tagName!=="IMG"||!event.isPrimary)return;
 swipe={id:event.pointerId,x:event.clientX,y:event.clientY};
 mediaArea.setPointerCapture(event.pointerId);
});
mediaArea.addEventListener("pointercancel",()=>{swipe=null;});
mediaArea.addEventListener("pointerup",event=>{
 if(!swipe||event.pointerId!==swipe.id)return;
 const dx=event.clientX-swipe.x,dy=event.clientY-swipe.y;
 swipe=null;
 if(Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)*1.5)step(dx<0?1:-1);
});

$("select-mode").onclick=()=>selectionMode(!selecting);
$("clear-selection").onclick=()=>{
 for(const check of gallery.querySelectorAll("input[type=checkbox]")){check.checked=false;check.onchange();}
};
$("done-filters").onclick=()=>{
 const menu=$("filter-menu");
 menu.open=false;
 menu.querySelector("summary").focus();
};
$("clear-filters").onclick=()=>{
 $("kind").value=defaultMediaKind;
 $("folder").value="";
 $("sort").value="capture-newest";
 $("favorites").checked=false;
 $("duplicates").checked=false;
 for(const id of ["search","photo-smart-collection","photo-local-filter","photo-tag-search","photo-date-from","photo-date-to","photo-camera-search","photo-min-width","photo-min-height","photo-quality-filter","album"])$(id).value="";
 for(const id of ["kind","sort"])$(id).dispatchEvent(new Event("change"));
 page=1;
 load();
};
document.addEventListener("click",event=>{
 const menu=document.querySelector(".tool-menu[open]");
 if(menu&&!event.target.closest(".tool-menu"))menu.open=false;
});
document.addEventListener("keydown",event=>{
 if(event.key!=="Escape"||viewer.open)return;
 const menu=document.querySelector(".tool-menu[open]");
 if(menu){menu.open=false;menu.querySelector("summary").focus();}
});

$("previous").onclick=()=>{if(page>1){page--;load();}};$("next").onclick=()=>{page++;load();};for(const id of ["kind","folder"])$(id).onchange=()=>{page=1;load();};
if(!trashView)folders().catch(()=>{const option=new Option("Folder list unavailable","");option.disabled=true;$("folder").add(option);});

async function post(action,body){const res=await fetch("/api/account/drive/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(res.status===401){location.replace("/account?next=photos");throw Error("Sign in required.");}const data=await res.json();if(!res.ok)throw Error(data.error||"Request failed.");return data;}
let albumDetails={};
function albumPrefs(albums){return Object.fromEntries(albums.map(a=>[a.id,{description:a.description,parent:a.parent_id,order:a.display_order,pinned:a.pinned,passwordProtected:!!a.password_protected}]));}
async function refreshAlbums(){const data=await request("photo-albums",new URLSearchParams());albumDetails=albumPrefs(data.albums);const select=$("album"),old=select.value;const all=data.albums;const byId=new Map(all.map(a=>[a.id,a]));const pref=a=>albumDetails[a.id]||{};function path(a){const names=[a.name],seen=new Set([a.id]);let p=pref(a).parent;while(byId.has(p)&&!seen.has(p)){seen.add(p);const parent=byId.get(p);names.unshift(parent.name);p=pref(parent).parent;}return names.join(" / ");}
 all.sort((a,b)=>Number(!!pref(b).pinned)-Number(!!pref(a).pinned)||(Number(pref(a).order)||0)-(Number(pref(b).order)||0)||path(a).localeCompare(path(b)));select.replaceChildren(new Option("All media",""));for(const a of all)select.add(new Option((pref(a).passwordProtected?"🔒 ":"")+path(a),a.id));select.value=byId.has(old)?old:"";const cards=$("album-cards");cards.replaceChildren();for(const a of all){const card=document.createElement("button");card.className="album-card";card.type="button";card.dataset.albumId=a.id;card.setAttribute("aria-pressed",String(select.value===a.id));if(!a.cover_file_id){const placeholder=document.createElement("span");placeholder.className="album-cover-placeholder";placeholder.innerHTML="<svg class=\"photo-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 5h18v14H3z M3 16l6-6 5 5 3-3 4 4 M15 8h.01\"/></svg><span>Album</span>";card.append(placeholder);}if(a.cover_file_id){const img=document.createElement("img");img.alt="";img.loading="lazy";img.src=endpoint("preview",a.cover_file_id);img.onerror=()=>img.remove();card.append(img);}const label=document.createElement("span");label.textContent=(pref(a).pinned?"★ ":"")+path(a);card.append(label);if(pref(a).description){const desc=document.createElement("small");desc.textContent=pref(a).description;card.append(desc);}card.onclick=()=>{select.value=a.id;for(const c of cards.querySelectorAll("button"))c.setAttribute("aria-pressed",String(c===card));page=1;load();};cards.append(card);}}
const smartAlbumButton=document.createElement("button");smartAlbumButton.type="button";smartAlbumButton.textContent="Smart rules";$("album-organise").after(smartAlbumButton);
smartAlbumButton.onclick=()=>run(async()=>{const id=album(),{albums}=await request("photo-albums",new URLSearchParams());const rule=albums.find(a=>a.id===id)?.smart_rule||{};const {dialog,form,status,submit,cancel}=photoActionDialog("Smart album rules");const filename=document.createElement("input");filename.maxLength=200;filename.value=rule.filename||"";const kind=document.createElement("select");for(const [v,l] of [["all","All media"],["image","Photos"],["video","Videos"]])kind.add(new Option(l,v));kind.value=rule.kind||"all";const from=document.createElement("input"),to=document.createElement("input");from.type=to.type="date";from.value=rule.from||"";to.value=rule.to||"";for(const [label,control] of [["Filename contains",filename],["Media type",kind],["From date",from],["To date",to]]){const l=document.createElement("label");l.textContent=label;l.append(control);form.append(l);}const clear=document.createElement("button");clear.type="button";clear.textContent="Remove smart rules";clear.onclick=async()=>{clear.disabled=true;try{await post("smart-album",{id,rule:null});dialog.close();await refreshAlbums();await load();}catch(e){status.textContent=e.message;}finally{clear.disabled=false;}};form.append(status,submit,clear,cancel);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await post("smart-album",{id,rule:{filename:filename.value,kind:kind.value,from:from.value,to:to.value}});dialog.close();await refreshAlbums();await load();}catch(e){status.textContent=e.message;}finally{submit.disabled=false;}};dialog.showModal();});
const collaborationButton=document.createElement("button");collaborationButton.type="button";collaborationButton.textContent="Album invitations";$("album-organise").after(collaborationButton);
collaborationButton.onclick=()=>run(async()=>{const {dialog,form,status,submit,cancel}=photoActionDialog("Album invitations");submit.remove();cancel.textContent="Close";const {albums}=await request("photo-albums",new URLSearchParams());const select=document.createElement("select");for(const a of albums)select.add(new Option(a.name,a.id));select.value=$("album").value||select.value;const email=document.createElement("input");email.type="email";email.placeholder="Registered Zunko email";const role=document.createElement("select");role.add(new Option("Viewer","viewer"));role.add(new Option("Contributor","contributor"));const invite=document.createElement("button");invite.type="button";invite.textContent="Invite";const list=document.createElement("div");const session=await fetch("/api/account/session").then(r=>r.json());const me=session.user?.id;async function act(payload){try{await post("album-collaboration",payload);await refresh();status.textContent="Invitation updated.";}catch(e){status.textContent=e.message;}}async function refresh(){const data=await request("album-collaboration",new URLSearchParams());list.replaceChildren();for(const m of data.memberships){const row=document.createElement("div");const label=document.createElement("p");label.textContent=m.name+" · "+m.role+" · "+m.state+(m.owner_id===me?" · Sent":" · Received");row.append(label);const add=(name,operation)=>{const b=document.createElement("button");b.type="button";b.textContent=name;b.onclick=()=>act({operation,album:m.album_id,owner:m.owner_id,member:m.member_id});row.append(b);};if(m.owner_id===me)add("Revoke","revoke");else if(m.state==="pending"){add("Accept","accept");add("Reject","reject");}if(m.state==="accepted"){const b=document.createElement("button");b.type="button";b.textContent="Open shared album";b.onclick=()=>{dialog.close();void run(()=>openSharedAlbum(m));};row.append(b);}list.append(row);}}invite.onclick=()=>{if(!select.value||!email.reportValidity()||!email.value)return;void act({operation:"invite",album:select.value,email:email.value,role:role.value});};form.append(select,email,role,invite,list,status,cancel);await refresh();dialog.showModal();});
$("album-organise").onclick=()=>run(async()=>{const id=album(),{albums}=await request("photo-albums",new URLSearchParams());albumDetails=albumPrefs(albums);const current=albumDetails[id]||{};const {dialog,form,status,submit,cancel}=photoActionDialog("Album settings");const description=document.createElement("textarea");description.placeholder="Album description";description.maxLength=500;description.value=current.description||"";const parent=document.createElement("select");parent.add(new Option("Top-level album",""));for(const a of albums){let p=a.id,seen=new Set();while(p&&!seen.has(p)&&p!==id){seen.add(p);p=albumDetails[p]?.parent;}if(p!==id)parent.add(new Option(a.name,a.id));}parent.value=current.parent||"";const order=document.createElement("input");order.type="number";order.min="0";order.max="9999";order.value=current.order||0;const pin=document.createElement("input");pin.type="checkbox";pin.checked=!!current.pinned;for(const [label,control] of [["Description",description],["Parent album",parent],["Display order",order],["Pinned",pin]]){const l=document.createElement("label");l.textContent=label;l.append(control);form.append(l);}form.append(status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await post("organise-album",{id,description:description.value,parent:parent.value,order:Number(order.value)||0,pinned:pin.checked});dialog.close();await refreshAlbums();}catch(error){status.textContent=error.message;}finally{submit.disabled=false;}};dialog.showModal();});

let busy=false;async function run(fn,feedback=$("operation")){if(busy)return;busy=true;feedback.textContent="Working…";try{await fn();feedback.textContent="Done.";}catch(e){feedback.textContent=e.message;}finally{busy=false;}}
function ids(){if(!selected.size)throw Error("Select media first.");return [...selected];}
function album(){if(!$("album").value)throw Error("Choose an album first.");return $("album").value;}
$("new-album").onclick=()=>run(async()=>{const name=await window.zunkoTextDialog("Album name");if(!name)return;const data=await post("create-album",{name});await refreshAlbums();$("album").value=data.album.id;page=1;await load();});
$("rename-album").onclick=()=>run(async()=>{const id=album(),name=await window.zunkoTextDialog("New album name");if(!name)return;await post("rename-album",{id,name});await refreshAlbums();});
$("delete-album").onclick=()=>run(async()=>{const id=album();if(!confirm("Delete this album? Original files will remain in Drive."))return;await post("delete-album",{id});await refreshAlbums();page=1;await load();});
$("select-all").onclick=()=>{for(const check of $("gallery").querySelectorAll("input[type=checkbox]")){check.checked=true;check.onchange();}};
$("add-items").onclick=()=>run(async()=>{const selection=ids();const data=await request("photo-albums",new URLSearchParams());const dialog=document.createElement("dialog"),select=document.createElement("select"),ok=document.createElement("button"),cancel=document.createElement("button");for(const a of data.albums)select.add(new Option(a.name,a.id));if(!data.albums.length)throw Error("Create an album first.");select.setAttribute("aria-label","Destination album");ok.textContent="Add";cancel.textContent="Cancel";dialog.append(select,ok,cancel);document.body.append(dialog);const target=await new Promise(resolve=>{ok.onclick=()=>{resolve(select.value);dialog.close();};cancel.onclick=()=>dialog.close();dialog.onclose=()=>{resolve(null);dialog.remove();};dialog.showModal();});if(target)await post("add-album-items",{id:target,ids:selection});await load();});
$("remove-items").onclick=()=>run(async()=>{await post("remove-album-items",{id:album(),ids:ids()});await load();});
$("hide-items").onclick=()=>run(async()=>{const selection=ids(),photos=items.filter(file=>selection.includes(file.id)&&file.image_preview);if(photos.length!==selection.length)throw Error("Only photographs can be hidden; remove videos from your selection.");for(const file of photos)await post("hide-photo",{id:file.id,hidden:true});await load();$("operation").textContent=photos.length+" photographs hidden.";});
$("trash-items").onclick=()=>run(async()=>{const selection=ids();if(!confirm("Move selected photos and videos to Trash? They will disappear from albums until restored."))return;await post("trash-files",{ids:selection});await load();});
for(const id of ["album","favorites","sort","duplicates"])$(id).onchange=()=>{page=1;load();};
const uploader = $("photo-upload-progress");
let uploading = false;
const supportedMedia = /\.(jpe?g|png|gif|webp|avif|mp4|m4v|webm|ogv)$/i;

function transportPhoto(file, folder, progress, saving, signal, id) {
 const query = new URLSearchParams({upload:id||crypto.randomUUID()});
 if(folder)query.set("folder",folder);
 return uploadBinary("/api/account/drive/upload?"+query,file,{
  "Content-Type":"application/octet-stream",
  "X-Zunko-File-Name":encodeURIComponent(file.name),
 },{progress,saving,signal});
}

function renderUploadPercent(percent) {
 $("upload-file-meter").value=percent;
 $("upload-percentage").textContent=percent+"%";
}

function showUpload() {
 if(!uploading){$("upload-progress-title").textContent="Uploads";$("upload-current").hidden=true;$("photo-upload-actions").hidden=true;$("upload-count").textContent="No active uploads.";$("hide-upload").textContent="Close";}
 if(!uploader.open)uploader.show();
 uploader.classList.remove("upload-minimised");
 $("show-upload").hidden=false;
}

function hideUpload() {
 $("show-upload").hidden=false;
 uploader.close();
}

$("show-upload").onclick=showUpload;
$("hide-upload").onclick=()=>{if(uploading){uploader.classList.toggle("upload-minimised");$("hide-upload").textContent=uploader.classList.contains("upload-minimised")?"Expand":"Minimise";}else hideUpload();};
uploader.addEventListener("cancel",event=>{
 event.preventDefault();
 hideUpload();
});

let photoPaused=false,photoCancelled=false,photoController=null,photoWake=null;
function wakePhotoUpload(){photoWake?.();photoWake=null;}
$("pause-photo-upload").onclick=()=>{if(!uploading||photoCancelled)return;photoPaused=!photoPaused;$("pause-photo-upload").textContent=photoPaused?"Resume":"Pause";if(photoPaused){photoController?.abort();$("upload-stage").textContent="Paused — resume to retry current file";}else wakePhotoUpload();};
$("cancel-photo-upload").onclick=()=>{if(!uploading||!confirm("Cancel unfinished uploads? Completed files will be kept."))return;photoCancelled=true;photoPaused=false;photoController?.abort();wakePhotoUpload();$("pause-photo-upload").disabled=$("cancel-photo-upload").disabled=true;};
async function waitPhotoResume(){while(photoPaused&&!photoCancelled)await new Promise(resolve=>{photoWake=resolve;});}
async function uploadFiles(files, preserveFolders=false) {
 $("upload").value="";
 if(!files.length)return;
 if(uploading){showUpload();return;}
 const folder=$("folder").value;
 const folderCache=new Map();
 uploading=true;
 photoPaused=photoCancelled=false;
 $("photo-upload-actions").hidden=false;$("pause-photo-upload").disabled=$("cancel-photo-upload").disabled=false;$("pause-photo-upload").textContent="Pause";
 $("upload-folder").disabled=true;
 $("upload").disabled=true;
 const total=files.length;
 let uploaded=0,failed=0;
 $("upload-progress-title").textContent="Uploading to Photos";
 $("hide-upload").textContent="Minimise";
 $("show-upload").textContent="Uploads";
 $("upload-current").hidden=false;
 $("upload-errors").hidden=true;
 $("upload-errors").open=false;
 $("upload-error-list").replaceChildren();
 $("upload-batch-meter").max=total;
 $("upload-batch-meter").value=0;
 function renderCount() {
  const percentage=Math.floor(uploaded/total*100);
  $("upload-count").textContent=`${uploaded} of ${total} uploaded · ${percentage}%`;
  $("upload-batch-meter").value=uploaded;
 }
 renderCount();
 showUpload();
 try {
  for(const [index,file] of files.entries()){
   await waitPhotoResume();if(photoCancelled)break;
   const uploadId=crypto.randomUUID();
   for(;;){
   await waitPhotoResume();if(photoCancelled)break;
   $("upload-filename").textContent=file.name;
   renderUploadPercent(0);
   $("upload-stage").textContent=`File ${index+1} of ${total} · Uploading`;
   try {
    if(!supportedMedia.test(file.name))throw Error("Unsupported media type.");
    const destination=preserveFolders?await ensurePhotoFolderPath(file.webkitRelativePath,folder,folderCache):folder;
    await waitPhotoResume();if(photoCancelled)break;
    photoController=new AbortController();
    const data=await transportPhoto(file,destination,(loaded,bytes)=>{
     if(bytes>0)renderUploadPercent(Math.min(100,Math.floor(loaded/bytes*100)));
    },()=>{
     renderUploadPercent(100);
     $("upload-stage").textContent=`File ${index+1} of ${total} · Saving…`;
    },photoController.signal,uploadId);
    uploaded++;
    renderUploadPercent(100);
    renderCount();
    if(/\.jpe?g$/i.test(file.name)&&data.file?.version_id){
     try{
      const meta=jpegMetadata(await file.slice(0,1048576).arrayBuffer());
      if(meta)await post("save-photo-metadata",{id:data.file.id,version:data.file.version_id,...meta});
     }catch(e){console.warn("Photo metadata not saved",e);}
    }
    break;
   }catch(error){
    if(photoCancelled)break;
    if(photoPaused||photoController?.signal.aborted){await waitPhotoResume();continue;}
    failed++;
    const li=document.createElement("li");
    li.textContent=file.name+": "+error.message;
    $("upload-error-list").append(li);
    $("upload-errors").hidden=false;
    $("upload-error-count").textContent=failed+" failed";
    break;
   }finally{photoController=null;}
   }
  }
 } finally {
  uploading=false;
  $("photo-upload-actions").hidden=true;
  $("upload").disabled=false;
  $("upload-folder").disabled=false;
  if(preserveFolders)await folders().catch(()=>{});
  $("upload-progress-title").textContent=photoCancelled?"Upload cancelled":failed?"Upload finished with errors":"Upload complete";
  $("upload-current").hidden=true;
  $("hide-upload").textContent="Close";
  $("show-upload").textContent="Uploads";
  // Keep the summary available if the uploader was hidden during the transfer.
  $("show-upload").hidden=false;
  if(uploaded){page=1;await load();}
  if(!failed&&!photoCancelled)setTimeout(()=>{if(!uploading)hideUpload();},2200);else uploader.classList.remove("upload-minimised");
 }
}

$("upload").onchange=()=>void uploadFiles([...$("upload").files]);
if(!trashView)refreshAlbums().catch(e=>{$("operation").textContent=e.message;});

let searchTimer;$("search").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=1;load();},300);});
const drop=$("drop-zone");drop.addEventListener("dragover",e=>{e.preventDefault();drop.classList.add("dragging");});drop.addEventListener("dragleave",()=>drop.classList.remove("dragging"));drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("dragging");uploadFiles([...e.dataTransfer.files]);});
$("download-items").onclick=()=>run(async()=>{const selection=ids();const dialog=document.createElement("dialog"),heading=document.createElement("h2"),close=document.createElement("button");heading.textContent="Download selected originals";close.textContent="Close";dialog.append(heading);for(const file of items.filter(f=>selection.includes(f.id))){const p=document.createElement("p"),a=document.createElement("a");a.href=endpoint("download",file.id);a.textContent=file.name;p.append(a);dialog.append(p);}dialog.append(close);document.body.append(dialog);close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();});

$("set-cover").onclick=()=>run(async()=>{const id=album(),selection=ids();if(selection.length!==1)throw Error("Select one photo.");await post("set-album-cover",{id,fileId:selection[0]});await refreshAlbums();});
$("clear-cover").onclick=()=>run(async()=>{await post("set-album-cover",{id:album(),fileId:null});await refreshAlbums();});
$("library-settings").onclick=()=>run(async()=>{const pref=await request("photo-preferences",new URLSearchParams());const dialog=document.createElement("dialog"),title=document.createElement("h2"),form=document.createElement("form");title.textContent="Photo library folders";dialog.append(title,form);function checkbox(label,value){const row=document.createElement("label"),input=document.createElement("input");input.type="checkbox";input.checked=value;row.append(input,document.createTextNode(" "+label));form.append(row);return input;}const restricted=checkbox("Only show selected folders",pref.restricted),root=checkbox("Include files in My Drive root",pref.includeRoot);const choices=new Map();for(const option of $("folder").options){if(!option.value||option.disabled)continue;choices.set(option.value,checkbox(option.textContent,pref.folders.includes(option.value)));}const note=document.createElement("p");note.textContent="Only the selected folders themselves are included. Select subfolders separately. These settings apply across devices.";form.append(note);const save=document.createElement("button"),cancel=document.createElement("button");save.textContent="Save settings";cancel.textContent="Cancel";cancel.type="button";form.append(save,cancel);document.body.append(dialog);const result=await new Promise(resolve=>{form.onsubmit=e=>{e.preventDefault();resolve({restricted:restricted.checked,includeRoot:root.checked,folders:[...new Set([...pref.folders.filter(id=>!choices.has(id)),...[...choices].filter(([,input])=>input.checked).map(([id])=>id)])]});dialog.close();};cancel.onclick=()=>dialog.close();dialog.onclose=()=>{resolve(null);dialog.remove();};dialog.showModal();});if(result){await post("save-photo-preferences",result);page=1;await load();}});

$("metadata-file").onchange=async()=>{const local=$("metadata-file").files[0],file=items[index];if(!local||!file)return;try{if(local.name!==file.name||local.size!==Number(file.bytes))throw Error("Choose the matching original file.");const meta=jpegMetadata(await local.slice(0,1048576).arrayBuffer());if(!meta)throw Error("No supported EXIF information found.");await post("save-photo-metadata",{id:file.id,version:file.version_id,...meta});Object.assign(file,{captured_at:meta.capturedAt,camera:{camera_make:meta.make,camera_model:meta.model}});if(items[index]?.id===file.id&&viewer.open){show();$("metadata-status").textContent="Camera information saved.";}}catch(e){$("metadata-status").textContent=e.message;}};

const thumbnailQueue=[];let thumbnailActive=0;
const photoThumbObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;photoThumbObserver.unobserve(entry.target);const file=photoThumbFiles.get(entry.target);if(file){thumbnailQueue.push({img:entry.target,file});pumpThumbnails();}}},{rootMargin:"300px"});
const photoThumbFiles=new WeakMap();
function queueThumbnail(img,file){photoThumbFiles.set(img,file);photoThumbObserver.observe(img);}
function pumpThumbnails(){while(thumbnailActive<4&&thumbnailQueue.length){const {img,file}=thumbnailQueue.shift();if(!img.isConnected)continue;thumbnailActive++;makeThumbnail(img,file).catch(()=>{}).finally(()=>{thumbnailActive--;pumpThumbnails();});}}
async function makeThumbnail(img,file){
 const fallback=()=>{if(img.isConnected)img.src=endpoint("preview",file.id);};
 try{const cached=await request("photo-thumbnail",new URLSearchParams({id:file.id,version:file.version_id}));if(!img.isConnected)return;if(cached.thumbnail){img.src="data:image/webp;base64,"+cached.thumbnail;return;}
 const response=await fetch(endpoint("preview",file.id));if(!response.ok)throw Error("Preview unavailable");const bitmap=await createImageBitmap(await response.blob());try{const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);const small=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.72));if(!small||small.type!=="image/webp"||small.size>65536)throw Error("Thumbnail unavailable");const bytes=new Uint8Array(await small.arrayBuffer());let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);const thumbnail=btoa(binary);if(img.isConnected)img.src="data:image/webp;base64,"+thumbnail;await post("save-photo-thumbnail",{id:file.id,version:file.version_id,thumbnail}).catch(()=>{});}finally{bitmap.close();}
 }catch{fallback();}
}
let scanController;
$("stop-scan").onclick=()=>scanController?.abort();
$("scan-library").onclick=()=>run(async()=>{scanController=new AbortController();const signal=scanController.signal;$("stop-scan").disabled=false;let scanned=0,saved=0,failed=0;try{for(let p=1;!signal.aborted;p++){const data=await request("files",new URLSearchParams({view:"photos",kind:"image",page:p,sort:"name-asc"}));for(const file of data.files){if(signal.aborted)break;if(!/\.jpe?g$/i.test(file.name)||file.camera?.latitude!=null)continue;scanned++;try{const response=await fetch(endpoint("edit-image",file.id),{signal});if(!response.ok)throw Error("Read failed");const reader=response.body.getReader();const chunks=[];let total=0;try{while(total<1048576){const {done,value}=await reader.read();if(done)break;const part=value.subarray(0,1048576-total);chunks.push(part);total+=part.length;}}finally{await reader.cancel().catch(()=>{});}const bytes=new Uint8Array(total);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}const meta=jpegMetadata(bytes.buffer);if(meta){await post("save-photo-metadata",{id:file.id,version:file.version_id,...meta});saved++;}}catch(e){if(!signal.aborted)failed++;}$("operation").textContent="Scanned "+scanned+" · Saved "+saved+" · Failed "+failed;}if(!data.hasMore)break;}await load();}finally{$("stop-scan").disabled=true;scanController=null;}if(failed)throw Error("Scan finished: "+saved+" saved, "+failed+" failed. Storage CORS or file access may need configuration.");});

let trashPage=1;

async function loadPhotoTrash() {
 const list=$("photo-trash-items");
 $("restore-photo-trash").disabled=$("empty-photo-trash").disabled=true;
 $("photo-trash-previous").disabled=$("photo-trash-next").disabled=true;
 list.replaceChildren();
 $("photo-trash-status").textContent="Loading Trash…";
 try{
  const data=await request("photo-trash",new URLSearchParams({page:trashPage}));
  for(const file of data.files){
   const row=document.createElement("li"),name=document.createElement("strong"),deleted=document.createElement("span"),restore=document.createElement("button");
   name.textContent=file.name;
   deleted.textContent="Deleted "+new Date(file.deleted_at).toLocaleDateString();
   restore.type="button";
   restore.textContent="Restore";
   restore.setAttribute("aria-label","Restore "+file.name);
   restore.onclick=()=>void changePhotoTrash("restore-photo-trash",{id:file.id});
   row.append(name,deleted,restore);
   list.append(row);
  }
  $("photo-trash-status").textContent=data.files.length?"":"Photos Trash is empty.";
  $("restore-photo-trash").disabled=$("empty-photo-trash").disabled=!data.files.length;
  $("photo-trash-previous").disabled=trashPage===1;
  $("photo-trash-next").disabled=!data.hasMore;
  $("photo-trash-pages").hidden=trashPage===1&&!data.hasMore;
  $("photo-trash-page").textContent="Page "+trashPage;
 }catch(error){
  $("photo-trash-status").textContent=error.message;
 }
}

async function changePhotoTrash(action, body) {
 if(busy)return;
 busy=true;
 const feedback=$("photo-trash-feedback");
 const empty=action==="empty-photo-trash";
 feedback.textContent=empty?"Deleting…":"Restoring…";
 try{
  const {count}=await post(action,body);
  const items=count===1?"item":"items";
  feedback.textContent=empty?`Permanently deleted ${count} ${items}.`:`Restored ${count} ${items}.`;
  trashPage=1;
  await loadPhotoTrash();
 }catch(error){
  feedback.textContent=error.message;
 }finally{
  busy=false;
 }
}

$("restore-photo-trash").onclick=()=>void changePhotoTrash("restore-photo-trash",{all:true});
$("empty-photo-trash").onclick=()=>{
 if(confirm("Permanently delete all photos and videos in Trash? This cannot be undone.")){
  void changePhotoTrash("empty-photo-trash",{confirm:true});
 }
};
$("photo-trash-previous").onclick=()=>{if(!busy){trashPage--;loadPhotoTrash();}};
$("photo-trash-next").onclick=()=>{if(!busy){trashPage++;loadPhotoTrash();}};

let legacyTagMigration;
async function migrateLegacyPhotoTags(serverTags){if(legacyTagMigration)return legacyTagMigration;legacyTagMigration=(async()=>{const key=photoStorageKey("zunko-photo-tags"),legacy=readLocalPhoto(key,{});for(const [id,values] of Object.entries(legacy)){if(!Array.isArray(values)||!/^[0-9a-f-]{36}$/i.test(id))continue;const tags=[...new Set([...(serverTags[id]||[]),...values.filter(t=>typeof t==="string"&&t.trim()&&t.length<=100)])].slice(0,20);try{await post("photo-library-details",{kind:"tags",id,tags});serverTags[id]=tags;delete legacy[id];}catch{}}try{localStorage.setItem(key,JSON.stringify(legacy));}catch{}})();try{await legacyTagMigration;}finally{legacyTagMigration=null;}}
const photoTags=readLocalPhoto(photoStorageKey("zunko-photo-tags"),{}),recentPhotos=readLocalPhoto(photoStorageKey("zunko-photo-recent"),[]);
function readLocalPhoto(k,fallback){try{return JSON.parse(localStorage.getItem(k))||fallback;}catch{return fallback;}}
function saveLocalPhoto(k,value){try{localStorage.setItem(k,JSON.stringify(value));}catch{}}
function rememberPhoto(file){if(!file)return;const i=recentPhotos.indexOf(file.id);if(i>=0)recentPhotos.splice(i,1);recentPhotos.unshift(file.id);recentPhotos.splice(200);void post("photo-library-details",{kind:"view",id:file.id}).catch(e=>{$("viewer-status").textContent=e.message;});}
$("photo-local-filter").onchange=()=>{page=1;void load();};
$("photo-tag-search").onchange=()=>{page=1;void load();};
if(trashView){
 $("library-pane").hidden=true;
 $("upload-control").hidden=true;
 $("trash-pane").hidden=false;
 $("trash-link").setAttribute("aria-current","page");
 document.title="Trash | Zunko Photos";
 loadPhotoTrash();
}else{
 $("library-link").setAttribute("aria-current","page");
 if(["blur","similar"].includes(photoQuery.get("photoQuality"))){
  $("photo-analyse-page").textContent="Analyse this page";
  void (async()=>{await load();const files=unfilteredPhotos.filter(f=>f.image_preview);let count=0;for(const file of files){try{await analysePhoto(file);count++;}catch{}}await load();$("operation").textContent="Analysed "+count+" photos on this page. Review the flagged results; nothing has been deleted.";})();
 }else load();
}


function photoActionDialog(title){
 const dialog=document.createElement("dialog"),form=document.createElement("form"),heading=document.createElement("h2"),status=document.createElement("p"),submit=document.createElement("button"),cancel=document.createElement("button");
 dialog.classList.add("photo-tool-dialog");heading.textContent=title;status.classList.add("photo-tool-status");status.setAttribute("role","status");submit.type="submit";submit.textContent="Apply";cancel.type="button";cancel.textContent="Cancel";form.append(heading);dialog.append(form);document.body.append(dialog);cancel.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.addEventListener("cancel",e=>{if(submit.disabled)e.preventDefault();});return {dialog,form,status,submit,cancel};
}
function folderOperation(files,mode){
 if(!files.length)return;
 const {dialog,form,status,submit,cancel}=photoActionDialog(mode==="move"?"Move to folder":"Copy to folder");
 const select=document.createElement("select");select.setAttribute("aria-label","Destination folder");select.add(new Option("My Drive (root)",""));
 for(const option of $("folder").options)if(option.value&&!option.disabled)select.add(new Option(option.textContent,option.value));
 submit.textContent=mode==="move"?"Move":"Copy";form.append(select,status,submit,cancel);
 form.onsubmit=async e=>{e.preventDefault();submit.disabled=cancel.disabled=select.disabled=true;let completed=0;
 try{if(mode==="move"){await post("move-files",{ids:files.map(f=>f.id),parentId:select.value||null});completed=files.length;}
 else{const result=await post("copy-photos",{ids:files.map(f=>f.id),parentId:select.value||null});completed=result.count;}
 dialog.close();await load();$("operation").textContent=completed+" items "+(mode==="move"?"moved.":"copied.");
 }catch(error){status.textContent=completed+" completed. "+error.message; if(completed){submit.disabled=true;cancel.disabled=false;cancel.textContent="Close";cancel.onclick=()=>{dialog.close();void load();};return;}}finally{if(!completed){submit.disabled=false;select.disabled=false;}cancel.disabled=false;}};
 dialog.showModal();
}
function batchRenamePhotos(files){
 if(!files.length)return;
 const {dialog,form,status,submit,cancel}=photoActionDialog("Batch rename");
 const prefix=document.createElement("input");prefix.placeholder="New base name";prefix.required=true;prefix.maxLength=180;prefix.setAttribute("aria-label","New base name");const preview=document.createElement("div");preview.className="photo-rename-preview";
 const mode=document.createElement("select");for(const [v,l] of [["number","Numbered names"],["prefix","Add prefix"],["suffix","Add suffix"],["replace","Find and replace"]])mode.add(new Option(l,v));const replacement=document.createElement("input");replacement.placeholder="Replacement text";replacement.hidden=true;const start=document.createElement("input");start.type="number";start.min="0";start.max="999999";start.value="1";
 const names=()=>files.map((file,i)=>{const dot=file.name.lastIndexOf("."),ext=dot>0?file.name.slice(dot):"",base=dot>0?file.name.slice(0,dot):file.name;const p=prefix.value.trim();return (mode.value==="prefix"?p+base:mode.value==="suffix"?base+p:mode.value==="replace"?(p?base.split(p).join(replacement.value):base):p+"_"+String(Number(start.value)+i).padStart(Math.max(2,String(files.length).length),"0"))+ext;});
 mode.onchange=()=>{replacement.hidden=mode.value!=="replace";start.hidden=mode.value!=="number";render();};replacement.oninput=start.oninput=render;
 function render(){preview.replaceChildren();for(const [i,name] of names().entries()){const row=document.createElement("p");row.textContent=files[i].name+" → "+name;preview.append(row);}}
 prefix.oninput=render;render();submit.textContent="Rename "+files.length+" items";form.append(mode,prefix,replacement,start,preview,status,submit,cancel);
 form.onsubmit=async e=>{e.preventDefault();if(!prefix.value.trim())return;const targets=names();let completed=0;submit.disabled=cancel.disabled=prefix.disabled=true;try{for(const [i,file] of files.entries()){await post("rename-file",{id:file.id,name:targets[i]});completed++;status.textContent=completed+" of "+files.length+" renamed.";}dialog.close();await load();$("operation").textContent=completed+" items renamed.";}catch(error){status.textContent=completed+" renamed. "+error.message;cancel.textContent="Close";cancel.onclick=()=>{dialog.close();void load();};}finally{cancel.disabled=false;if(!completed){submit.disabled=prefix.disabled=false;}}};dialog.showModal();
}
const selectedPhotos=()=>items.filter(file=>selected.has(file.id));
$("move-photo-items").onclick=()=>folderOperation(selectedPhotos(),"move");
$("copy-photo-items").onclick=()=>folderOperation(selectedPhotos(),"copy");
$("rename-photo-items").onclick=()=>batchRenamePhotos(selectedPhotos());

function editPhotoTags(file){const {dialog,form,status,submit,cancel}=photoActionDialog("Edit tags");const input=document.createElement("input");input.value=(photoTags[file.id]||[]).join(", ");input.placeholder="Travel, family, screenshots";input.maxLength=500;input.setAttribute("aria-label","Comma-separated tags");form.append(input,status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const tags=[...new Set(input.value.split(",").map(t=>t.trim()).filter(Boolean))].slice(0,20);await post("photo-library-details",{kind:"tags",id:file.id,tags});photoTags[file.id]=tags;dialog.close();await load();}catch(e){status.textContent=e.message;}finally{submit.disabled=false;}};dialog.showModal();}
async function photoProperties(file){const {dialog,form,status,submit,cancel}=photoActionDialog("File properties");submit.remove();cancel.textContent="Close";const p=document.createElement("p");p.textContent=[file.name,Number(file.bytes).toLocaleString()+" bytes","Updated "+new Date(file.updated_at).toLocaleString(),file.captured_at?"Captured "+file.captured_at:""].filter(Boolean).join(" · ");form.append(p,status,cancel);dialog.showModal();if(file.image_preview){try{const img=new Image();img.src=endpoint("preview",file.id);await img.decode();status.textContent=img.naturalWidth+" × "+img.naturalHeight+" pixels";}catch{status.textContent="Dimensions unavailable.";}}}
const dropFolder=$("photo-drop-folder");
dropFolder.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("application/x-zunko-photo")){e.preventDefault();e.dataTransfer.dropEffect="move";}});
dropFolder.addEventListener("drop",e=>{const raw=e.dataTransfer.getData("application/x-zunko-photo");if(!raw)return;e.preventDefault();try{const ids=JSON.parse(raw);folderOperation(items.filter(f=>ids.includes(f.id)),"move");}catch{}});
$("photo-zip").onclick=()=>run(async()=>{const files=selectedPhotos();if(!files.length)return;const q=new URLSearchParams();for(const f of files)q.append("id",f.id);const a=document.createElement("a");a.href="/api/account/drive/photo-zip?"+q;a.download="Zunko-photos.zip";a.click();});

function openPhotoEditor(file){
 if(!file?.image_preview)return;
 const dialog=document.createElement("dialog");dialog.className="photo-editor";dialog.setAttribute("aria-label","Photo editor");
 const tools=document.createElement("div"),canvas=document.createElement("canvas"),stage=document.createElement("div"),status=document.createElement("p");tools.className="photo-edit-tools";stage.className="photo-edit-stage";stage.append(canvas);status.setAttribute("role","status");const workspace=document.createElement("div");workspace.className="photo-editor-workspace";workspace.append(tools,stage);dialog.append(workspace,status);document.body.append(dialog);
 const ctx=canvas.getContext("2d",{willReadFrequently:true});let undo=[],redo=[],original,mode="",start,busy=false,dirty=false,ready=false,redactionApplied=false;
 const button=(name,fn)=>{const b=document.createElement("button");b.type="button";b.textContent=name;b.onclick=()=>{if(ready&&!busy)try{fn();}catch(e){status.textContent=e.message;}};tools.append(b);return b;};
 const snapshot=()=>ctx.getImageData(0,0,canvas.width,canvas.height);
 function restore(p){canvas.width=p.width;canvas.height=p.height;ctx.putImageData(p,0,0);}
 function checkpoint(){undo.push(snapshot());while(undo.length>5||undo.reduce((n,p)=>n+p.data.byteLength,0)>160*1024*1024&&undo.length>1)undo.shift();redo=[];dirty=true;}
 function transform(angle,flipX=1,flipY=1){checkpoint();const src=document.createElement("canvas");src.width=canvas.width;src.height=canvas.height;src.getContext("2d").drawImage(canvas,0,0);const a=angle*Math.PI/180;canvas.width=Math.ceil(Math.abs(src.width*Math.cos(a))+Math.abs(src.height*Math.sin(a))-1e-8);canvas.height=Math.ceil(Math.abs(src.width*Math.sin(a))+Math.abs(src.height*Math.cos(a))-1e-8);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(a);ctx.scale(flipX,flipY);ctx.drawImage(src,-src.width/2,-src.height/2);ctx.setTransform(1,0,0,1,0,0);}
 button("Rotate left",()=>transform(-90));button("Rotate right",()=>transform(90));button("Flip horizontal",()=>transform(0,-1,1));button("Flip vertical",()=>transform(0,1,-1));
 function control(label,min,max,value){const l=document.createElement("label"),i=document.createElement("input");l.textContent=label+" ";i.type="range";i.min=min;i.max=max;i.value=value;l.append(i);tools.append(l);return i;}
 const angle=control("Straighten",-15,15,0);button("Apply angle",()=>{transform(Number(angle.value));angle.value=0;});
 const brightness=control("Brightness",0,200,100),contrast=control("Contrast",0,200,100),saturation=control("Saturation",0,200,100);
 const shadows=control("Shadows",-100,100,0),highlights=control("Highlights",-100,100,0),temperature=control("Temperature",-100,100,0),tint=control("Tint",-100,100,0);
 const adjustment=()=> "brightness("+brightness.value+"%) contrast("+contrast.value+"%) saturate("+saturation.value+"%)";
 for(const slider of [brightness,contrast,saturation,shadows,highlights,temperature,tint])slider.oninput=()=>{canvas.style.filter=adjustment()+" brightness("+(100+(Number(shadows.value)+Number(highlights.value))/5)+"%) sepia("+Math.abs(Number(temperature.value))/300+") hue-rotate("+(Number(tint.value)/3-Number(temperature.value)/5)+"deg)";status.textContent="Live approximate preview — apply for full pixel adjustment.";};
 function filter(value){checkpoint();const src=document.createElement("canvas");src.width=canvas.width;src.height=canvas.height;src.getContext("2d").drawImage(canvas,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.filter=value;ctx.drawImage(src,0,0);ctx.filter="none";}
 button("Apply adjustments",()=>{filter(adjustment());canvas.style.filter="";const p=snapshot(),d=p.data;for(let i=0;i<d.length;i+=4){const l=(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/255;const shift=Number(shadows.value)*.8*(1-l)**2+Number(highlights.value)*.8*l*l;d[i]+=shift+Number(temperature.value)*.5;d[i+1]+=shift-Number(tint.value)*.35;d[i+2]+=shift-Number(temperature.value)*.5;}ctx.putImageData(p,0,0);brightness.value=contrast.value=saturation.value=100;shadows.value=highlights.value=temperature.value=tint.value=0;});
 button("Reset adjustments",()=>{brightness.value=contrast.value=saturation.value=100;shadows.value=highlights.value=temperature.value=tint.value=0;canvas.style.filter="";});
 const ratio=document.createElement("select");ratio.setAttribute("aria-label","Crop aspect ratio");for(const [v,l] of [["0","Free crop"],["1","Square 1:1"],["1.3333333333","4:3"],["1.5","3:2"],["1.7777777778","16:9"],["0.5625","9:16"],["0.8","4:5"],["2","2:1"],["2.333333","21:9"],["0.6666667","2:3"],["1.41421356","A-series landscape"]])ratio.add(new Option(l,v));tools.append(ratio);
 button("Reduce noise (basic)",()=>filter("blur(0.7px)"));
 const tolerance=control("Background tolerance",5,150,55);
 const hue=control("Target hue",0,359,0),hueShift=control("Hue shift",-180,180,0);
 button("Selective colour",()=>{checkpoint();const p=snapshot(),d=p.data;for(let i=0;i<d.length;i+=4){const r=d[i]/255,g=d[i+1]/255,b=d[i+2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;if(delta<.03)continue;let h=(max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4)*60;h=(h+360)%360;const distance=Math.abs(((h-Number(hue.value)+540)%360)-180);if(distance>35)continue;h=(h+Number(hueShift.value)+360)%360;const c=delta,x=c*(1-Math.abs((h/60)%2-1)),m=min;const rgb=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];for(let j=0;j<3;j++)d[i+j]=(rgb[j]+m)*255;}ctx.putImageData(p,0,0);});
 const skew=control("Perspective correction",-40,40,0);
 button("Apply perspective",()=>{checkpoint();const src=document.createElement("canvas");src.width=canvas.width;src.height=canvas.height;src.getContext("2d").drawImage(canvas,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);for(let y=0;y<canvas.height;y++){const factor=1-Math.abs(Number(skew.value))/100*(Number(skew.value)>0?y/canvas.height:1-y/canvas.height),w=canvas.width*factor;ctx.drawImage(src,0,y,src.width,1,(canvas.width-w)/2,y,w,1);}skew.value=0;});
 button("Sticker",async()=>{const value=await window.zunkoTextDialog("Sticker or emoji","★");if(!value)return;checkpoint();ctx.font=Math.round(canvas.width/8)+"px sans-serif";ctx.textAlign="center";ctx.fillStyle=color.value;ctx.fillText(value.slice(0,12),canvas.width/2,canvas.height/2);ctx.textAlign="start";});
 button("Object removal (manual)",()=>choose("heal"));
 button("Sharpen",()=>{checkpoint();const p=snapshot(),src=new Uint8ClampedArray(p.data),d=p.data,w=p.width,h=p.height;for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)for(let c=0;c<3;c++){const i=(y*w+x)*4+c;d[i]=3*src[i]-.5*(src[i-4]+src[i+4]+src[i-w*4]+src[i+w*4]);}ctx.putImageData(p,0,0);});
 for(const [name,value] of [["B&W","grayscale(1)"],["Vintage","sepia(.65) contrast(1.1)"],["Vivid","saturate(1.6)"],["Cool","hue-rotate(12deg) saturate(.85)"]])button(name,()=>filter(value));
 function choose(m){mode=m;status.textContent=m==="text"?"Click where text should appear.":"Drag over the area to "+m+".";canvas.style.cursor="crosshair";}
 for(const m of ["crop","draw","text","blur","pixelate","red-eye","background","rectangle","ellipse","heal"])button(m==="background"?"Remove colour background":m==="pixelate"?"Pixelate redaction":m[0].toUpperCase()+m.slice(1),()=>choose(m));
 const color=document.createElement("input");color.type="color";color.value="#ff3333";color.setAttribute("aria-label","Annotation colour");tools.append(color);
 button("Add border",()=>{checkpoint();ctx.strokeStyle=color.value;ctx.lineWidth=Math.max(8,Math.round(Math.min(canvas.width,canvas.height)*.035));ctx.strokeRect(0,0,canvas.width,canvas.height);});
 button("Watermark",async()=>{const value=await window.zunkoTextDialog("Watermark text");if(!value)return;checkpoint();ctx.save();ctx.globalAlpha=.65;ctx.font="bold "+Math.max(18,Math.round(canvas.width/30))+"px sans-serif";ctx.textAlign="right";ctx.textBaseline="bottom";ctx.fillStyle=color.value;ctx.fillText(value.slice(0,120),canvas.width-16,canvas.height-16,canvas.width-32);ctx.restore();});
 button("Undo",()=>{if(undo.length){redo.push(snapshot());restore(undo.pop());dirty=true;}});button("Redo",()=>{if(redo.length){undo.push(snapshot());restore(redo.pop());dirty=true;}});
 button("Reset edits",()=>{checkpoint();restore(original);});
 button("Auto enhance (basic)",()=>filter("contrast(1.12) saturate(1.08) brightness(1.04)"));
 button("Upscale 2× (interpolation)",()=>{if(canvas.width*canvas.height*4>24000000)throw Error("Upscaled image exceeds 24 megapixels.");checkpoint();const src=document.createElement("canvas");src.width=canvas.width;src.height=canvas.height;src.getContext("2d").drawImage(canvas,0,0);canvas.width=src.width*2;canvas.height=src.height*2;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(src,0,0,canvas.width,canvas.height);});
 const point=e=>{const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width-1,Math.round((e.clientX-r.left)*canvas.width/r.width))),y:Math.max(0,Math.min(canvas.height-1,Math.round((e.clientY-r.top)*canvas.height/r.height)))};};
 canvas.onpointerdown=e=>{if(!ready||busy||!mode)return;start=point(e);canvas.setPointerCapture(e.pointerId);if(mode==="draw"){checkpoint();ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.strokeStyle=color.value;ctx.lineWidth=Math.max(3,canvas.width/250);ctx.lineCap="round";}};
 canvas.onpointermove=e=>{if(start&&mode==="draw"){const p=point(e);ctx.lineTo(p.x,p.y);ctx.stroke();}};
 canvas.onpointercancel=()=>{start=null;};
 canvas.onpointerup=async e=>{if(!start)return;const p=point(e),x=Math.min(start.x,p.x),y=Math.min(start.y,p.y),w=Math.abs(start.x-p.x)+1,h=Math.abs(start.y-p.y)+1;start=null;if(mode==="draw")return;
 if(mode==="text"){const value=await window.zunkoTextDialog("Annotation text","");if(value&&canvas.isConnected&&!busy){checkpoint();ctx.fillStyle=color.value;ctx.font=Math.max(18,canvas.width/35)+"px sans-serif";ctx.fillText(value.slice(0,500),p.x,p.y);}return;}
 if(mode==="crop"){const r=Number(ratio.value),cw=r?Math.min(w,Math.floor(h*r)):w,ch=r?Math.min(h,Math.floor(w/r)):h;if(cw<2||ch<2)return;checkpoint();restore(ctx.getImageData(x,y,cw,ch));}
 if(mode==="rectangle"||mode==="ellipse"){checkpoint();ctx.strokeStyle=color.value;ctx.lineWidth=Math.max(3,canvas.width/250);if(mode==="rectangle")ctx.strokeRect(x,y,w,h);else{ctx.beginPath();ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);ctx.stroke();}}
 if(mode==="heal"){if(w<2||h<2)return;const sx=x>=w?x-w:x+w+w<=canvas.width?x+w:-1;if(sx<0)return;checkpoint();const patch=ctx.getImageData(sx,y,w,h),target=ctx.getImageData(x,y,w,h);for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){const a=Math.min(1,Math.min(xx+1,yy+1,w-xx,h-yy)/Math.max(1,Math.min(w,h)*.15)),i=(yy*w+xx)*4;for(let c=0;c<4;c++)target.data[i+c]=target.data[i+c]*(1-a)+patch.data[i+c]*a;}ctx.putImageData(target,x,y);status.textContent="Adjacent texture copied; use Undo if needed."; }
 if(mode==="pixelate"){checkpoint();const scale=Math.max(4,Math.round(Math.min(w,h)/18)),small=document.createElement("canvas");small.width=Math.max(1,Math.ceil(w/scale));small.height=Math.max(1,Math.ceil(h/scale));const sc=small.getContext("2d");sc.imageSmoothingEnabled=true;sc.drawImage(canvas,x,y,w,h,0,0,small.width,small.height);ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(small,0,0,small.width,small.height,x,y,w,h);ctx.restore();redactionApplied=true;status.textContent="Pixelation applied to the selected area. Save as a flattened copy to permanently bake it in.";}
 if(mode==="blur"){checkpoint();const src=document.createElement("canvas");src.width=w;src.height=h;src.getContext("2d").drawImage(canvas,x,y,w,h,0,0,w,h);ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.filter="blur("+Math.max(12,Math.round(Math.min(w,h)/8))+"px)";ctx.drawImage(src,x,y);ctx.restore();}
 if(mode==="red-eye"){checkpoint();const data=ctx.getImageData(x,y,w,h);for(let i=0;i<data.data.length;i+=4){const d=data.data;if(d[i]>1.4*Math.max(d[i+1],d[i+2]))d[i]=Math.round((d[i+1]+d[i+2])/2);}ctx.putImageData(data,x,y);}
 if(mode==="background"){checkpoint();const data=snapshot(),d=data.data,at=(p.y*canvas.width+p.x)*4,r=d[at],g=d[at+1],b=d[at+2];for(let i=0;i<d.length;i+=4)if(Math.hypot(d[i]-r,d[i+1]-g,d[i+2]-b)<Number(tolerance.value))d[i+3]=0;ctx.putImageData(data,0,0);}
 };
 async function save(replace){if(canvas.style.filter){status.textContent="Apply or reset preview adjustments before saving.";return;}if(replace&&!confirm("Replace the current image with this edited version?"))return;busy=true;status.textContent="Saving…";try{const ext=file.name.split(".").pop().toLowerCase(),type=replace?({jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"}[ext]):"image/png";if(!type)throw Error("Save as copy for this image format.");const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,.94));if(!blob||blob.type!==type)throw Error("Image encoding failed.");if(blob.size>100*1024*1024)throw Error("Edited image exceeds 100 MiB.");const name=replace?file.name:file.name.replace(/\.[^.]+$/,"")+"-edited.png",q=new URLSearchParams({upload:crypto.randomUUID()});if(replace)q.set("replace",file.id);else if(file.folder_id)q.set("folder",file.folder_id);const headers={"Content-Type":"application/octet-stream"};if(!replace)headers["X-Zunko-File-Name"]=encodeURIComponent(name);await uploadBinary("/api/account/drive/upload?"+q,new File([blob],name,{type}),headers);if(redactionApplied)await post("record-redaction",{id:file.id});dirty=false;dialog.close();if(viewer.open)viewer.close();await load();$("operation").textContent="Edited photo saved.";}catch(e){status.textContent=e.message;}finally{busy=false;}}
 button("Save flattened redacted copy",()=>void save(false));button("Replace original",()=>void save(true));button("Saved editing history",()=>void restorePhotoVersion(file));
 const close=document.createElement("button");close.textContent="Close";close.onclick=()=>{if(!busy&&(!dirty||confirm("Discard unsaved edits?")))dialog.close();};tools.append(close);dialog.addEventListener("cancel",e=>{e.preventDefault();close.click();});dialog.onclose=()=>{canvas.width=canvas.height=1;undo=[];redo=[];original=null;dialog.remove();};dialog.showModal();status.textContent="Loading original…";
 (async()=>{try{const response=await fetch(endpoint("edit-image",file.id),{cache:"no-store"});if(!response.ok){const error=await response.json().catch(()=>null);throw Error(error?.error||"Original unavailable (HTTP "+response.status+").");}const source=await response.blob();if(source.size!==Number(file.bytes))throw Error("Original image size could not be verified.");const bitmap=await createImageBitmap(source);try{if(bitmap.width*bitmap.height>24000000)throw Error("Editor supports images up to 24 megapixels.");canvas.width=bitmap.width;canvas.height=bitmap.height;ctx.drawImage(bitmap,0,0);original=snapshot();ready=true;status.textContent="Original loaded and size verified — "+bitmap.width+" × "+bitmap.height+" pixels. Choose an editing tool.";}finally{bitmap.close();}}catch(e){status.textContent=e.message;}})();
}
async function restorePhotoVersion(file){const {dialog,form,status,submit,cancel}=photoActionDialog("Restore previous image");submit.remove();cancel.textContent="Close";form.append(status,cancel);dialog.showModal();try{const data=await request("versions",new URLSearchParams({id:file.id,page:1}));for(const version of data.versions.filter(v=>!v.current)){const b=document.createElement("button");b.type="button";b.textContent="Restore "+new Date(version.created_at).toLocaleString();b.onclick=async()=>{if(!confirm("Make this version current?"))return;b.disabled=true;try{await post("restore-version",{id:file.id,versionId:version.id,requestId:crypto.randomUUID()});dialog.close();await load();}catch(e){status.textContent=e.message;b.disabled=false;}};form.insertBefore(b,cancel);}status.textContent="Choose a retained version to restore.";}catch(e){status.textContent=e.message;}}
$("edit-photo").onclick=()=>openPhotoEditor(items[index]);

$("photo-smart-collection").onchange=()=>{page=1;void load();};
$("album").addEventListener("change",()=>{activeAlbumAccessToken="";page=1;void load();});
$("album-password").onclick=()=>run(async()=>{const id=album();const current=albumDetails[id]?.passwordProtected;const value=window.prompt(current?"Enter a new album password, or leave blank to remove protection.":"Set an album password (8–128 characters).");if(value===null)return;const result=await post("album-password",{id,password:value});activeAlbumAccessToken="";await refreshAlbums();$("operation").textContent=result.protected?"Album password protection enabled.":"Album password protection removed.";});

function matchesAdvancedPhoto(file){
 const a=photoAnalysis.get(file.id+":"+file.version_id),date=String(file.captured_at||file.updated_at||"").slice(0,10),from=$("photo-date-from").value,to=$("photo-date-to").value,camera=$("photo-camera-search").value.trim().toLowerCase(),width=Number($("photo-min-width").value),height=Number($("photo-min-height").value),quality=$("photo-quality-filter").value;
 if(from&&date<from||to&&date>to)return false;
 if(camera&&![file.camera?.camera_make,file.camera?.camera_model].filter(Boolean).join(" ").toLowerCase().includes(camera))return false;
 if(width&&(!a||a.width<width)||height&&(!a||a.height<height))return false;
 if(quality==="blur"&&(!a||a.sharpness>=80))return false;
 if(quality==="similar"&&(!a||![...photoAnalysis.entries()].some(([id,b])=>id!==file.id+":"+file.version_id&&hamming(a.hash,b.hash)<=6)))return false;
 return true;
}
function hamming(a,b){let n=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])n++;return n;}
async function analysePhoto(file){
 const response=await fetch(endpoint("edit-image",file.id),{cache:"no-store"});if(!response.ok)throw Error("Image unavailable.");
 const bitmap=await createImageBitmap(await response.blob());try{const c=document.createElement("canvas");c.width=c.height=64;const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0,64,64);const data=ctx.getImageData(0,0,64,64).data,g=[];let red=0,green=0,blue=0;for(let i=0;i<data.length;i+=4){red+=data[i];green+=data[i+1];blue+=data[i+2];g.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);}let sum=0,sq=0,n=0;for(let y=1;y<63;y++)for(let x=1;x<63;x++){const i=y*64+x,v=4*g[i]-g[i-1]-g[i+1]-g[i-64]-g[i+64];sum+=v;sq+=v*v;n++;}c.width=9;c.height=8;ctx.drawImage(bitmap,0,0,9,8);const small=ctx.getImageData(0,0,9,8).data;let hash="";for(let y=0;y<8;y++)for(let x=0;x<8;x++){const i=(y*9+x)*4,j=i+4;hash+=Number(small[i]+small[i+1]+small[i+2]>small[j]+small[j+1]+small[j+2]);}const a={width:bitmap.width,height:bitmap.height,sharpness:sq/n-(sum/n)**2,hash,description:(bitmap.width>bitmap.height?"Landscape":bitmap.width<bitmap.height?"Portrait":"Square")+" orientation · "+(red+green+blue<4096*3*90?"Dark":red+green+blue>4096*3*180?"Bright":"Mid-tone")+" image"};for(const key of photoAnalysis.keys())if(key.startsWith(file.id+":"))photoAnalysis.delete(key);photoAnalysis.set(file.id+":"+file.version_id,a);return a;}finally{bitmap.close();}
}
async function analysePhotoDialog(file){const {dialog,form,status,submit,cancel}=photoActionDialog("Image analysis");submit.remove();cancel.textContent="Close";form.append(status,cancel);dialog.showModal();status.textContent="Analysing locally…";try{const a=await analysePhoto(file);status.textContent=a.width+" × "+a.height+" pixels · "+a.description+" · Sharpness estimate "+Math.round(a.sharpness)+(a.sharpness<80?" (possibly blurry)":"");}catch(e){status.textContent=e.message;}}
$("photo-advanced-apply").onclick=()=>{page=1;void load();};
$("photo-analyse-page").onclick=()=>run(async()=>{const files=unfilteredPhotos.filter(f=>f.image_preview);let count=0,failed=0;for(const f of files){try{await analysePhoto(f);count++;}catch{failed++;}$("operation").textContent="Analysed "+count+" / "+files.length;}await load();if(failed)throw Error(count+" analysed; "+failed+" unavailable.");});

async function ensurePhotoFolderPath(path,root,cache){
 const parts=String(path||"").split("/").slice(0,-1);
 let parent=root||null;
 for(const raw of parts){
 const name=raw.normalize("NFC").trim();if(!name||name==="."||name==="..")throw Error("Invalid folder path.");
 const key=JSON.stringify([parent,name.toLowerCase()]);
 if(cache.has(key)){parent=cache.get(key);continue;}
 let found;for(let page=1;page<=100;page++){const q=new URLSearchParams({page});if(parent)q.set("folder",parent);const data=await request("folders",q);found=data.folders.find(f=>f.name.toLowerCase()===name.toLowerCase());if(found||!data.hasMore)break;}
 if(!found){const data=await post("create",{name,parentId:parent});found=data.folder;}
 parent=found.id;cache.set(key,parent);
 }
 return parent;
}
$("upload-folder").onchange=()=>{const input=$("upload-folder"),all=[...input.files],media=all.filter(f=>supportedMedia.test(f.name));input.value="";if(!media.length){$("operation").textContent="No supported photos or videos in this folder.";return;}if(all.length!==media.length)$("operation").textContent=(all.length-media.length)+" non-media files skipped.";void uploadFiles(media,true);};
$("organise-photo-folders").onclick=()=>run(async()=>{
 await folders();
 const {dialog,form,status,submit,cancel}=photoActionDialog("Organise Drive folders");
 submit.remove();cancel.textContent="Close";
 const select=document.createElement("select"),destination=document.createElement("select"),name=document.createElement("input");
 name.placeholder="Folder name";name.maxLength=120;name.setAttribute("aria-label","Folder name");
 function options(){const old=select.value;select.replaceChildren(new Option("Drive root",""));destination.replaceChildren(new Option("Drive root",""));for(const o of $("folder").options){if(o.value&&!o.disabled){select.add(new Option(o.text,o.value));destination.add(new Option(o.text,o.value));}}select.value=[...select.options].some(o=>o.value===old)?old:"";}
 options();select.value=$("folder").value;
 const label=(text,control)=>{const l=document.createElement("label");l.textContent=text;l.append(control);return l;};
 const actions=document.createElement("div");actions.className="photo-folder-actions";
 function action(text,fn){const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=async()=>{for(const c of actions.querySelectorAll("button"))c.disabled=true;try{await fn();await folders();options();status.textContent="Folder updated.";}catch(e){status.textContent=e.message;}finally{for(const c of actions.querySelectorAll("button"))c.disabled=false;}};actions.append(b);}
 action("New subfolder",async()=>{const data=await post("create",{name:name.value,parentId:select.value||null});name.value="";await folders();options();select.value=data.folder.id;});
 action("Rename",async()=>{if(!select.value)throw Error("Choose a folder.");await post("rename",{id:select.value,name:name.value});name.value="";});
 action("Move",async()=>{if(!select.value)throw Error("Choose a folder.");await post("move-folder",{id:select.value,parentId:destination.value||null});});
 action("Move folder to Trash",async()=>{if(!select.value)throw Error("Choose a folder.");if(!confirm("Move this folder and its contents to Trash?"))return;await post("delete-folder",{id:select.value,confirmed:true});$("folder").value="";page=1;await load();});
 action("Browse",async()=>{$("folder").value=select.value;page=1;dialog.close();await load();});
 form.append(label("Folder",select),label("New name",name),label("Move destination",destination),actions,status,cancel);dialog.showModal();
});

/* Memories, viewer tools and storage discovery. */
const discoveryBar=document.createElement("details");discoveryBar.className="photo-management-centre";const discoverySummary=document.createElement("summary");discoverySummary.textContent="Photo tools";discoveryBar.append(discoverySummary);$("gallery").before(discoveryBar);
const photoToolGroups={"Organise & edit":0,"Discover & explore":1,"Sharing":2,"Storage & support":3};
const photoToolInfo={
"Organise selected photos":["Organise & edit","M3 6h7l2 2h9v12H3z","Sort selected media into folders"],
"Folder appearance":["Organise & edit","M3 6h7l2 2h9v12H3z M8 14h8","Customise colours and thumbnails"],
"Batch photo editing":["Organise & edit","M4 16l-1 5 5-1L21 7l-5-5z","Apply edits and save copies"],
"Analysed library search":["Discover & explore","M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0","Search analysed image details"],
"Location memories":["Discover & explore","M12 22s8-8 8-13a8 8 0 1 0-16 0c0 5 8 13 8 13z M12 6v5","Explore geotagged photos"],
"Memories":["Discover & explore","M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2","Rediscover past photographs"],
"Share photos":["Sharing","M12 3v12m-5-7 5-5 5 5 M4 13v8h16v-8","Create secure download links"],
"Manage photo links":["Sharing","M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7","Review and revoke links"],
"Storage overview":["Storage & support","M3 4h18v16H3z M3 14h18 M7 17h1","Review media storage usage"],
"Photo help":["Storage & support","M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M9 9a3 3 0 1 1 3 3v2 M12 17h.01","Guidance and privacy tips"],
"Backup settings":["Storage & support","M7 18H5a4 4 0 0 1 0-8 7 7 0 0 1 13-2 5 5 0 0 1 1 10h-2 M12 21V11m-4 4 4-4 4 4","Manage backup preferences"],
"Photos plans":["Storage & support","M3 5h18v14H3z M3 10h18 M7 15h4","View plans and billing"],
"Restore folders":["Storage & support","M3 12a9 9 0 1 1 3 7 M3 4v8h8","Recover deleted folders"]};
const photoToolSections=new Map();for(const name of Object.keys(photoToolGroups)){const section=document.createElement("section");section.dataset.group=String(photoToolGroups[name]);const heading=document.createElement("h3");heading.textContent=name;const grid=document.createElement("div");grid.className="photo-tool-grid";section.append(heading,grid);discoveryBar.append(section);photoToolSections.set(name,grid);}
function discoveryButton(label,fn){const [group,path,description]=photoToolInfo[label]||["Storage & support","M4 6h16M4 12h16M4 18h16","Open photo tool"];const b=document.createElement("button");b.type="button";b.dataset.tool=label;b.className="photo-tool-card";const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");icon.setAttribute("viewBox","0 0 24 24");icon.setAttribute("aria-hidden","true");const p=document.createElementNS(icon.namespaceURI,"path");p.setAttribute("d",path);icon.append(p);const text=document.createElement("span"),title=document.createElement("strong"),detail=document.createElement("small");title.textContent=label;detail.textContent=description;text.append(title,detail);b.append(icon,text);b.onclick=()=>run(fn);photoToolSections.get(group).append(b);}
let discoveryPrevious=null;
function openDiscoveryCollection(files){if(!files.length)return;discoveryPrevious={items,index};items=files;index=0;show();viewer.showModal();}
async function discoveryFiles(){const all=[];for(let p=1;;p++){const data=await request("files",new URLSearchParams({view:"photos",kind:"all",page:p,sort:"newest"}));all.push(...data.files);if(!data.hasMore||!data.files.length)return {all,limited:false};}}

discoveryButton("Memories",async()=>{const {all,limited}=await discoveryFiles(),now=new Date(),date=f=>String(f.captured_at||f.updated_at||"").slice(0,10),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");const {dialog,form,status,submit,cancel}=photoActionDialog("Memories and discovery");submit.remove();cancel.textContent="Close";const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px";function group(label,files){if(!files.length)return;const b=document.createElement("button");b.type="button";b.style.cssText="display:grid;gap:6px;text-align:left;overflow:hidden";const cover=files.find(f=>f.image_preview);if(cover){const img=document.createElement("img");img.src=endpoint("preview",cover.id);img.alt="";img.loading="lazy";img.style.cssText="width:100%;height:100px;object-fit:cover;border-radius:6px";b.append(img);}const text=document.createElement("span");text.textContent=label+" · "+files.length;b.append(text);b.onclick=()=>{dialog.close();openDiscoveryCollection(files);};grid.append(b);}
group("On this day",all.filter(f=>date(f).slice(5)===today.slice(5)&&date(f).slice(0,4)<today.slice(0,4)));group("This month",all.filter(f=>date(f).slice(0,7)===today.slice(0,7)));group("This year",all.filter(f=>date(f).slice(0,4)===today.slice(0,4)));group("Favourite memories",all.filter(f=>f.starred));group("Holiday memories (filename)",all.filter(f=>/holiday|vacation|christmas|travel|easter|halloween|birthday/i.test(f.name)));
const years=new Map(),days=new Map();for(const f of all){const d=date(f);if(!/^\d{4}-\d{2}-\d{2}$/.test(d))continue;const y=d.slice(0,4);if(!years.has(y))years.set(y,[]);years.get(y).push(f);if(!days.has(d))days.set(d,[]);days.get(d).push(f);}for(const [year,files] of [...years].sort((a,b)=>b[0].localeCompare(a[0])))group(year+" recap",files);for(const [day,files] of [...days].filter(x=>x[1].length>=5).slice(0,20))group("Event · "+day,files);
const recommended=all.filter(f=>f.image_preview).sort((a,b)=>Number(Boolean(b.starred))-Number(Boolean(a.starred))||Number(photoAnalysis.get(b.id+":"+b.version_id)?.sharpness||0)-Number(photoAnalysis.get(a.id+":"+a.version_id)?.sharpness||0));group("Recommended photographs",recommended.slice(0,30));const seen=new Set(),diverse=[];for(const f of recommended){const d=date(f),key=d.slice(0,7);if(!seen.has(key)){seen.add(key);diverse.push(f);}}group("Rediscover past months",diverse.slice(0,30));const pairs=[];const analysed=all.filter(f=>f.image_preview&&photoAnalysis.has(f.id+":"+f.version_id));for(const f of analysed.slice(0,500)){const a=photoAnalysis.get(f.id+":"+f.version_id);const match=analysed.find(g=>g.id!==f.id&&date(g).slice(0,4)<date(f).slice(0,4)&&hamming(a.hash,photoAnalysis.get(g.id+":"+g.version_id).hash)<=6);if(match&&!pairs.some(p=>p.id===match.id||p.id===f.id)){pairs.push(match,f);if(pairs.length>=20)break;}}group("Similar photographs across years (visual estimate)",pairs);
const compare=document.createElement("button");compare.type="button";compare.textContent="Then and now";compare.onclick=()=>{const images=all.filter(f=>f.image_preview&&date(f));const old=images.slice().sort((a,b)=>date(a).localeCompare(date(b)))[0],recent=images.slice().sort((a,b)=>date(b).localeCompare(date(a)))[0];if(!old||!recent||old.id===recent.id){status.textContent="Two dated photographs are required.";return;}const panel=document.createElement("div");panel.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:8px";for(const f of [old,recent]){const cell=document.createElement("div"),img=document.createElement("img"),label=document.createElement("p");img.src=endpoint("preview",f.id);img.alt=f.name;img.style.cssText="width:100%;height:180px;object-fit:contain";label.textContent=date(f)+" · "+f.name;cell.append(img,label);panel.append(cell);}grid.replaceChildren(panel);status.textContent="Oldest and newest dated photos; not a matched subject.";};const custom=document.createElement("button");custom.type="button";custom.textContent="Choose comparison photos";custom.onclick=()=>{const photos=all.filter(f=>f.image_preview),panel=document.createElement("div");panel.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:8px";for(let i=0;i<2;i++){const cell=document.createElement("div"),select=document.createElement("select"),img=document.createElement("img");select.setAttribute("aria-label",i?"Now photo":"Then photo");for(const f of photos)select.add(new Option(date(f)+" · "+f.name,f.id));select.selectedIndex=i?0:Math.max(0,photos.length-1);img.style.cssText="width:100%;height:200px;object-fit:contain";const update=()=>{if(select.value)img.src=endpoint("preview",select.value);img.alt=select.selectedOptions[0]?.text||"";};select.onchange=update;update();cell.append(select,img);panel.append(cell);}grid.replaceChildren(panel);status.textContent="Choose two photographs of the same subject for a personal comparison.";};const play=document.createElement("button");play.type="button";play.textContent="Play recommended memories";play.disabled=!recommended.length;play.onclick=()=>{dialog.close();openDiscoveryCollection(recommended.slice(0,30));if(!slideTimer)slide.click();};form.append(compare,custom,play,grid,status,cancel);status.textContent=(limited?"First 100 pages only. ":"")+"Capture dates preferred; update dates used when unavailable.";dialog.showModal();});
discoveryButton("Storage overview",async()=>{const {all,limited}=await discoveryFiles();const {dialog,form,status,submit,cancel}=photoActionDialog("Photo storage overview");submit.remove();cancel.textContent="Close";const bytes=fs=>fs.reduce((n,f)=>n+Number(f.bytes||0),0),fmt=n=>(n/1048576).toFixed(1)+" MiB";for(const [label,fs] of [["All media",all],["Photos",all.filter(f=>f.image_preview)],["Videos",all.filter(f=>f.video_playable)],["Large files (over 100 MiB)",all.filter(f=>Number(f.bytes)>104857600)],["Screenshots",all.filter(f=>/screenshot|screen shot/i.test(f.name))]]){const p=document.createElement("p");p.textContent=label+": "+fs.length+" · "+fmt(bytes(fs));form.append(p);if(fs.length){const b=document.createElement("button");b.type="button";b.textContent="Review "+label.toLowerCase();b.onclick=()=>{dialog.close();openDiscoveryCollection(fs);};form.append(b);}}status.textContent=limited?"First 100 pages only.":"Current media sizes, excluding historical versions.";form.append(status,cancel);dialog.showModal();});
const viewerTools=document.createElement("div");viewerTools.className="photo-viewer-tools";$("position").before(viewerTools);$("media").parentElement.append($("back"),$("forward"));viewerTools.append($("download"),$("viewer-share"));let zoom=1,panX=0,panY=0,rotation=0,drag=null,slideTimer=null;
function viewerButton(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;viewerTools.append(b);return b;}
function applyZoom(){const img=$("media").querySelector("img");if(img){img.style.transform="translate("+panX+"px,"+panY+"px) scale("+zoom+") rotate("+rotation+"deg)";$("viewer-zoom-value").textContent=Math.round(zoom*100)+"%";img.style.transition=drag?"none":"transform .15s";img.style.cursor=zoom>1?"grab":"default";}}
const zoomValue=document.createElement("span");zoomValue.id="viewer-zoom-value";zoomValue.textContent="100%";viewerTools.append(zoomValue);viewerButton("Zoom +",()=>{zoom=Math.min(5,zoom+.25);applyZoom();});viewerButton("Zoom −",()=>{zoom=Math.max(1,zoom-.25);if(zoom===1)panX=panY=0;applyZoom();});viewerButton("Fit",()=>{zoom=1;rotation=0;panX=panY=0;applyZoom();});viewerButton("Rotate left",()=>{rotation-=90;applyZoom();});viewerButton("Rotate right",()=>{rotation+=90;applyZoom();});viewerButton("Full screen",()=>{if(document.fullscreenElement)void document.exitFullscreen();else if(viewer.requestFullscreen)void viewer.requestFullscreen().catch(e=>$("viewer-status").textContent=e.message);});
$("media").style.overflow="hidden";$("media").addEventListener("pointerdown",e=>{if(zoom<=1||e.target.tagName!=="IMG")return;e.preventDefault();drag={x:e.clientX-panX,y:e.clientY-panY};$("media").setPointerCapture(e.pointerId);});$("media").addEventListener("pointermove",e=>{if(!drag)return;panX=e.clientX-drag.x;panY=e.clientY-drag.y;applyZoom();});for(const event of ["pointerup","pointercancel"])$("media").addEventListener(event,()=>{drag=null;});
const speed=document.createElement("select");speed.setAttribute("aria-label","Slideshow interval");for(const n of [2,3,5,10,15])speed.add(new Option(n+" seconds",String(n)));speed.value="5";viewerTools.append(speed);const slide=viewerButton("Slideshow",()=>{if(slideTimer){stopSlide();return;}slide.textContent="Stop slideshow";slideTimer=setInterval(()=>{if(!viewer.open||index>=items.length-1){stopSlide();return;}step(1);},Number(speed.value)*1000);});function stopSlide(){clearInterval(slideTimer);slideTimer=null;slide.textContent="Slideshow";}speed.onchange=()=>{if(slideTimer){stopSlide();slide.click();}};viewer.addEventListener("close",()=>{stopSlide();if(document.fullscreenElement===viewer)void document.exitFullscreen();});
const filmstrip=document.createElement("div");filmstrip.style.cssText="display:flex;gap:6px;overflow:auto;max-width:100%;padding:6px";filmstrip.className="viewer-filmstrip";$("media").parentElement.after(filmstrip);
const observer=new MutationObserver(()=>{zoom=1;rotation=0;panX=panY=0;zoomValue.textContent="100%";filmstrip.replaceChildren();if(!viewer.open)return;for(let i=Math.max(0,index-8);i<Math.min(items.length,index+9);i++){const f=items[i],b=document.createElement("button");b.type="button";b.title=f.name;b.setAttribute("aria-current",String(i===index));if(f.image_preview){const img=document.createElement("img");img.src=endpoint("preview",f.id);img.alt=f.name;img.loading="lazy";img.style.cssText="width:64px;height:48px;object-fit:cover";b.append(img);}else b.textContent="Video";b.onclick=()=>{index=i;show();};filmstrip.append(b);}const v=$("media").querySelector("video");if(v){v.playbackRate=Number(videoSpeed.value);const key=photoStorageKey("video-position:"+items[index].id);v.addEventListener("loadedmetadata",()=>{const t=Number(localStorage.getItem(key));if(t>0&&t<v.duration-2)v.currentTime=t;});v.addEventListener("timeupdate",()=>{try{localStorage.setItem(key,String(v.currentTime));}catch{}});}});observer.observe($("media"),{childList:true});
const videoSpeed=document.createElement("select");videoSpeed.setAttribute("aria-label","Video playback speed");for(const n of [.25,.5,1,1.25,1.5,2])videoSpeed.add(new Option(n+"×",String(n)));videoSpeed.value="1";videoSpeed.onchange=()=>{const v=$("media").querySelector("video");if(v)v.playbackRate=Number(videoSpeed.value);};viewerTools.append(videoSpeed);
viewerButton("Rotate video preview",()=>{const v=$("media").querySelector("video");if(v){const n=(Number(v.dataset.rotation||0)+90)%360;v.dataset.rotation=n;v.style.transform="rotate("+n+"deg)";}});

discoveryButton("Share photos",async()=>{const files=selectedPhotos();if(!files.length)throw Error("Select photos to share first.");const {dialog,form,status,submit,cancel}=photoActionDialog("Share selected media");const hours=document.createElement("input");hours.type="number";hours.min="1";hours.max="720";hours.value="24";hours.required=true;const password=document.createElement("input");password.type="password";password.minLength=8;password.maxLength=128;password.autocomplete="new-password";const limit=document.createElement("input");limit.type="number";limit.min="1";limit.max="100000";for(const [label,input] of [["Expiry in hours",hours],["Optional password",password],["Optional download limit",limit]]){const l=document.createElement("label");l.textContent=label;l.append(input);form.append(l);}const note=document.createElement("p");note.textContent="Creates individual download links. Replaces existing links for selected files. Anyone with the link and password (if set) can download.";form.append(note);const results=document.createElement("div");form.append(results,status,submit,cancel);submit.textContent="Create links";form.onsubmit=async e=>{e.preventDefault();if(!confirm("Create or replace sharing links for "+files.length+" files?"))return;submit.disabled=true;let count=0;results.replaceChildren();for(const f of files){const p=document.createElement("p");try{const data=await post("share",{id:f.id,hours:Number(hours.value),password:password.value,downloadLimit:limit.value?Number(limit.value):null});const a=document.createElement("a");a.href=data.url;a.textContent=f.name;a.target="_blank";a.rel="noopener noreferrer";p.append(a);const b=document.createElement("button");b.type="button";b.textContent="Copy link";b.onclick=()=>navigator.clipboard.writeText(data.url).catch(()=>prompt("Copy link",data.url));p.append(b);count++;}catch(err){p.textContent=f.name+": "+err.message;}results.append(p);}status.textContent=count+" of "+files.length+" links created.";submit.disabled=false;};dialog.showModal();});
discoveryButton("Manage photo links",async()=>{const {dialog,form,status,submit,cancel}=photoActionDialog("Active sharing links");submit.remove();cancel.textContent="Close";const list=document.createElement("div");form.append(list,status,cancel);let p=1;async function refresh(){const data=await request("shared-links",new URLSearchParams({page:p}));list.replaceChildren();for(const f of data.links.filter(f=>supportedMedia.test(f.name))){const row=document.createElement("p");row.textContent=f.name+" · "+new Date(f.expires_at).toLocaleString()+" · Downloads: "+f.download_count+" ";const b=document.createElement("button");b.type="button";b.textContent="Revoke";b.onclick=async()=>{if(!confirm("Revoke this link?"))return;try{await post("revoke-share",{id:f.id});await refresh();}catch(e){status.textContent=e.message;}};row.append(b);list.append(row);}for(const [label,delta,disabled] of [["Previous",-1,p===1],["Next",1,!data.hasMore]]){const b=document.createElement("button");b.type="button";b.textContent=label;b.disabled=disabled;b.onclick=()=>{p+=delta;void refresh().catch(e=>status.textContent=e.message);};list.append(b);}}await refresh();dialog.showModal();});
viewerButton("Export without metadata",()=>run(async()=>{const f=items[index];if(!f?.image_preview)throw Error("Choose a photo.");const response=await fetch(endpoint("edit-image",f.id),{cache:"no-store"});if(!response.ok)throw Error("Original unavailable.");const bitmap=await createImageBitmap(await response.blob());try{if(bitmap.width*bitmap.height>24000000)throw Error("Image exceeds 24 MP.");const c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;c.getContext("2d").drawImage(bitmap,0,0);const blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));if(!blob)throw Error("Export failed.");const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=f.name.replace(/\.[^.]+$/,"")+"-private.png";a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);$("viewer-status").textContent="New PNG exported without original EXIF/GPS metadata. Original unchanged.";}finally{bitmap.close();}}));
discoveryButton("Photo help",async()=>{const {dialog,form,submit,cancel}=photoActionDialog("Photos help");submit.remove();cancel.textContent="Close";for(const t of ["Uploads: select files or folders. Keep this page open until uploads finish.","Sharing: select media and choose Share photos. Manage or revoke links from Manage photo links.","Privacy: export a new PNG without original EXIF/GPS metadata before sharing. Originals are unchanged.","Editing: save a copy to preserve the original. Previous versions may be retained when replacing files.","Storage: review large files and screenshots using Storage overview."]){const p=document.createElement("p");p.textContent=t;form.append(p);}form.append(cancel);dialog.showModal();});

/* Upload safety: do not silently abandon active photo transfers. */
window.addEventListener("beforeunload",e=>{if(uploading){e.preventDefault();e.returnValue="";}});
discoveryButton("Backup settings",async()=>{const {dialog,form,status,submit,cancel}=photoActionDialog("Photo backup settings");const key=photoStorageKey("photo-backup-settings");const previous=readLocalPhoto(key,{});const wifi=document.createElement("input");wifi.type="checkbox";wifi.checked=!!previous.wifi;const l=document.createElement("label");l.append(wifi,document.createTextNode(" Prefer Wi-Fi for manual backups"));form.append(l);const note=document.createElement("p");note.textContent="Preference stored on this device. Browser uploads preserve original quality; automatic background backup is not yet available.";form.append(note,status,submit,cancel);form.onsubmit=e=>{e.preventDefault();saveLocalPhoto(key,{wifi:wifi.checked});dialog.close();};dialog.showModal();});
$("gallery").addEventListener("error",e=>{if(e.target.tagName==="IMG"){e.target.alt="Preview unavailable";e.target.dataset.broken="true";}},true);

discoveryButton("Photos plans",async()=>{const plan=await request("photos-entitlements",new URLSearchParams());const {dialog,form,status,submit,cancel}=photoActionDialog("Zunko Photos plans");submit.remove();cancel.textContent="Close";for(const [name,features] of [["Standard — included",["Photo browsing and storage","Basic editing","Albums and smart albums","Basic sharing"]],["Premium",["Advanced editing","AI background and object removal","Photo restoration","Intelligent search","Bulk conversion","Storage optimisation"]]]){const h=document.createElement("h3");h.textContent=name;form.append(h);for(const feature of features){const p=document.createElement("p");p.textContent=feature;form.append(p);}}status.textContent="Current plan: "+plan.plan+". Some Premium features are planned, not released.";const billingButton=(label,fn)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};form.append(b);};for(const price of plan.prices??[]){if(price.available&&plan.plan!=="premium")billingButton("Upgrade — £"+(price.amount/100).toFixed(2)+" / "+price.period,async()=>{const result=await post("photos-checkout",{period:price.period});location.assign(result.url);});}billingButton("Manage, change or cancel subscription",async()=>{const result=await post("photos-portal",{});location.assign(result.url);});billingButton("Billing history",async()=>{const result=await post("photos-history",{});const list=document.createElement("div");for(const i of result.invoices){const p=document.createElement("p");p.textContent=new Date(i.created*1000).toLocaleDateString()+" · "+new Intl.NumberFormat(undefined,{style:"currency",currency:i.currency.toUpperCase()}).format(i.amountPaid/100)+" · "+i.status;if(i.pdf&&i.pdf.startsWith("https://")){const a=document.createElement("a");a.href=i.pdf;a.textContent=" Invoice PDF";a.target="_blank";a.rel="noopener noreferrer";p.append(a);}list.append(p);}if(!result.invoices.length)list.textContent="No invoices.";form.append(list);});if(!plan.checkoutAvailable)status.textContent+=" Checkout is not enabled.";form.append(status,cancel);dialog.showModal();});

discoveryButton("Restore folders",async()=>{const {folders:entries}=await request("photo-folder-trash",new URLSearchParams());const {dialog,form,status,submit,cancel}=photoActionDialog("Restore deleted folders");submit.remove();cancel.textContent="Close";for(const f of entries){const b=document.createElement("button");b.type="button";b.textContent="Restore "+f.name;b.onclick=async()=>{b.disabled=true;try{await post("restore-photo-folder",{id:f.id});b.remove();await folders();await load();status.textContent="Folder restored.";}catch(e){status.textContent=e.message;b.disabled=false;}};form.append(b);}form.append(status,cancel);dialog.showModal();});
discoveryButton("Organise selected photos",async()=>{const files=selectedPhotos();if(!files.length)throw Error("Select media first.");const {dialog,form,status,submit,cancel}=photoActionDialog("Automatic organisation");const mode=document.createElement("select");for(const [v,l] of [["year","Year"],["month","Year / month"],["type","Photos / Videos"]])mode.add(new Option(l,v));form.append(mode,status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();if(!confirm("Move selected media into automatically named folders?"))return;submit.disabled=true;let count=0;try{const cache=new Map();for(const f of files){const date=String(f.captured_at||f.updated_at||"").slice(0,10),year=/^\d{4}-\d{2}-\d{2}$/.test(date)?date.slice(0,4):"Unknown date",path=mode.value==="type"?(f.video_playable?"Videos":"Photos"):mode.value==="month"&&year!=="Unknown date"?year+"/"+date.slice(5,7):year;const parent=await ensurePhotoFolderPath(path+"/file","",cache);await post("move-files",{ids:[f.id],parentId:parent});count++;}dialog.close();await folders();await load();}catch(e){status.textContent=count+" moved. "+e.message;}finally{submit.disabled=false;}};dialog.showModal();});
discoveryButton("Folder appearance",async()=>{const data=await request("photo-folder-details",new URLSearchParams());const {dialog,form,status,submit,cancel}=photoActionDialog("Folder colours and thumbnails");const select=document.createElement("select"),colour=document.createElement("select"),thumb=document.createElement("select"),preview=document.createElement("img");preview.style.cssText="max-width:160px;max-height:100px;object-fit:contain";for(const o of $("folder").options)if(o.value&&!o.disabled)select.add(new Option(o.text,o.value));for(const c of ["blue","green","orange","red","grey"])colour.add(new Option(c,c));thumb.add(new Option("No thumbnail",""));for(const f of items.filter(f=>f.image_preview))thumb.add(new Option(f.name,f.id));function update(){const d=data.folders.find(f=>f.folder_id===select.value);colour.value=d?.colour||"blue";if(d?.thumbnail_id&&![...thumb.options].some(o=>o.value===d.thumbnail_id))thumb.add(new Option("Saved thumbnail",d.thumbnail_id));thumb.value=d?.thumbnail_id||"";draw();}function draw(){preview.hidden=!thumb.value;if(thumb.value)preview.src=endpoint("preview",thumb.value);preview.style.border="4px solid "+colour.value;}select.onchange=update;colour.onchange=thumb.onchange=draw;update();for(const [label,control] of [["Folder",select],["Folder colour",colour],["Thumbnail",thumb]]){const field=document.createElement("label");field.textContent=label;field.append(control);form.append(field);}form.append(preview,status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();try{await post("photo-folder-details",{id:select.value,colour:colour.value,thumbnailId:thumb.value||null});dialog.close();await folders();}catch(e){status.textContent=e.message;}};dialog.showModal();});

discoveryButton("Batch photo editing",async()=>{const files=selectedPhotos().filter(f=>f.image_preview);if(!files.length)throw Error("Select photographs first.");const {dialog,form,status,submit,cancel}=photoActionDialog("Batch photo editing — save copies");const mode=document.createElement("select");for(const [v,l] of [["grayscale(1)","Black and white"],["contrast(1.12) saturate(1.08)","Enhance"],["sepia(.65)","Vintage"],["rotate","Rotate clockwise"]])mode.add(new Option(l,v));form.append(mode,status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();submit.disabled=cancel.disabled=true;let count=0;try{for(const f of files){status.textContent="Editing "+f.name;const res=await fetch(endpoint("edit-image",f.id),{cache:"no-store"});if(!res.ok)throw Error("Original unavailable.");const source=await res.blob();if(source.size!==Number(f.bytes))throw Error("Original size mismatch.");const bitmap=await createImageBitmap(source);const c=document.createElement("canvas");try{if(bitmap.width*bitmap.height>24000000)throw Error("Image exceeds 24 MP.");const rotate=mode.value==="rotate";c.width=rotate?bitmap.height:bitmap.width;c.height=rotate?bitmap.width:bitmap.height;const ctx=c.getContext("2d");if(rotate){ctx.translate(c.width,0);ctx.rotate(Math.PI/2);}else ctx.filter=mode.value;ctx.drawImage(bitmap,0,0);const blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));if(!blob)throw Error("Encoding failed.");const name=f.name.replace(/\.[^.]+$/,"")+"-batch.png",file=new File([blob],name,{type:"image/png"}),id=crypto.randomUUID();if(file.size>8*1024*1024)await uploadResumable(file,id,f.folder_id||null,()=>{});else{const q=new URLSearchParams({upload:id});if(f.folder_id)q.set("folder",f.folder_id);await uploadBinary("/api/account/drive/upload?"+q,file,{"Content-Type":"application/octet-stream","X-Zunko-File-Name":encodeURIComponent(name)});}count++;}finally{bitmap.close();c.width=c.height=1;}}dialog.close();await load();$("operation").textContent=count+" edited copies saved.";}catch(e){status.textContent=count+" saved. "+e.message;}finally{submit.disabled=cancel.disabled=false;}};dialog.showModal();});

async function openSharedAlbum(m){const {dialog,form,status,submit,cancel}=photoActionDialog("Shared album");submit.remove();cancel.textContent="Close";const gallery=document.createElement("div");gallery.style.cssText="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px";const q=new URLSearchParams({owner:m.owner_id,album:m.album_id});let page=1;const previous=document.createElement("button"),next=document.createElement("button"),activity=document.createElement("button");for(const b of [previous,next,activity])b.type="button";previous.textContent="Previous";next.textContent="Next";activity.textContent="Activity history";async function refresh(){q.set("page",String(page));let data;try{data=await request("shared-album",q);}catch(error){if(!String(error.message).toLowerCase().includes("password"))throw error;const password=window.prompt("This shared album is password protected. Enter its password.");if(password===null)throw error;const grant=await post("album-access",{owner:m.owner_id,id:m.album_id,password});q.set("accessToken",grant.accessToken);data=await request("shared-album",q);}status.textContent=data.name+" · "+data.role;gallery.replaceChildren();for(const f of data.files){const tile=document.createElement("div"),video=/\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name),media=document.createElement(video?"video":"img");media.style.cssText="width:100%;height:120px;object-fit:contain";const url="/api/account/drive/shared-album-media?"+new URLSearchParams({owner:m.owner_id,album:m.album_id,id:f.id,kind:video?"video":"image",...(q.has("accessToken")?{accessToken:q.get("accessToken")}:{})});if(video){media.controls=true;media.preload="none";}else{media.loading="lazy";media.alt=f.name;}media.src=url;const label=document.createElement("p");label.textContent=f.name;tile.append(media,label);gallery.append(tile);}previous.disabled=page===1;next.disabled=!data.hasMore;}previous.onclick=()=>{page--;void refresh().catch(e=>status.textContent=e.message);};next.onclick=()=>{page++;void refresh().catch(e=>status.textContent=e.message);};activity.onclick=async()=>{try{const data=await request("shared-album-activity",q);const log=document.createElement("div");for(const a of data.activity){const p=document.createElement("p");p.textContent=new Date(a.created_at).toLocaleString()+" · "+a.action;log.append(p);}gallery.replaceChildren(log);}catch(e){status.textContent=e.message;}};form.append(status,gallery,previous,next,activity,cancel);await refresh();dialog.showModal();}

discoveryButton("Analysed library search",async()=>{const {dialog,form,status,submit,cancel}=photoActionDialog("Search analysed library");const query=document.createElement("input");query.placeholder="e.g. dark landscape, blurry, screenshot";const results=document.createElement("div");const scan=document.createElement("button");scan.type="button";scan.textContent="Analyse library";let library=[];let stopped=false;dialog.addEventListener("close",()=>{stopped=true;});scan.onclick=async()=>{scan.disabled=true;try{const data=await discoveryFiles();library=data.all;let done=0,failed=0;for(const f of library.filter(f=>f.image_preview)){if(stopped)break;try{if(!photoAnalysis.has(f.id+":"+f.version_id))await analysePhoto(f);done++;}catch{failed++;}status.textContent=done+" analysed, "+failed+" unavailable"+(data.limited?" (library scan capped)":"");} }catch(e){status.textContent=e.message;}finally{scan.disabled=false;}};form.append(query,scan,results,status,submit,cancel);submit.textContent="Search";form.onsubmit=async e=>{e.preventDefault();try{if(!library.length)library=(await discoveryFiles()).all;const terms=query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);const found=library.filter(f=>{const a=photoAnalysis.get(f.id+":"+f.version_id);const words=[f.name,a?.description,a?.sharpness<80?"blurry":"",a?.width>=3840?"high resolution":"",...(photoTags[f.id]||[])].join(" ").toLowerCase();return terms.every(t=>words.includes(t));});results.replaceChildren();for(const f of found.slice(0,100)){const row=document.createElement("div"),label=document.createElement("span");label.textContent=f.name;row.append(label);if(f.image_preview){const img=document.createElement("img");img.src=endpoint("preview",f.id);img.loading="lazy";img.alt=f.name;img.style.cssText="width:80px;height:60px;object-fit:contain";row.prepend(img);}results.append(row);}status.textContent=found.length+" matches (first 100 shown). Keyword matching, not semantic AI.";}catch(e){status.textContent=e.message;}};dialog.showModal();});

discoveryButton("Location memories",async()=>{const {all}=await discoveryFiles(),{dialog,form,status,submit,cancel}=photoActionDialog("Private photo location map");submit.remove();cancel.textContent="Close";const located=all.filter(f=>Number.isFinite(f.camera?.latitude)&&Number.isFinite(f.camera?.longitude));const groups=new Map();for(const f of located){const lat=Math.round(f.camera.latitude*2)/2,lon=Math.round(f.camera.longitude*2)/2,key=lat+","+lon;if(!groups.has(key))groups.set(key,{lat,lon,files:[]});groups.get(key).files.push(f);}const map=document.createElement("div");map.style.cssText="position:relative;aspect-ratio:2/1;background:#e6f0fa;border:1px solid #7894b2;overflow:hidden;border-radius:8px";map.setAttribute("aria-label","World coordinate plot, longitude horizontal and latitude vertical");for(let i=1;i<12;i++){const line=document.createElement("div");line.style.cssText="position:absolute;left:"+i/12*100+"%;height:100%;border-left:1px solid #b7c9dc";map.append(line);}for(let i=1;i<6;i++){const line=document.createElement("div");line.style.cssText="position:absolute;top:"+i/6*100+"%;width:100%;border-top:1px solid #b7c9dc";map.append(line);}const list=document.createElement("div");for(const g of groups.values()){const open=()=>{dialog.close();openDiscoveryCollection(g.files);};const pin=document.createElement("button");pin.type="button";pin.textContent=String(g.files.length);pin.title=g.lat+"°, "+g.lon+"°";pin.style.cssText="position:absolute;left:"+((g.lon+180)/360*100)+"%;top:"+((90-g.lat)/180*100)+"%;transform:translate(-50%,-50%);border-radius:50%;background:#2455ce;color:white;padding:4px 7px";pin.onclick=open;map.append(pin);const b=document.createElement("button");b.type="button";b.textContent=g.lat+"°, "+g.lon+"° · "+g.files.length+" photos";b.onclick=open;list.append(b);}status.textContent=located.length+" geotagged photos in "+groups.size+" approximate areas. Coordinate grid only; no external map requests. Use Scan library to extract existing JPEG metadata.";form.append(map,list,status,cancel);dialog.showModal();});

const photoNav=$("photos-navigation");
photoNav.className="photo-dedicated-nav";
photoNav.setAttribute("aria-label","My Photos navigation");
const photoOptions=document.createElement("div");
photoOptions.className="workspace-mobile-menu-options";
function navAction(label,path,action){
 const b=document.createElement(path?"a":"button");
 if(path)b.href=path;else{b.type="button";b.onclick=()=>{action();updatePhotoNav();};}
 b.dataset.section=label;
 b.textContent=label;
 photoOptions.append(b);
 return b;
}
function navSection(label){
 const heading=document.createElement("div");
 heading.className="secondary-nav-label";
 heading.textContent=label;
 photoOptions.append(heading);
}
function discoveryAction(label){const b=[...discoveryBar.querySelectorAll("button")].find(x=>x.dataset.tool===label);if(b)b.click();else $("operation").textContent="This tool is currently unavailable.";}
const photoTitle=document.createElement("h2");
photoTitle.textContent="My Photos";
const photoMenuToggle=document.createElement("button");photoMenuToggle.type="button";photoMenuToggle.className="workspace-mobile-menu-toggle";photoMenuToggle.textContent="Photos menu ▾";photoMenuToggle.setAttribute("aria-expanded","false");photoMenuToggle.setAttribute("aria-controls","photos-menu-options");photoOptions.id="photos-menu-options";photoMenuToggle.dataset.menuLabel="Photos";photoNav.replaceChildren(photoTitle,photoMenuToggle,photoOptions);
navSection("Your workspace");
navAction("My Drive","/drive");
navAction("Music","/drive?view=music");
navAction("My Videos","/drive?view=videos");
navSection("Photos");
navAction("Photos","/photos");
navAction("Photo Management",null,showPhotoManagement);
navAction("Albums",null,()=>{$("album-cards").scrollIntoView({block:"start"});$("album").focus();});
navAction("Library",null,()=>{$("library-settings").closest("details").open=true;$("library-settings").click();});
navAction("Sharing",null,()=>discoveryAction("Manage photo links"));
navAction("Memories",null,()=>discoveryAction("Memories"));
navAction("Places",null,()=>discoveryAction("Location memories"));
navAction("Favourites",null,()=>{$("favorites").click();});
navAction("Recent",null,()=>{$("photo-local-filter").value=$("photo-local-filter").value==="recent"?"":"recent";$("photo-local-filter").dispatchEvent(new Event("change"));});
navAction("Recycle Bin","/photos?view=trash");
navAction("Photo editor",null,()=>{const f=selectedPhotos().find(f=>f.image_preview);if(f)openPhotoEditor(f);else $("operation").textContent="Select a photograph to edit.";});
navAction("Storage",null,()=>discoveryAction("Storage overview"));
navAction("Backup preferences",null,()=>discoveryAction("Backup settings"));
navAction("Settings",null,()=>{$("library-settings").click();});
navAction("Plans",null,()=>discoveryAction("Photos plans"));
function updatePhotoNav(){const active=managementPageActive?"Photo Management":trashView?"Recycle Bin":$("favorites").checked?"Favourites":$("photo-local-filter").value==="recent"?"Recent":$("album").value?"Albums":"Photos";for(const b of photoNav.querySelectorAll("[data-section]")){if(b.dataset.section===active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}}
for(const id of ["favorites","photo-local-filter","album"])$(id).addEventListener("change",updatePhotoNav);
updatePhotoNav();

const requestedSection=new URLSearchParams(location.search).get("section")||null;
$("quick-new-album").onclick=()=>{if(trashView){location.assign("/photos?section=Albums");return;}$("new-album").click();};
$("viewer-share").onclick=()=>run(async()=>{const f=items[index];if(!f)return;const {dialog,form,status,submit,cancel}=photoActionDialog("Share "+f.name);const note=document.createElement("p");note.textContent="Creating a link replaces the existing link. Anyone with the link and password (if set) can download this file.";const hours=document.createElement("input"),password=document.createElement("input"),limit=document.createElement("input");hours.type="number";hours.min="1";hours.max="720";hours.value="24";hours.required=true;password.type="password";password.minLength=8;password.maxLength=128;limit.type="number";limit.min="1";limit.max="100000";for(const [name,control] of [["Expiry in hours",hours],["Optional password",password],["Optional download limit",limit]]){const label=document.createElement("label");label.textContent=name;label.append(control);form.append(label);}submit.textContent="Create link";form.append(note,status,submit,cancel);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const data=await post("share",{id:f.id,hours:Number(hours.value),password:password.value,downloadLimit:limit.value?Number(limit.value):null});const input=document.createElement("input");input.readOnly=true;input.value=data.url||data.link?.url||"";if(!input.value){status.textContent="Link created. Open Sharing to manage it.";return;}form.insertBefore(input,status);input.select();status.textContent="Copy the link to share it.";}catch(e){status.textContent=e.message;}finally{submit.disabled=false;}};dialog.showModal();});
for(const d of document.querySelectorAll(".photo-controls details")){d.addEventListener("toggle",()=>{if(d.open)for(const other of document.querySelectorAll(".photo-controls details[open]"))if(other!==d)other.open=false;});}
document.addEventListener("pointerdown",e=>{for(const d of document.querySelectorAll(".photo-controls details[open]"))if(!d.contains(e.target))d.open=false;});

const quickFilters=document.createElement("div");quickFilters.className="photo-quick-filters";for(const [label,id] of [["Media type","kind"],["Sort","sort"]]){const source=$(id),wrap=document.createElement("label"),select=source.cloneNode(true);select.removeAttribute("id");wrap.textContent=label;select.value=source.value;select.onchange=()=>{source.value=select.value;source.dispatchEvent(new Event("change"));};source.addEventListener("change",()=>{select.value=source.value;});wrap.append(select);quickFilters.append(wrap);}
const dateButton=document.createElement("button");dateButton.type="button";dateButton.className="photo-chip";dateButton.innerHTML='<svg class="photo-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg> Date';dateButton.onclick=()=>{const panel=document.querySelector(".photo-advanced-search");panel.open=true;$("photo-date-from").focus();};const placesButton=document.createElement("button");placesButton.type="button";placesButton.className="photo-chip";placesButton.innerHTML='<svg class="photo-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.2"/></svg> Places';placesButton.onclick=()=>discoveryAction("Location memories");quickFilters.append(dateButton,placesButton);document.querySelector(".photo-controls").append(quickFilters);

$("album").addEventListener("change",()=>{for(const c of $("album-cards").querySelectorAll("[data-album-id]"))c.setAttribute("aria-pressed",String(c.dataset.albumId===$("album").value));});

/* Inline, non-destructive preview editing; export a full-resolution copy. */
const quickPanel=document.createElement("section");quickPanel.className="quick-photo-edit";quickPanel.hidden=true;viewer.querySelector(".viewer-stage").after(quickPanel);
const quickToggle=document.createElement("button");quickToggle.type="button";quickToggle.textContent="Crop & adjust";quickToggle.setAttribute("aria-expanded","false");viewer.querySelector(".viewer-actions").prepend(quickToggle);
const quickFields={};for(const [name,min,max,value] of [["Brightness",50,150,100],["Contrast",50,150,100],["Saturation",0,200,100],["Crop left",0,45,0],["Crop right",0,45,0],["Crop top",0,45,0],["Crop bottom",0,45,0]]){const label=document.createElement("label"),input=document.createElement("input");input.type="range";input.min=min;input.max=max;input.value=value;label.textContent=name;label.append(input);quickPanel.append(label);quickFields[name]=input;input.oninput=paintQuickEdit;}
function quickFilter(){return ["Brightness","Contrast","Saturation"].map((k,i)=>["brightness","contrast","saturate"][i]+"("+quickFields[k].value+"%)").join(" ");}
function paintQuickEdit(){const img=$("media").querySelector("img");if(!img)return;img.style.filter=quickFilter();img.style.clipPath="inset("+["Crop top","Crop right","Crop bottom","Crop left"].map(k=>quickFields[k].value+"%").join(" ")+")";}
function resetQuickEdit(){if(typeof quickPanel==="undefined")return;quickPanel.hidden=true;quickToggle.setAttribute("aria-expanded","false");for(const [k,v] of Object.entries(quickFields))v.value=k.startsWith("Crop")?0:100;const img=$("media").querySelector("img");if(img){img.style.filter="";img.style.clipPath="";}}
quickToggle.onclick=()=>{if(!items[index]?.image_preview)return;quickPanel.hidden=!quickPanel.hidden;quickToggle.setAttribute("aria-expanded",String(!quickPanel.hidden));};
const quickReset=document.createElement("button");quickReset.type="button";quickReset.textContent="Reset";quickReset.onclick=()=>{resetQuickEdit();quickToggle.click();};quickPanel.append(quickReset);
const quickSave=document.createElement("button");quickSave.type="button";quickSave.textContent="Save edited copy";quickSave.onclick=async()=>{const file=items[index];if(!file?.image_preview)return;quickSave.disabled=true;try{const filter=quickFilter(),crop=["Crop left","Crop top","Crop right","Crop bottom"].map(k=>Number(quickFields[k].value)/100);const response=await fetch(endpoint("edit-image",file.id),{cache:"no-store"});if(!response.ok)throw Error("Original unavailable.");const bitmap=await createImageBitmap(await response.blob());try{if(bitmap.width*bitmap.height>24000000)throw Error("Image exceeds 24 MP.");const [l,t,r,b]=crop,x=Math.round(l*bitmap.width),y=Math.round(t*bitmap.height),w=Math.max(1,Math.round((1-l-r)*bitmap.width)),h=Math.max(1,Math.round((1-t-b)*bitmap.height));const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.filter=filter;ctx.drawImage(bitmap,x,y,w,h,0,0,w,h);const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));if(!blob||blob.size>100*1024*1024)throw Error("Unable to export image within 100 MiB.");const name=file.name.replace(/\.[^.]+$/,"")+"-edited.png",q=new URLSearchParams({upload:crypto.randomUUID()});if(file.folder_id)q.set("folder",file.folder_id);await uploadBinary("/api/account/drive/upload?"+q,new File([blob],name,{type:"image/png"}),{"Content-Type":"application/octet-stream","X-Zunko-File-Name":encodeURIComponent(name)});$("viewer-status").textContent="Edited copy saved. Original unchanged.";refreshAfterViewer=true;}finally{bitmap.close();}}catch(e){$("viewer-status").textContent=e.message;}finally{quickSave.disabled=false;}};quickPanel.append(quickSave);
viewer.addEventListener("close",resetQuickEdit);


const navItems=new Map([...photoOptions.querySelectorAll("[data-section]")].map(b=>[b.dataset.section,b]));

const pane=$("library-pane"),filters=document.createElement("aside"),galleryPanel=document.createElement("section");filters.className="photo-filter-panel";galleryPanel.className="photo-gallery-panel";const h=document.createElement("h2");h.textContent="Filters";filters.append(h);const controls=document.querySelector(".photo-controls");filters.append(controls);const local=$("photo-local-filter").parentElement;filters.append(local);
if(mobilePhotos.matches){
 const details=document.createElement("details");
 const summary=document.createElement("summary");
 summary.textContent="Filters and tools";
 details.append(summary,controls,local);
 filters.replaceChildren(details);
}
const gh=document.createElement("h2");gh.textContent="All Photos";galleryPanel.append(gh);for(const n of [...pane.children])if(n!==filters&&n!==galleryPanel)galleryPanel.append(n);pane.append(filters,galleryPanel);

const photoManagementPage=document.createElement("section");
photoManagementPage.className="photo-management-page";photoManagementPage.hidden=true;
photoManagementPage.setAttribute("aria-labelledby","photo-management-heading");
const managementIntro=document.createElement("div");managementIntro.className="photo-management-intro";
const managementHeading=document.createElement("h2");managementHeading.id="photo-management-heading";managementHeading.textContent="Manage your photo library";
const managementDescription=document.createElement("p");managementDescription.textContent="Organise folders and albums, edit photographs, manage metadata and control your Photos library.";
managementIntro.append(managementHeading,managementDescription);
const managementActions=document.createElement("div");managementActions.className="photo-management-actions";
function photoManagementAction(title,description,action){const button=document.createElement("button");button.type="button";button.className="photo-management-action";const strong=document.createElement("strong"),small=document.createElement("small");strong.textContent=title;small.textContent=description;button.append(strong,small);button.addEventListener("click",action);managementActions.append(button);return button;}
photoManagementAction("Organise folders","Create, rename, move and remove Drive folders",()=>$("organise-photo-folders").click());
photoManagementAction("Create an album","Create a new photo album",()=>$("new-album").click());
photoManagementAction("Manage albums","Change album settings, rename albums and set covers",()=>$("album-organise").click());
photoManagementAction("Edit a photograph","Choose an image and open the full photo editor",()=>{
 const photos=items.filter(file=>file.image_preview);
 if(!photos.length){$("operation").textContent="No photographs are loaded. Return to Photos and open the library first.";return;}
 const {dialog,form,status,submit,cancel}=photoActionDialog("Choose a photograph to edit");
 const select=document.createElement("select");select.setAttribute("aria-label","Photograph");
 for(const file of photos)select.add(new Option(file.name,file.id));
 submit.textContent="Open editor";form.append(select,status,submit,cancel);
 form.onsubmit=event=>{event.preventDefault();const file=photos.find(item=>item.id===select.value);if(!file)return;dialog.close();openPhotoEditor(file);};
 dialog.showModal();
});
photoManagementAction("Batch organise","Move, copy, rename, download or remove selected photos",()=>discoveryAction("Organise selected photos"));
photoManagementAction("Scan photo metadata","Read JPEG metadata and update your library",()=>$("scan-library").click());
photoManagementAction("Library settings","Manage photo library preferences",()=>$("library-settings").click());
photoManagementAction("Album password and privacy","Manage album protection and privacy activity",()=>$("album-password").click());
photoManagementPage.append(managementIntro,managementActions);
const manageDropdown=document.querySelector(".photo-controls .manage-body")?.closest("details");
if(manageDropdown){manageDropdown.open=false;photoManagementPage.append(manageDropdown);}
discoveryBar.removeAttribute("hidden");discoveryBar.open=true;discoveryBar.querySelector("summary")?.remove();photoManagementPage.append(discoveryBar);
$("quick-new-album").hidden=true;$("organise-photo-folders").hidden=true;
pane.parentElement.append(photoManagementPage);
function showPhotoManagement(){
 managementPageActive=true;const url=new URL(location.href);url.searchParams.set("section","management");history.pushState(null,"",url);
 $("library-pane").hidden=true;$("trash-pane").hidden=true;photoManagementPage.hidden=false;
 document.querySelector(".photo-identity h1").textContent="Photo Management";
 document.querySelector(".photo-identity p").textContent="Organise, edit and manage your photo library.";
 document.querySelector(".photo-heading-actions").hidden=true;updatePhotoNav();photoManagementPage.scrollIntoView({block:"start"});
}
window.addEventListener("popstate",()=>{
 const isManagement=new URLSearchParams(location.search).get("section")==="management";
 if(isManagement&&!managementPageActive){managementPageActive=true;$("library-pane").hidden=true;$("trash-pane").hidden=true;photoManagementPage.hidden=false;document.querySelector(".photo-identity h1").textContent="Photo Management";document.querySelector(".photo-identity p").textContent="Organise, edit and manage your photo library.";document.querySelector(".photo-heading-actions").hidden=true;updatePhotoNav();}
 else if(!isManagement&&managementPageActive){managementPageActive=false;photoManagementPage.hidden=true;$("library-pane").hidden=false;document.querySelector(".photo-identity h1").textContent="My Photos";document.querySelector(".photo-identity p").textContent="Your memories, organised in one place.";document.querySelector(".photo-heading-actions").hidden=false;updatePhotoNav();}
});
if(managementPageActive){$("library-pane").hidden=true;photoManagementPage.hidden=false;document.querySelector(".photo-identity h1").textContent="Photo Management";document.querySelector(".photo-identity p").textContent="Organise, edit and manage your photo library.";document.querySelector(".photo-heading-actions").hidden=true;}

document.querySelector(".photo-views").hidden=true;document.querySelector(".photo-identity h1").textContent="My Photos";
updatePhotoNav();if(requestedSection&&!trashView&&requestedSection!=="management"){const b=[...photoNav.querySelectorAll("[data-section]")].find(b=>b.dataset.section===requestedSection);if(b)b.click();const url=new URL(location.href);url.searchParams.delete("section");history.replaceState(null,"",url);}
$("privacy-history").onclick=()=>run(async()=>{const data=await request("privacy-activity",new URLSearchParams());const dialog=document.createElement("dialog"),heading=document.createElement("h2"),list=document.createElement("ol"),close=document.createElement("button");heading.textContent="Privacy activity history";for(const item of data.activity){const row=document.createElement("li"),date=document.createElement("time");date.dateTime=item.created_at;date.textContent=new Date(item.created_at).toLocaleString();row.append(date,document.createTextNode(" · "+String(item.event).replaceAll("."," ").replaceAll("_"," ")));list.append(row);}if(!data.activity.length){const empty=document.createElement("p");empty.textContent="No privacy events recorded yet.";dialog.append(empty);}close.textContent="Close";close.onclick=()=>dialog.close();dialog.append(heading,list,close);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();});

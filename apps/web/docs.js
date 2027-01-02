import {setOfflineScope,offlineScope,pinDocument,offlineDocument,offlineDocuments,removeOfflineDocument,offlineAccounts,syncOfflineDocuments,rememberOfflineAccount,rememberedOfflineAccount,createOfflineDocument,saveOfflineDocument} from "/office-offline.js";
import {draftStore,recoveryPayload,persistentDraftsEnabled,setPersistentDrafts,setDraftAccount} from "/office-recovery.js";
import {parseCSV} from "/sheet-csv.js";
import {documentPDF} from "/office-pdf.js";
import {importCSV, exportCSV} from "/office-csv.js";
import {importPowerpoint, powerpointPackage} from "/office-powerpoint.js";
import {downloadOfficeFile, encodeOfficeFile, previewOfficeDocument, readOfficeFile} from "/office-files.js";
import {officeDialog, organiseOffice} from "/office-ui.js";
import {mountSlides} from "/slides.js";
import {mountSheets} from "/sheets.js";
import {cleanHTML, mountWriter} from "/writer.js";

// An address naming a document (or asking for a new one) is a full-screen editor tab.
const startQuery=new URLSearchParams(location.search);
const editorTab=/^\/office\/(writer|sheets|slides)$/.test(location.pathname)&&["id","new","source","template"].some(k=>startQuery.has(k));
if(editorTab)document.body.classList.add("office-app");
// Desktop shell blocks new windows, so it stays in the same one.
function openTab(url){const tab=window.zunkoOfficeDesktop?null:window.open(url,"_blank");if(tab)tab.opener=null;else location.assign(url);}
const editorURL=(kind,query)=>"/office/"+kind+"?"+new URLSearchParams(query);
const $=id=>document.getElementById(id);const names={writer:"Writer",sheets:"Sheets",slides:"Slides"},icons={writer:"▤",sheets:"▦",slides:"▣"};let tab="recent",page=1,seq=0,view="grid",moving=null,folder=null;try{view=localStorage.getItem("office-view")==="list"?"list":"grid";}catch{}const route=location.pathname.split("/")[2];if(names[route]){$("kind").value=route;$("heading").textContent="Zunko "+names[route];}async function api(action,body,q=""){if(action==="save"&&offlineScope()){const identity=await api("entitlements");if(identity.accountId!==offlineScope())throw Error("Account changed. Reload before saving.");}const res=await fetch("/api/account/office/"+action+q,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});if(res.status===401){location.href="/account?"+new URLSearchParams({next:location.pathname+location.search});throw Error("Sign in required");}const data=await res.json();if(!res.ok)throw Error(data.error||"Request failed");if(action==="save"&&offlineScope()){try{const cached=await offlineDocument(body.id);if(cached&&!syncing)await pinDocument({...cached,...data.document,access_role:"owner"});}catch{}}return data;}async function run(fn){try{$("status").textContent="";await fn();}catch(e){$("status").textContent=e.message;}}function button(label,fn){const b=document.createElement("button");b.textContent=label;b.onclick=()=>run(fn);return b;}function updateView(){ $("files").className=view==="grid"?"grid-files":"";for(const v of ["grid","list"])$(v).setAttribute("aria-pressed",String(v===view));observeThumbnails();}let thumbnailObserver;function observeThumbnails(){thumbnailObserver?.disconnect();if(view!=="grid"||tab==="trash"||!("IntersectionObserver" in window))return;const queue=[];let active=0;const generation=seq;function pump(){while(active<3&&queue.length){const tile=queue.shift();if(!tile.isConnected||generation!==seq)continue;active++;api("open",null,"?id="+encodeURIComponent(tile.dataset.documentId)).then(({document:d})=>{if(!tile.isConnected||generation!==seq)return;const paper=tile.firstElementChild;paper.replaceChildren();paper.classList.add("content-thumbnail");if(d.kind==="writer"){const parsed=new DOMParser().parseFromString(d.content.html??"","text/html");for(const n of parsed.querySelectorAll("script,style"))n.remove();paper.textContent=(parsed.body.textContent??"").trim().slice(0,220)||"Blank document";}else if(d.kind==="sheets"){const sheet=d.content.sheets?.[0];const table=document.createElement("table");for(let r=1;r<=5;r++){const row=table.insertRow();for(const col of ["A","B","C","D"])row.insertCell().textContent=String(sheet?.cells?.[col+r]??"").slice(0,12);}paper.append(table);}else{const slide=d.content.slides?.[0];paper.textContent=(slide?.elements??[]).filter(x=>x.type==="text").map(x=>x.text).join(" ").slice(0,120)||slide?.title||"Blank presentation";}}).catch(()=>{}).finally(()=>{active--;pump();});}}thumbnailObserver=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){thumbnailObserver.unobserve(e.target);queue.push(e.target);}pump();},{rootMargin:"100px"});for(const tile of document.querySelectorAll(".file-icon[data-document-id]"))thumbnailObserver.observe(tile);}async function load(){if(!navigator.onLine){await showOfflineLibrary();return;}const n=++seq,q=new URLSearchParams({trash:String(tab==="trash"),starred:String(tab==="starred"),kind:$("kind").value,q:$("search").value,page:String(page)});const data=await api(tab==="shared"?"shared":"list",null,"?"+q);
const documents = tab === "shared"
  ? data.documents.filter(doc =>
      (!q.get("kind") || doc.kind === q.get("kind")) &&
      doc.title.toLowerCase().includes(q.get("q").trim().toLowerCase()))
  : data.documents;if(n!==seq)return;$("files").replaceChildren();for(const d of documents){const row=document.createElement("article");row.className="file";row.dataset.kind=d.kind;const icon=document.createElement("span");icon.className="file-icon";icon.dataset.documentId=d.id;icon.setAttribute("aria-hidden","true");const paper=document.createElement("span");paper.className="office-thumbnail-paper";paper.innerHTML=({"writer":"<svg class=\"office-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14 2H5v20h14V7z M14 2v6h5 M8 12h8 M8 16h8\"/></svg>","sheets":"<svg class=\"office-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 3h16v18H4z M4 9h16M4 15h16M10 9v12\"/></svg>","slides":"<svg class=\"office-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 3h18v14H3z M12 17v4m-4 0h8 M7 12l4-4 3 3 3-2\"/></svg>"})[d.kind]||"";icon.append(paper);const openButton=button("",()=>openDocument(d.id,d.kind));openButton.className="file-open";const title=document.createElement("strong");title.textContent=d.title;const meta=document.createElement("small");meta.textContent=names[d.kind]+" · "+new Date(d.updated_at).toLocaleDateString();openButton.append(title,meta);openButton.disabled=!!d.deleted_at;const menu=document.createElement("details");menu.className="menu";const summary=document.createElement("summary");summary.innerHTML="<svg class=\"office-svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 12h1m6 0h1m6 0h1\"/></svg>";summary.title="Document actions";summary.setAttribute("aria-label","Actions for "+d.title);const actions=document.createElement("div");const act=(label,fn)=>button(label,async()=>{menu.open=false;await fn();});if(d.forms_response){actions.append(act("Preview responses",()=>openDocument(d.id,d.kind)),act("Make editable copy",async()=>{const {document}=await api("duplicate",{id:d.id});await load();openDocument(document.id,d.kind);}),act("Download Excel copy",async()=>{const {document}=await api("open",null,"?id="+encodeURIComponent(d.id));downloadOfficeCopy(document);}));}else if(d.access_role==="viewer"||d.access_role==="editor"){actions.append(act(d.access_role==="viewer"?"Preview":"Open",()=>openDocument(d.id,d.kind)));}else if(d.deleted_at)actions.append(act("Restore",async()=>{await api("restore",{id:d.id});await load();}));else actions.append(act("Keep offline",async()=>{if(!persistentDraftsEnabled())throw Error("Enable persistent recovery on a private device first.");const {document:full}=await api("open",null,"?id="+encodeURIComponent(d.id));await pinDocument(full);$("status").textContent="Saved for offline use."; }),act("Share",()=>share(d.id)),act("Preview",async()=>{const {document:doc}=await api("open",null,"?id="+encodeURIComponent(d.id));previewOfficeDocument(previewCopy(doc),cleanHTML);}),act("Download Microsoft Office copy",async()=>{const {document:doc}=await api("open",null,"?id="+encodeURIComponent(d.id));downloadOfficeCopy(doc);}),act("Save Office copy to Drive",()=>saveOfficeToDrive(d.id)),act(d.starred?"Remove favourite":"Add favourite",async()=>{await api("star",{id:d.id,starred:!d.starred});await load();}),act("Rename",async()=>{const title=await officeDialog("Document title",d.title);if(title){await api("rename",{id:d.id,title,revision:d.revision});await load();}}),...(d.kind==="sheets"?[act("Download CSV",async()=>{const {document:full}=await api("open",null,"?id="+encodeURIComponent(d.id));const sheets=full.content?.sheets??[];if(!sheets.length)throw Error("No sheets");const index=sheets.length===1?0:Number(prompt(sheets.map((s,i)=>(i+1)+". "+s.name).join("\n"),"1"))-1;if(!sheets[index])return;const url=URL.createObjectURL(new Blob(["\uFEFF",exportCSV(sheets[index])],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=d.title.replace(/[\\/:*?"<>|]/g,"_")+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);})]:[]),act("Download PDF (basic)",async()=>{const {document:full}=await api("open",null,"?id="+encodeURIComponent(d.id));if(!confirm("Basic PDF export may omit formatting, images and unsupported characters. Continue?"))return;const url=URL.createObjectURL(documentPDF(full.kind==="slides"?slidesForEditor(full):full));const a=document.createElement("a");a.href=url;a.download=d.title+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}),act("Version history",async()=>{const {revisions}=await api("history",null,"?id="+encodeURIComponent(d.id));const dialog=document.createElement("dialog");const h=document.createElement("h2");h.textContent="Version history";dialog.append(h);for(const v of revisions){dialog.append(button("Preview revision "+v.revision,async()=>{const {document:version}=await api("revision",null,"?"+new URLSearchParams({id:d.id,revision:String(v.revision)}));previewOfficeDocument(previewCopy(version),cleanHTML);}));dialog.append(button("Compare revision "+v.revision,async()=>{const [{document:old},{document:current}]=await Promise.all([api("revision",null,"?"+new URLSearchParams({id:d.id,revision:String(v.revision)})),api("open",null,"?id="+encodeURIComponent(d.id))]);const compare=document.createElement("dialog");compare.className="office-revision-compare";const heading=document.createElement("h2");heading.textContent="Revision comparison";const columns=document.createElement("div");for(const version of [old,current]){const section=document.createElement("section"),label=document.createElement("h3"),pre=document.createElement("pre");label.textContent="Revision "+version.revision+" — "+version.title;pre.textContent=version.kind==="writer"?new DOMParser().parseFromString(cleanHTML(version.content.html??""),"text/html").body.textContent:version.kind==="sheets"?(version.content.sheets??[]).map(sheet=>sheet.name+"\n"+Object.entries(sheet.cells??{}).map(([cell,value])=>cell+": "+value).join("\n")).join("\n\n"):(version.content.slides??[]).map((slide,i)=>"Slide "+(i+1)+"\n"+(slide.elements??[]).filter(e=>e.type==="text").map(e=>e.text).join("\n")).join("\n\n");section.append(label,pre);columns.append(section);}compare.append(heading,columns,button("Close",()=>compare.close()));compare.addEventListener("close",()=>compare.remove());document.body.append(compare);compare.showModal();}));dialog.append(button("Restore revision "+v.revision+" · "+new Date(v.created_at).toLocaleString(),async()=>{if(!await officeDialog("Restore this revision as a new version?","",true))return;await api("recover",{id:d.id,revision:d.revision,targetRevision:v.revision});dialog.close();await load();}));}dialog.append(button("Close",()=>dialog.close()));dialog.addEventListener("close",()=>dialog.remove());document.body.append(dialog);dialog.showModal();}),act("Duplicate",async()=>{await api("duplicate",{id:d.id});await load();}),act("Move to folder",async()=>{moving=d.id;folder=null;await browse();$("move-dialog").showModal();}),act("Trash",async()=>{if(await officeDialog("Move document to Trash?","",true)){await api("trash",{id:d.id});await load();}}));menu.append(summary,actions);const controls=document.createElement("div");controls.className="office-file-controls";const quick=(label,fn)=>{const b=button(label,fn);b.type="button";b.setAttribute("aria-label",label+" "+d.title);return b;};if(d.deleted_at){controls.append(quick("Restore",async()=>{await api("restore",{id:d.id});await load();}));}else if(d.forms_response||d.access_role==="viewer"){controls.append(quick("Preview",()=>openDocument(d.id,d.kind)));}else{controls.append(quick("Edit",()=>openDocument(d.id,d.kind)));if(d.access_role!=="editor"){controls.append(quick("Rename",async()=>{const title=await officeDialog("Document title",d.title);if(title){await api("rename",{id:d.id,title,revision:d.revision});await load();}}));const trash=quick("Delete",async()=>{if(await officeDialog("Move document to Trash?","",true)){await api("trash",{id:d.id});await load();}});trash.className="office-delete";controls.append(trash);}}controls.append(menu);row.append(icon,openButton,controls);$("files").append(row);}if(!documents.length){const empty=document.createElement("p");empty.className="office-empty";empty.textContent="No matching files. Create a document or import an existing file to get started."; $("files").append(empty);}updateView();$("page").textContent="Page "+page;$("previous").disabled=page===1;$("next").disabled=!data.hasMore;$("status").textContent=documents.length?"":"No files in this view.";}async function browse(){const q=new URLSearchParams();if(folder)q.set("folder",folder);const r=await fetch("/api/account/drive/folders?"+q);if(!r.ok)throw Error("Unable to load folders");const d=await r.json();$("folders").replaceChildren();$("folder-path").textContent=folder?"Selected folder":"Drive root";if(folder)$("folders").append(button("Back to root",async()=>{folder=null;await browse();}));for(const item of d.folders??[])$("folders").append(button(item.name,async()=>{folder=item.id;await browse();}));} $("choose-folder").onclick=()=>run(async()=>{await api("move",{id:moving,folder});$("move-dialog").close();await load();});$("cancel-move").onclick=()=>$("move-dialog").close();
async function share(id){const dialog=document.createElement("dialog"),heading=document.createElement("h2"),email=document.createElement("input"),role=document.createElement("select"),members=document.createElement("div"),status=document.createElement("p");heading.textContent="Share document";email.type="email";email.placeholder="Their OneDock account email";email.setAttribute("aria-label","Email address");const {document:shared}=await api("open",null,"?id="+encodeURIComponent(id));const link=location.origin+editorURL(shared.kind,{id});const mail=document.createElement("a");mail.className="office-share-mail";mail.hidden=true;const offerMail=(address,subject,body,label)=>{mail.href="mailto:"+encodeURIComponent(address)+"?"+new URLSearchParams({subject,body}).toString().replaceAll("+","%20");mail.textContent=label;mail.hidden=false;};for(const name of ["viewer","commenter","editor"]){const option=document.createElement("option");option.value=name;option.textContent=name;role.append(option);}role.setAttribute("aria-label","Permission");async function refresh(){const data=await api("members",null,"?id="+encodeURIComponent(id));members.replaceChildren();for(const m of data.members){const row=document.createElement("p");row.textContent=m.email+" · "+m.role+" ";row.append(button("Remove",async()=>{await api("unshare",{id,userId:m.user_id});await refresh();}));members.append(row);}}dialog.append(heading,email,role,button("Grant access",async()=>{const address=email.value.trim();mail.hidden=true;try{await api("share",{id,email:address,role:role.value});email.value="";status.textContent="Access granted to "+address+".";offerMail(address,"Shared with you: "+shared.title,"I shared a document with you on OneDock. Open it here: "+link,"Email them the link");await refresh();}catch(e){status.textContent=e.message;if(/registered user/i.test(e.message)){status.textContent=address+" has no OneDock account yet (or is your own). Invite them to register, then grant access.";offerMail(address,"Join me on OneDock","Create a OneDock account with this email address so I can share a document with you: "+location.origin+"/account?mode=register","Email an invitation to register");}}}),status,mail,members,button("Copy link",async()=>{await navigator.clipboard.writeText(link);status.textContent="Link copied. Only people you have added can open it.";}),button("Close",()=>dialog.close()));dialog.addEventListener("close",()=>dialog.remove());await refresh();document.body.append(dialog);dialog.showModal();}
let stopCollaboration=()=>{};let writer=null;let currentOfficeId=null;let currentTier="standard";let currentDocument=null;async function open(id){if(writer&&!await writer.close())return;stopCollaboration();writer=null;let d;const cached=offlineScope()?await offlineDocument(id):null;
if(cached&&(cached.offlineDirty||!navigator.onLine))d=cached;
else if(navigator.onLine)({document:d}=await api("open",null,"?id="+encodeURIComponent(id)));
else throw Error("This document is not available offline.");currentOfficeId=id;
if(d.access_role!=="viewer"){const store=draftStore(id),draft=store.read();if(draft&&(!navigator.onLine||d.localOnly||d.offlineDirty)){if(draft.revision!==d.revision)throw Error("Local revision conflict. Reconnect to resolve.");d={...d,title:draft.title,content:draft.content};}else if(draft){const payload=recoveryPayload(draft,d.revision);if(payload&&await officeDialog("Recover unsaved local edits from "+new Date(draft.updatedAt).toLocaleString()+"?","",true)){const result=await api("save",payload);d={...d,...result.document};store.clear();}else if(!payload){if(await officeDialog("A newer revision exists. Attempt a merge of non-overlapping changes?","",true)){const result=await api("save",{id,revision:draft.revision,title:draft.title,content:draft.content,merge:true});d={...d,...result.document};store.clear();}else{const blob=new Blob([JSON.stringify(draft,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="zunko-recovery-"+id+".json";if(await officeDialog("A newer server revision exists. Download your local recovery copy instead of overwriting it?","",true)){link.click();}setTimeout(()=>URL.revokeObjectURL(url),1000);return;}}else if(await officeDialog("Discard the unsaved local recovery copy?","",true)){store.clear();}else return;}}
d.officeTier=currentTier;
d.persistOffline=Boolean(cached && d.access_role==="owner");
const editorApi = async (action, body, query) => {
  if (action === "save" && d.persistOffline &&
      (!navigator.onLine || d.localOnly || (await offlineDocument(id))?.offlineDirty)) {
    return {document: await saveOfflineDocument(id, body.revision, body.title, body.content)};
  }
  return api(action, body, query);
};
d.readOnly=d.access_role==="viewer"||d.access_role==="commenter";
$("detail").hidden=false;$("library").hidden=true;$("title").textContent=d.title;$("writer-host").hidden=false;$("editor-placeholder").hidden=true;if(d.kind==="writer")writer=mountWriter($("writer-host"),d,editorApi);if(d.kind==="sheets")writer=mountSheets($("writer-host"),d,editorApi);if(d.kind==="slides")writer=mountSlides($("writer-host"),slidesForEditor(d),editorApi);organiseOffice($("writer-host"),d.kind,d.officeTier);stopCollaboration=mountCollaboration(d);setReadOnly(d);currentDocument=d;document.title=d.title+" – OneDock "+names[d.kind];$("app-share").hidden=d.access_role!=="owner";$("app-save").hidden=d.readOnly;document.body.classList.add("office-editing");history.replaceState(null,"","/office/"+d.kind+"?id="+d.id);}
function setReadOnly(d){const host=$("writer-host");host.classList.toggle("office-read-only",d.readOnly);for(const node of host.querySelectorAll(".writer-title,.writer-tools,.writer-page,.writer-page-header,.writer-page-footer,.sheet-formula,.sheet-grid,.slides-stage,.slides-inspector,.slides-notes"))node.inert=d.readOnly;const status=host.querySelector(".writer-status");if(d.readOnly&&status)status.textContent=d.access_role==="commenter"?"View and comment only":"View only";}
function openDocument(id,kind){openTab(editorURL(kind,{id}));}document.querySelectorAll("button[data-kind]").forEach(b=>b.onclick=()=>openTab(editorURL(b.dataset.kind,{new:"1"})));function reset(){page=1;run(load);}document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll("[data-tab]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));reset();});document.querySelector('[data-tab="recent"]').setAttribute("aria-pressed","true");let timer;$("search").oninput=()=>{clearTimeout(timer);timer=setTimeout(reset,250);};$("kind").onchange=reset;for(const v of ["grid","list"])$(v).onclick=()=>{view=v;try{localStorage.setItem("office-view",v);}catch{}updateView();};$("previous").onclick=()=>{if(page>1){page--;run(load);}};$("next").onclick=()=>{page++;run(load);};$("back").onclick=()=>run(async()=>{if(writer&&!await writer.close())return;stopCollaboration();writer=null;currentOfficeId=null;document.body.classList.remove("office-editing");$("detail").hidden=true;$("library").hidden=false;history.replaceState(null,"","/office");reset();});
const notificationButton=document.createElement("button");notificationButton.textContent="Notifications";notificationButton.onclick=()=>run(async()=>{const {notifications}=await api("notifications");const dialog=document.createElement("dialog"),heading=document.createElement("h2");heading.textContent="Office notifications";dialog.append(heading);if(!notifications.length){const empty=document.createElement("p");empty.textContent="No unread mentions.";dialog.append(empty);}for(const n of notifications){const item=document.createElement("article"),title=document.createElement("strong"),body=document.createElement("p");title.textContent=n.title+" · "+n.email;body.textContent=n.body;item.append(title,body,button("Open document",async()=>{dialog.close();openTab("/office/writer?"+new URLSearchParams({id:n.document_id}));}),button("Mark document mentions read",async()=>{await api("read-mentions",{id:n.document_id});dialog.close();void updateNotifications();}));dialog.append(item);}dialog.append(button("Close",()=>dialog.close()));dialog.addEventListener("close",()=>dialog.remove());document.body.append(dialog);dialog.showModal();});async function updateNotifications(){if(!navigator.onLine||document.hidden)return;try{const {notifications}=await api("notifications");notificationButton.textContent="Notifications ("+notifications.length+")";}catch{notificationButton.textContent="Notifications";}}document.querySelector("header nav")?.append(notificationButton);setInterval(updateNotifications,30000);void updateNotifications();

const workspaceButton=document.createElement("button");
workspaceButton.textContent="Workspaces";
workspaceButton.setAttribute("aria-label","Open shared workspaces");
workspaceButton.onclick=()=>run(async()=>{
 const dialog=document.createElement("dialog");dialog.className="office-workspaces-dialog";
 const heading=document.createElement("h2");heading.textContent="Shared workspaces";
 const status=document.createElement("p");status.setAttribute("role","status");
 const list=document.createElement("div");list.className="office-workspaces-list";
 const detail=document.createElement("section");detail.className="office-workspace-detail";
 const name=document.createElement("input");name.placeholder="New workspace name";name.maxLength=100;name.setAttribute("aria-label","New workspace name");
 const create=document.createElement("button");create.textContent="Create workspace";
 const close=document.createElement("button");close.textContent="Close";close.onclick=()=>dialog.close();
 async function load(){
  const {workspaces}=await api("workspaces");list.replaceChildren();
  if(!workspaces.length){const empty=document.createElement("p");empty.textContent="No workspaces yet. Create one to collect documents and invite collaborators.";list.append(empty);}
  for(const w of workspaces){const item=document.createElement("article"),openButton=document.createElement("button"),meta=document.createElement("small");
   openButton.textContent=w.name;meta.textContent=w.role+" · "+w.document_count+" documents · "+w.member_count+" members";
   openButton.onclick=()=>run(()=>showWorkspace(w.id));item.append(openButton,meta);list.append(item);}
 }
 async function showWorkspace(id){
  const data=await api("workspace",null,"?id="+encodeURIComponent(id));detail.replaceChildren();
  const title=document.createElement("h3");title.textContent=data.workspace.name+" · "+data.workspace.role;detail.append(title);
  const docsHeading=document.createElement("h4");docsHeading.textContent="Documents";detail.append(docsHeading);
  if(!data.documents.length){const empty=document.createElement("p");empty.textContent="No documents have been added yet.";detail.append(empty);}
  for(const d of data.documents){const openButton=document.createElement("button");openButton.textContent=d.title+" · "+names[d.kind];openButton.onclick=()=>{dialog.close();openDocument(d.id,d.kind);};detail.append(openButton);}
  if(data.workspace.role==="owner"&&currentOfficeId){const add=document.createElement("button");add.textContent="Add current document";add.onclick=()=>run(async()=>{await api("workspace-add-document",{id,documentId:currentOfficeId});await showWorkspace(id);});detail.append(add);}
  const membersHeading=document.createElement("h4");membersHeading.textContent="Members";detail.append(membersHeading);
  for(const m of data.members){const row=document.createElement("p");row.textContent=m.email+" · "+m.role;if(data.workspace.role==="owner"){const remove=document.createElement("button");remove.textContent="Remove";remove.onclick=()=>run(async()=>{await api("workspace-remove-member",{id,userId:m.user_id});await showWorkspace(id);});row.append(" ",remove);}detail.append(row);}
  if(data.workspace.role==="owner"){const email=document.createElement("input"),role=document.createElement("select"),invite=document.createElement("button");email.type="email";email.placeholder="Registered user's email";email.setAttribute("aria-label","Invite email");for(const v of ["viewer","editor"]){const o=document.createElement("option");o.value=v;o.textContent=v;role.append(o);}invite.textContent="Invite member";invite.onclick=()=>run(async()=>{await api("workspace-invite",{id,email:email.value,role:role.value});email.value="";await showWorkspace(id);});detail.append(email,role,invite);}
 }
 create.onclick=()=>run(async()=>{const value=name.value.trim();if(!value)return;await api("workspace-create",{name:value});name.value="";await load();});
 dialog.append(heading,name,create,list,detail,status,close);dialog.addEventListener("close",()=>dialog.remove());document.body.append(dialog);dialog.showModal();await load();
});
document.querySelector("header nav")?.append(workspaceButton);

const connection=document.createElement("span");connection.className="office-connection";connection.setAttribute("role","status");
function updateConnection(){connection.textContent=navigator.onLine?"Online":"Offline — edits stay on this device";connection.dataset.online=String(navigator.onLine);}
window.addEventListener("online",updateConnection);window.addEventListener("offline",updateConnection);updateConnection();
const recoverySettings=document.createElement("button");recoverySettings.textContent="Recovery settings";recoverySettings.onclick=()=>run(async()=>{const enabled=persistentDraftsEnabled();if(!await officeDialog(enabled?"Disable persistent recovery and remove saved persistent drafts?":"Keep unsaved drafts on this browser after closing it? Only enable on a private device. Drafts are not encrypted.","",true))return;if(enabled){const offline=await offlineDocuments();if(offline.some(doc=>doc.offlineDirty||draftStore(doc.id).read()))throw Error("Synchronise pending offline edits before disabling persistent recovery.");for(const doc of offline)await removeOfflineDocument(doc.id);}if(!setPersistentDrafts(!enabled))throw Error("Browser storage is unavailable.");if(!enabled&&offlineScope())rememberOfflineAccount();$("status").textContent=enabled?"Persistent recovery disabled.":"Persistent recovery enabled.";});
document.querySelector("header nav").append(connection,recoverySettings);
async function showOfflineLibrary(){if(writer){if(!await writer.close()){offlineFeedback("Save or close your current document before opening offline files.");return;}stopCollaboration();writer=null;currentOfficeId=null;}document.body.classList.remove("office-editing");$("detail").hidden=true;$("library").hidden=false;++seq;thumbnailObserver?.disconnect();$("files").textContent="Loading offline files…";const docs=await offlineDocuments();$("files").replaceChildren();for(const d of docs){const row=document.createElement("article");row.className="file";row.append(button(d.title,()=>open(d.id)),button("Remove offline copy",async()=>{if(draftStore(d.id).read()||d.offlineDirty)throw Error("Synchronise pending edits before removing this copy.");await removeOfflineDocument(d.id);await showOfflineLibrary();}));const draft=draftStore(d.id).read();if(draft){row.append(button("Export pending edits",()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=d.id+"-recovery.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}),button("Discard pending edits",async()=>{if(await officeDialog("Discard local edits? The server version will not be changed.","",true)){draftStore(d.id).clear();await showOfflineLibrary();}}));}$("files").append(row);}if(!docs.length)$("files").textContent="No documents saved for offline use. Enable Recovery settings, then choose Keep offline from a document’s ⋮ menu."; $("status").textContent="Offline library — "+docs.length+" saved documents";$("files").prepend(button("Back to all files",()=>load()));$("library").scrollIntoView({block:"start"});}
let syncing=false;
function offlineFeedback(message){$("status").textContent=message;const feedback=$("offline-feedback");if(feedback)feedback.textContent=message;}async function syncAll({background=false}={}){if(syncing){offlineFeedback("Synchronisation already running.");return;}if(!navigator.onLine){offlineFeedback("You are offline. Reconnect to synchronise.");return;}if(writer){offlineFeedback("Close your current document before synchronising offline files.");return;}syncing=true;if(!background)offlineFeedback("Synchronising offline files…");try{const e=await api("entitlements");if(e.accountId!==offlineScope())throw Error("Account changed. Reload before synchronising.");const results=await syncOfflineDocuments(api,draftStore);if(results.length||!background)offlineFeedback(results.length?results.map(x=>x.title+": "+x.state+(x.message?" — "+x.message:"")).join(" · "):"No pending offline edits. Your saved files are up to date.");}finally{syncing=false;}}
const offlineButton=button("Offline files",async()=>{try{await showOfflineLibrary();offlineFeedback($("status").textContent);}catch(e){offlineFeedback(e.message);}}),syncButton=button("Sync offline files",async()=>{try{await syncAll();}catch(e){offlineFeedback(e.message);}});const offlineStatus=document.createElement("span");offlineStatus.id="offline-feedback";offlineStatus.setAttribute("role","status");offlineStatus.setAttribute("aria-live","polite");document.querySelector("header nav").append(offlineStatus);
document.querySelector("header nav").append(offlineButton,syncButton);
window.addEventListener("online",()=>{if(!writer)void run(syncAll);});
if("serviceWorker" in navigator&&navigator.onLine)navigator.serviceWorker.register("/office-sw.js",{scope:"/office"}).catch(()=>{});

const officeFile = $("office-file");
const importFeedback=$("office-import-feedback");
officeFile.onchange = () => run(async () => {
  const file = officeFile.files[0];
  officeFile.value = "";
  if (!file) return;
  importFeedback.textContent="Reading "+file.name+"…";
  try {await previewImport(file);importFeedback.textContent="Review the preview and select Import a copy.";} catch(e){importFeedback.textContent="Import failed: "+e.message;throw e;}
  $("status").textContent="";
});

const dropZone=$("import-zone");
for(const event of ["dragenter","dragover"])dropZone.addEventListener(event,e=>{e.preventDefault();dropZone.classList.add("drag-active");});
dropZone.addEventListener("dragleave",e=>{if(!dropZone.contains(e.relatedTarget))dropZone.classList.remove("drag-active");});
dropZone.addEventListener("drop",e=>{e.preventDefault();dropZone.classList.remove("drag-active");const files=e.dataTransfer.files;if(files.length!==1){$("status").textContent="Choose one file at a time.";return;}void run(async()=>{$("status").textContent="Reading "+files[0].name+"…";await previewImport(files[0]);$("status").textContent="";});});
async function previewImport(file, converted = false) {
  if(!/\.(docx|xlsx|pptx|csv)$/i.test(file.name))throw Error("Choose a DOCX, XLSX, PPTX or CSV file.");$("status").textContent="Preparing preview for "+file.name+"…";const doc = /\.csv$/i.test(file.name)?await readCSVImport(file):await readImport(file);
  if (converted) doc.warnings = ["Converted from a legacy Office file. Review the preview before creating an editable copy. Your original stays in Drive.", ...(doc.warnings || [])];
  if (converted) doc.warnings = ["Converted on this PC. Review the preview before creating an editable copy. The original file stays where it is.", ...(doc.warnings || [])];
  previewOfficeDocument(previewCopy(doc), cleanHTML, () => importInTab(doc));
}

// The new Slides editor stores positioned elements. Convert older saved slides
// when opening or exporting them, without changing the saved document on read.
function slidesForEditor(doc) {
  const slides = (doc.content?.slides ?? []).map(slide => {
    if (Array.isArray(slide.elements) &&
        (slide.elements.length || !(slide.title || slide.body || slide.image || slide.objects?.length))) {
      return slide;
    }
    const navy = slide.theme === "navy";
    const background = navy ? "#172554" : slide.theme === "mint" ? "#dcfce7" : "#ffffff";
    const color = navy ? "#ffffff" : "#17253a";
    const elements = [];
    if (slide.title) elements.push({type: "text", text: slide.title, x: 48, y: 38, width: 864, height: 75, fontSize: 34, color});
    if (slide.body) elements.push({type: "text", text: slide.body, x: 48, y: 130, width: 864, height: slide.image ? 150 : 340, fontSize: 20, color});
    if (slide.image) elements.push({type: "image", src: slide.image, x: 290, y: 290, width: 380, height: 200});
    for (const item of slide.objects ?? []) {
      elements.push({
        type: item.kind === "text" ? "text" : item.kind === "circle" ? "ellipse" : "rect",
        text: item.text, x: Number(item.x) * 9.6, y: Number(item.y) * 5.4, width: 173, height: 65, color,
      });
    }
    return {...slide, background, elements};
  });
  return {...doc, content: {...doc.content, slides}};
}

function previewCopy(doc) {
  if (doc.kind !== "slides") return doc;
  const slides = (doc.content?.slides ?? []).map(slide => {
    if (!slide.elements?.length) return slide;
    const text = slide.elements.filter(item => item.type === "text").map(item => item.text).filter(Boolean);
    const image = slide.elements.find(item => item.type === "image" && item.src)?.src;
    return {...slide, title: text[0] ?? slide.title, body: text.slice(1).join("\n"), image};
  });
  return {...doc, content: {...doc.content, slides}};
}

function downloadOfficeCopy(doc) {
  if (doc.kind !== "slides") return downloadOfficeFile(doc, cleanHTML);
  const {slides, master} = slidesForEditor(doc).content;
  const url = URL.createObjectURL(powerpointPackage(slides, master));
  const link = document.createElement("a");
  link.href = url;
  link.download = doc.title.replace(/[\\/:*?"<>|]/g, "_") + ".pptx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let officeUploading = false;
const officeUploader = $("office-uploader");

function showOfficeUpload() {
  if (!officeUploader.open) officeUploader.showModal();
  $("show-office-upload").hidden = true;
}

function hideOfficeUpload() {
  $("show-office-upload").hidden = !officeUploading;
  officeUploader.close();
}

$("show-office-upload").onclick = showOfficeUpload;
$("hide-office-upload").onclick = hideOfficeUpload;
officeUploader.addEventListener("cancel", event => {
  event.preventDefault();
  hideOfficeUpload();
});

async function saveOfficeToDrive(id) {
  if (officeUploading) return;
  if (!navigator.onLine) throw Error("Reconnect to save a copy to Drive.");
  if (!await officeDialog("Save a Microsoft Office copy to My Drive?", "", true)) return;
  const {document: doc} = await api("open", null, "?" + new URLSearchParams({id}));
  const {blob, name} = encodeOfficeFile(doc.kind === "slides" ? slidesForEditor(doc) : doc, cleanHTML);
  await uploadOfficeOriginal(blob,name);
}
async function uploadOfficeOriginal(blob,name) {
  if(officeUploading)throw Error("An upload is already running.");
  if(!navigator.onLine)throw Error("Reconnect to upload files.");
  const {uploadBinary} = await import("/upload-transfer.js");
  const progress = percent => {
    $("office-upload-meter").value = percent;
    $("office-upload-percent").textContent = percent + "%";
  };
  officeUploading = true;
  $("office-upload-title").textContent = "Saving to Drive";
  $("hide-office-upload").textContent = "Hide";
  $("show-office-upload").textContent = "View upload progress";
  $("office-upload-count").textContent = "0 of 1 uploaded · 0%";
  $("office-upload-batch").value = 0;
  $("office-upload-current").hidden = false;
  $("office-upload-name").textContent = name;
  $("office-upload-stage").textContent = "Uploading";
  progress(0);
  showOfficeUpload();
  try {
    await uploadBinary("/api/account/drive/upload", blob, {
      "Content-Type": "application/octet-stream",
      "X-Zunko-File-Name": encodeURIComponent(name),
    }, {
      progress(loaded, total) {
        if (total) progress(Math.min(100, Math.floor(loaded / total * 100)));
      },
      saving() {
        progress(100);
        $("office-upload-stage").textContent = "Saving…";
      },
    });
    $("office-upload-title").textContent = "Upload complete";
    $("office-upload-count").textContent = "1 of 1 uploaded · 100%";
    $("office-upload-batch").value = 1;
    $("office-upload-current").hidden = true;
    $("status").textContent = "Saved " + name + " to My Drive.";
  } catch (error) {
    if (error.status === 401) location.href = "/account?" + new URLSearchParams({next: location.pathname + location.search});
    $("office-upload-title").textContent = "Upload failed";
    $("office-upload-stage").textContent = error.message || "Could not save the copy to Drive.";
    throw error;
  } finally {
    officeUploading = false;
    $("hide-office-upload").textContent = "Close";
    $("show-office-upload").textContent = "View upload results";
    $("show-office-upload").hidden = officeUploader.open;
  }
}

$("office-original-file").onchange=async()=>{const input=$("office-original-file"),file=input.files[0];input.value="";if(!file)return;importFeedback.textContent="Uploading "+file.name+" to Drive…";try{await uploadOfficeOriginal(file,file.name);importFeedback.textContent=$("office-upload-title").textContent==="Upload complete"?"Saved "+file.name+" to My Drive.":$("office-upload-stage").textContent;}catch(e){importFeedback.textContent="Upload failed: "+e.message;}};
async function readImport(file) {
  if (!/\.pptx$/i.test(file.name)) return readOfficeFile(file, cleanHTML);
  if (file.size > 5_000_000) throw Error("PowerPoint file exceeds 5 MB.");
  const content = await importPowerpoint(await file.arrayBuffer());
  const title = file.name.replace(/\.pptx$/i, "").trim().slice(0, 200) || "Imported presentation";
  return {kind: "slides", title, content,warnings:["PowerPoint animations, charts and unsupported layouts may differ from the original."]};
}

function bindDirectImport(buttonId, inputId, readFile) {
  const input = $(inputId);
  $(buttonId).onclick = () => input.click();
  input.onchange = () => run(async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    $("status").textContent="Reading "+file.name+"…";
    const doc = await readFile(file);
    $("status").textContent="";
    if (doc.warnings?.length) {
      previewOfficeDocument(previewCopy(doc), cleanHTML, () => importInTab(doc));
    } else {
      await createImportedFile(doc);
    }
  });
}

function importInTab(doc) {
  const tab = window.zunkoOfficeDesktop || !navigator.onLine ? null : window.open("about:blank", "_blank");
  if (tab) tab.opener = null;
  return run(async () => {
    try { await createImportedFile(doc, tab); } catch (error) { tab?.close(); throw error; }
  });
}

async function createImportedFile({kind, title, content}, tab) {
  if (new Blob([JSON.stringify(content)]).size > 262144) {
    throw Error("The imported content exceeds the 256 KiB document limit.");
  }
  if (!navigator.onLine) {
    if (!offlineScope() || !persistentDraftsEnabled()) {
      throw Error("Sign in on this device and enable persistent recovery before importing offline.");
    }
    const local = await createOfflineDocument({kind, title, content});
    await open(local.id);
    return;
  }
  const {document: imported} = await api("create", {kind, title, content});
  if (tab) { tab.location.replace(editorURL(kind, {id: imported.id})); await load(); }
  else await open(imported.id);
}

async function readCSVImport(file){
  if (file.size > 250000) throw Error("CSV exceeds 250 KB.");
  const title = file.name.replace(/\.csv$/i, "").trim().slice(0, 200) || "Imported spreadsheet";
  return {kind: "sheets", title, content: importCSV(await file.text())};
}
bindDirectImport("import-csv","csv-file",readCSVImport);
for (const [format, buttonId, inputId] of [
  ["docx", "import-word", "word-file"],
  ["xlsx", "import-excel", "excel-file"],
  ["pptx", "import-ppt", "ppt-file"],
]) {
  bindDirectImport(buttonId, inputId, file => {
    if (!file.name.toLowerCase().endsWith("." + format)) throw Error("Choose a ." + format + " file.");
    return readImport(file);
  });
}

async function showOfficePlans() {
const entitlement=await api("entitlements");const badge=document.createElement("span");badge.className="office-tier";badge.textContent=entitlement.tier==="premium"?"Premium":"Standard";const plan=document.createElement("button");plan.textContent="Office plans";plan.onclick=()=>{const dialog=document.createElement("dialog");const h=document.createElement("h2");h.textContent="Zunko Office Suite plans";dialog.append(h);for(const p of entitlement.plans){const line=document.createElement("p");line.textContent=p.name+" — "+(p.monthly?"£"+(p.monthly/100).toFixed(2)+"/month":"Free")+(p.id===entitlement.tier?" · Current plan":"");dialog.append(line);}const comparison=document.createElement("table");comparison.className="office-plan-comparison";for(const row of [["Feature","Standard","Premium"],["Basic editing","Included","Included"],["Version history","10 revisions","100 revisions"],["Change tracking","—","Included"],["Custom saved styles","—","Included"],["Pivot summaries","—","Included"],["Account palettes","—","Included"]]){const tr=comparison.insertRow();for(const value of row){const cell=document.createElement(comparison.rows.length===1?"th":"td");cell.textContent=value;tr.append(cell);}}dialog.append(comparison);const note=document.createElement("p");note.textContent=entitlement.checkoutEnabled?"Manage your subscription securely through Stripe.":"Premium checkout is not available yet. Contact an administrator for access.";dialog.append(note);const billingAction=async action=>{try{const result=await api(action,{});const url=new URL(result.url);if(url.protocol!=="https:"||!["checkout.stripe.com","billing.stripe.com"].includes(url.hostname))throw Error("Invalid billing link.");location.assign(url.href);}catch(e){note.textContent=e.message;}};if(entitlement.checkoutEnabled){if(entitlement.tier!=="premium")dialog.append(button("Upgrade to Premium",()=>billingAction("billing-checkout")));dialog.append(button("Manage subscription",()=>billingAction("billing-portal")),button("Invoice history",async()=>{try{const {invoices}=await api("billing-history",{});const list=document.createElement("div");list.textContent=invoices.length?"Invoices":"No invoices yet.";for(const i of invoices){const row=document.createElement("p");row.textContent=new Date(i.created*1000).toLocaleDateString()+" · "+new Intl.NumberFormat("en-GB",{style:"currency",currency:i.currency.toUpperCase()}).format(i.amountPaid/100)+" · "+i.status;if(i.pdf){const url=new URL(i.pdf);if(url.protocol==="https:"&&url.hostname.endsWith(".stripe.com")){const link=document.createElement("a");link.href=url.href;link.textContent=" Download PDF";link.target="_blank";link.rel="noopener noreferrer";row.append(link);}}list.append(row);}dialog.append(list);}catch(e){note.textContent=e.message;}}));}dialog.append(button("Close",()=>dialog.close()));dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();};document.querySelector("header nav").append(badge,plan);void (async()=>{
 const response=await fetch("/api/account/office/admin");if(!response.ok)return;
 const admin=button("Office admin",async()=>{
  const dialog=document.createElement("dialog");dialog.className="office-admin-dashboard";
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const input=(placeholder,type="text")=>{const n=el("input");n.type=type;n.placeholder=placeholder;n.setAttribute("aria-label",placeholder);return n;};
  const select=(label,values)=>{const n=el("select");n.setAttribute("aria-label",label);for(const [value,text] of values){const o=el("option",text);o.value=value;n.append(o);}return n;};
  const title=el("h2","Subscription administration"), totals=el("div"), controls=el("div"), assign=el("div"), list=el("div"), history=el("div"), status=el("p");
  totals.className="office-admin-totals";controls.className=assign.className="office-admin-controls";status.setAttribute("role","status");
  const search=input("Search email"),filter=select("Filter plan",[["","All plans"],["standard","Standard"],["premium","Premium"]]),email=input("Account email","email"),tier=select("Assign plan",[["standard","Standard"],["premium","Premium"]]);
  const service=select("Service",[["office","Office"],["drive","Drive"]]);
  let page=1,request=0;
  const prev=button("Previous",async()=>{page--;await refresh();}),next=button("Next",async()=>{page++;await refresh();}),pageLabel=el("span");
  function table(headers,rows){const t=el("table"),head=el("thead"),tr=el("tr"),body=el("tbody");for(const h of headers){const th=el("th",h);th.scope="col";tr.append(th);}head.append(tr);for(const row of rows){const r=el("tr");for(const value of row)r.append(el("td",String(value??"—")));body.append(r);}t.append(head,body);return t;}
  async function refresh(){const id=++request;const data=await api("admin",null,"?"+new URLSearchParams({q:search.value,plan:service.value==="office"?filter.value:"",service:service.value,page:String(page)}));if(id!==request)return;
   totals.replaceChildren();if(data.totals)totals.append(el("strong","Standard: "+data.totals.standard),el("strong","Premium: "+data.totals.premium));if(data.billing)totals.append(el("strong","Paid active: "+data.billing.paid_active),el("strong","Trials: "+data.billing.trials),el("strong","Past due: "+data.billing.past_due),el("strong","Estimated monthly revenue: £"+(data.billing.estimatedMonthlyPence/100).toFixed(2)));
   const subscriptions=table(["Account","Plan","Status","Renewal"],data.subscriptions.map(x=>[x.email,x.plan_id,x.status,""]));
   data.subscriptions.forEach((x,i)=>{
    if(!x.stripe_subscription||!["active","trialing","past_due"].includes(x.status))return;
    const cancel=button("Stop renewal",async()=>{
     if(!confirm("Stop renewal for "+x.email+" at the end of the current billing period?"))return;
     cancel.disabled=true;
     try{await api("admin",{action:"stop-renewal",service:service.value,subscription:x.stripe_subscription});status.textContent="Renewal stopped. Access continues through the paid period.";cancel.textContent="Renewal stopped";}
     catch(e){cancel.disabled=false;status.textContent=e.message;}
    });
    subscriptions.tBodies[0].rows[i].cells[3].append(cancel);
   });
   list.replaceChildren(subscriptions);
   if(!data.subscriptions.length)list.append(el("p","No matching accounts."));
   history.replaceChildren(...(data.history?[table(["Date","Administrator","Account","Assigned plan"],data.history.map(x=>[new Date(x.created_at).toLocaleString(),x.actor_email,x.target_email,x.plan]))]:[]));
   prev.disabled=page===1;next.disabled=!data.hasMore;pageLabel.textContent="Page "+page;
  }
  const apply=button("Search",async()=>{page=1;await refresh();});filter.onchange=()=>{page=1;void run(refresh);};search.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();apply.click();}};
  const save=el("button","Assign plan");save.onclick=async()=>{save.disabled=true;try{await api("admin",{email:email.value,plan:tier.value});status.textContent="Plan updated";await refresh();}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};
  service.onchange=()=>{page=1;filter.disabled=service.value!=="office";assign.hidden=filter.disabled;void run(refresh);};
  controls.append(service,search,filter,apply);assign.append(email,tier,save);const pagination=el("div");pagination.className="office-admin-controls";pagination.append(prev,pageLabel,next);
  dialog.append(title,totals,el("h3","Assign subscription"),assign,status,el("h3","Accounts"),controls,list,pagination,el("h3","Recent subscription changes"),history,button("Close",()=>dialog.close()));
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();await refresh();
 });document.querySelector("header nav").append(admin);
})().catch(()=>{});
}

async function openDriveSource(source) {
const res=await fetch("/api/account/drive/office-source?"+new URLSearchParams({id:source}));const data=await res.json();if(!res.ok)throw Error(data.error||"Unable to import file");const kind=/\.csv$/i.test(data.name)?"sheets":"writer";let content;if(kind==="writer"){const p=document.createElement("p");p.textContent=data.text;content={html:p.innerHTML.replace(/\r\n|\r|\n/g,"<br>")};}else{const rows=parseCSV(data.text);if(rows.length>200||rows.some(r=>r.length>50||r.some(v=>v.length>10000)))throw Error("CSV exceeds editor limits");const cells={};rows.forEach((r,i)=>r.forEach((v,j)=>{let k="",n=j+1;while(n){n--;k=String.fromCharCode(65+n%26)+k;n=Math.floor(n/26);}cells[k+(i+1)]=v.startsWith("=")?"'"+v:v;}));content={sheets:[{name:"Imported CSV",rows:Math.max(30,rows.length),cols:Math.max(12,...rows.map(r=>r.length)),cells}]};}if(new TextEncoder().encode(JSON.stringify(content)).length>262144)throw Error("Converted file exceeds editor limits");if(!await officeDialog("Open an editable copy? Your original Drive file will remain unchanged.","",true))return;await createImportedFile({kind,title:data.name.slice(0,200),content});
}

run(async () => {
  if(navigator.onLine){const entitlement=await api("entitlements");setOfflineScope(entitlement.accountId);setDraftAccount(entitlement.accountId);currentTier=entitlement.tier;if(persistentDraftsEnabled())rememberOfflineAccount();}else{const accounts=await offlineAccounts();const account=rememberedOfflineAccount()||(accounts.length===1?accounts[0]:null);if(!account||!persistentDraftsEnabled()||!await officeDialog("Open locally stored Office files on this private device? Offline identity cannot be verified.","",true))throw Error("Reconnect to sign in.");setOfflineScope(account);setDraftAccount(account);}
  await load();
  if(navigator.onLine)void showOfficePlans().catch(() => {});
  if (window.zunkoOfficeDesktop) {
    const handleLocalFile = () => run(async () => {
      $("status").textContent = "Preparing local file…";
      const file = await window.zunkoOfficeDesktop.readLocalFile();
      $("status").textContent = "";
      if (!file) return;
      if (writer && !await writer.close()) {
        throw Error("Save the open document before opening another file.");
      }
      if (writer) {
        writer = null;
        stopCollaboration();
        document.body.classList.remove("office-editing");
        $("detail").hidden = true;
        $("library").hidden = false;
      }
      await previewImport(new File([file.bytes], file.name), file.converted === true);
      $("status").textContent = "";
    });
    window.zunkoOfficeDesktop.onFileReady(handleLocalFile);
    const syncWhenIdle = () => {
      if (!navigator.onLine || writer || syncing || !offlineScope()) return;
      const sync = () => syncAll({background: true}).catch(error => offlineFeedback(error.message));
      if (navigator.locks) void navigator.locks.request("zunko-office-sync-"+offlineScope(), {ifAvailable: true}, lock => lock ? sync() : undefined);
      else void sync();
    };
    window.addEventListener("online", syncWhenIdle);
    setInterval(syncWhenIdle, 60_000);
    syncWhenIdle();
    if (!location.search) void handleLocalFile();
  }
  const query = new URLSearchParams(location.search);
  const id = query.get("id");
  if (id) return open(id);
  if (editorTab && query.has("new")) {
    const kind = location.pathname.split("/")[2];
    return createImportedFile({kind, title: "Untitled " + kind, content: kind === "writer" ? {html: "<p><br></p>"} : kind === "sheets" ? {sheets: [{name: "Sheet 1", cells: {}}]} : {slides: [{elements: []}]}});
  }
  const template = starterTemplates[query.get("template")];
  if (editorTab && template) return createImportedFile(template);
  const source = query.get("source");
  if (source) return openDriveSource(source);
  const driveFile = query.get("driveFile");
  if (!driveFile) return;
  const response = await fetch("/api/account/drive/office-preview?" + new URLSearchParams({id: driveFile}));
  if (response.status === 401) {
    location.href = "/account?" + new URLSearchParams({next: location.pathname + location.search});
    throw Error("Sign in required");
  }
  if (!response.ok) {
    const {error} = await response.json();
    throw Error(error || "Unable to preview this Drive file.");
  }
  const name = decodeURIComponent(response.headers.get("X-Zunko-File-Name"));
  await previewImport(new File([await response.blob()], name), response.headers.get("X-Zunko-Office-Converted") === "1");
});

const starterTemplates={
letter:{kind:"writer",title:"Business letter",content:{html:"<h1>Business letter</h1><p>Date:</p><p>Dear recipient,</p><p>Write your message here.</p><p>Kind regards,</p>"}},
meeting:{kind:"writer",title:"Meeting notes",content:{html:"<h1>Meeting notes</h1><p><strong>Date:</strong> </p><p><strong>Attendees:</strong> </p><h2>Agenda</h2><ul><li></li></ul><h2>Discussion</h2><p></p><h2>Decisions</h2><ul><li></li></ul><h2>Action items</h2><ul><li></li></ul>"}},
proposal:{kind:"writer",title:"Project proposal",content:{html:"<h1>Project proposal</h1><h2>Overview</h2><p></p><h2>Objectives</h2><ul><li></li></ul><h2>Timeline</h2><p></p><h2>Budget</h2><p></p><h2>Next steps</h2><p></p>"}},
invoice:{kind:"writer",title:"Invoice",content:{html:"<h1>Invoice</h1><p><strong>Invoice #:</strong> </p><p><strong>Date:</strong> </p><p><strong>From:</strong> </p><p><strong>To:</strong> </p><table><tr><th>Description</th><th>Qty</th><th>Price</th><th>Total</th></tr><tr><td></td><td></td><td></td><td></td></tr></table><p><strong>Grand total:</strong> </p>"}},
resume:{kind:"writer",title:"Resume / CV",content:{html:"<h1>Your Name</h1><p>Email · Phone · Location</p><h2>Summary</h2><p></p><h2>Experience</h2><p><strong>Role</strong> · Company · Dates</p><ul><li></li></ul><h2>Education</h2><p></p><h2>Skills</h2><p></p>"}},
report:{kind:"writer",title:"Report",content:{html:"<h1>Report title</h1><h2>Executive summary</h2><p></p><h2>Findings</h2><p></p><h2>Recommendations</h2><ul><li></li></ul><h2>Appendix</h2><p></p>"}},
memo:{kind:"writer",title:"Memo",content:{html:"<h1>Memo</h1><p><strong>To:</strong> </p><p><strong>From:</strong> </p><p><strong>Date:</strong> </p><p><strong>Subject:</strong> </p><h2>Message</h2><p></p>"}},
budget:{kind:"sheets",title:"Monthly budget",content:{sheets:[{name:"Budget",rows:30,cols:12,cells:{A1:"Category",B1:"Planned",C1:"Actual",A2:"Income",A3:"Housing",A4:"Food",A5:"Transport",A6:"Other",A7:"Balance",B7:"=B2-SUM(B3:B6)",C7:"=C2-SUM(C3:C6)"}}]}},
expenses:{kind:"sheets",title:"Expense tracker",content:{sheets:[{name:"Expenses",rows:50,cols:6,cells:{A1:"Date",B1:"Category",C1:"Description",D1:"Amount",E1:"Paid"}}]}},
timeline:{kind:"sheets",title:"Project timeline",content:{sheets:[{name:"Timeline",rows:30,cols:6,cells:{A1:"Task",B1:"Owner",C1:"Start",D1:"End",E1:"Status",E2:"Not started"}}]}},
inventory:{kind:"sheets",title:"Inventory list",content:{sheets:[{name:"Inventory",rows:40,cols:5,cells:{A1:"Item",B1:"SKU",C1:"Qty",D1:"Reorder at",E1:"Notes"}}]}},
sales:{kind:"sheets",title:"Sales tracker",content:{sheets:[{name:"Sales",rows:40,cols:5,cells:{A1:"Date",B1:"Product",C1:"Units",D1:"Price",E1:"Total",E2:"=C2*D2"}}]}},
pitch:{kind:"slides",title:"Presentation outline",content:{slides:[{title:"Presentation title",body:"Your name and date"},{title:"Overview",body:"Key points"},{title:"Next steps",body:"Actions and discussion"}]}},
pitchdeck:{kind:"slides",title:"Pitch deck",content:{slides:[{title:"Company / Product",body:"Tagline"},{title:"The problem",body:"What hurts today"},{title:"Our solution",body:"How we fix it"},{title:"Market",body:"Who and how big"},{title:"The ask",body:"What we need"}]}},
training:{kind:"slides",title:"Training slides",content:{slides:[{title:"Training title",body:"Facilitator and date"},{title:"Objectives",body:"What you will learn"},{title:"Content",body:"Key concepts"},{title:"Practice",body:"Try it yourself"},{title:"Summary",body:"Key takeaways"}]}},
teamupdate:{kind:"slides",title:"Team update",content:{slides:[{title:"Team update",body:"Week of …"},{title:"Wins",body:"What went well"},{title:"Challenges",body:"Blockers and risks"},{title:"Priorities",body:"Focus for next week"}]}},
launch:{kind:"slides",title:"Product launch",content:{slides:[{title:"Product name",body:"Launch date"},{title:"What it is",body:"One-line description"},{title:"Why it matters",body:"Value for customers"},{title:"How to get it",body:"Availability and next steps"}]}}
};
for(const b of document.querySelectorAll("[data-template]"))b.onclick=()=>openTab(editorURL(starterTemplates[b.dataset.template].kind,{template:b.dataset.template}));

function mountCollaboration(doc){
 const host=$("writer-host"),bar=document.createElement("section"),presence=document.createElement("span"),notice=document.createElement("span"),toggle=document.createElement("button"),panel=document.createElement("aside"),list=document.createElement("div"),input=document.createElement("textarea"),send=document.createElement("button");
 bar.className="office-collaboration";presence.setAttribute("role","status");notice.setAttribute("role","status");toggle.textContent="Comments";toggle.className="office-comment-toggle";toggle.setAttribute("aria-label","Open shared document comments");const reload=document.createElement("button");reload.textContent="Refresh document";reload.onclick=()=>run(async()=>{await writer?.sync?.();});toggle.setAttribute("aria-expanded","false");panel.className="office-comment-panel";panel.hidden=true;input.maxLength=2000;input.placeholder="Write a shared comment or use @email@example.com to mention a collaborator";input.setAttribute("aria-label","Document comment");send.textContent="Post comment";panel.append(list,input,send);bar.append(presence,notice,toggle,reload,panel);if(!["owner","editor","commenter"].includes(doc.access_role)){input.hidden=true;send.hidden=true;}host.prepend(bar);
 let closed=false,busy=false,known=doc.revision,first=true,parentId=null,queuedData=null;let position=null;const locations=document.createElement("div");locations.className="office-collaborator-locations";bar.insertBefore(locations,panel);const track=()=>{if(doc.kind==="writer"){const page=host.querySelector(".writer-page"),sel=window.getSelection();if(!page||!sel?.rangeCount||!page.contains(sel.anchorNode)||!page.contains(sel.focusNode))return;const range=sel.getRangeAt(0),before=document.createRange();before.selectNodeContents(page);before.setEnd(range.startContainer,range.startOffset);const start=before.toString().length;position={start,end:start+range.toString().length};}else if(doc.kind==="sheets"){const cell=document.activeElement?.dataset?.cell;if(cell)position={cell};}};document.addEventListener("selectionchange",track);host.addEventListener("focusin",track);const replyStatus=document.createElement("div");const cancelReply=document.createElement("button");cancelReply.textContent="Cancel reply";cancelReply.hidden=true;cancelReply.onclick=()=>{parentId=null;replyStatus.textContent="";cancelReply.hidden=true;};panel.insertBefore(replyStatus,input);panel.insertBefore(cancelReply,input);input.placeholder="Write a comment; mention someone with @email@example.com";const inbox=document.createElement("button");inbox.textContent="Mentions";bar.insertBefore(inbox,panel);inbox.onclick=()=>run(async()=>{panel.hidden=false;toggle.setAttribute("aria-expanded","true");await api("read-mentions",{id:doc.id});await refresh();});
 const refresh=async(dataOverride)=>{if(closed||!navigator.onLine)return;if(busy){if(dataOverride)queuedData=dataOverride;return;}busy=true;try{if(doc.kind==="slides")position={slide:Number(host.dataset.officeSlide)||1};await api("presence",{id:doc.id,position,revision:Number(host.dataset.officeRevision)||doc.revision});const data=dataOverride??await api("collaboration",null,"?id="+encodeURIComponent(doc.id));if(closed)return;presence.textContent=data.presence.length+" active collaborator"+(data.presence.length===1?"":"s");presence.title=data.presence.map(p=>p.email).join(", ");locations.replaceChildren();if(globalThis.CSS?.highlights){CSS.highlights.delete("office-remote-selection");}const remoteRanges=[];for(const marker of host.querySelectorAll(".office-remote-caret"))marker.remove();for(const node of host.querySelectorAll(".office-remote-cell,.office-remote-slide")){node.classList.remove("office-remote-cell","office-remote-slide");node.removeAttribute("data-remote-user");}for(const p of data.presence){if(p.user_id===offlineScope()||!p.position)continue;const chip=document.createElement("span"),avatar=document.createElement("span"),label=document.createElement("span"),pos=p.position;chip.className="office-collaborator-chip";avatar.className="office-collaborator-avatar";avatar.setAttribute("aria-hidden","true");avatar.textContent=p.email.split("@")[0].slice(0,2).toUpperCase();label.textContent=p.email.split("@")[0]+" · "+(pos.cell?"Cell "+pos.cell:pos.slide?"Slide "+pos.slide:pos.start===pos.end?"Cursor "+pos.start:"Selection "+pos.start+"–"+pos.end)+(p.revision!==data.revision?" (older revision)":"");chip.title=p.email;chip.append(avatar,label);locations.append(chip);if(p.revision===Number(host.dataset.officeRevision)){if(doc.kind==="writer"&&Number.isInteger(pos.start)&&pos.end>=pos.start){const page=host.querySelector(".writer-page");if(page){const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);let n,offset=0,startNode=null,endNode=null,startOffset=0,endOffset=0;while(n=walker.nextNode()){const end=offset+n.length;if(!startNode&&pos.start<=end){startNode=n;startOffset=pos.start-offset;}if(pos.end<=end){endNode=n;endOffset=pos.end-offset;break;}offset=end;}if(startNode&&endNode&&startOffset>=0&&endOffset>=0){const range=document.createRange();range.setStart(startNode,startOffset);range.setEnd(endNode,endOffset);if(pos.end>pos.start)remoteRanges.push(range);else{const rect=range.getBoundingClientRect();if(rect.height){const marker=document.createElement("span");marker.className="office-remote-caret";marker.style.left=rect.left+"px";marker.style.top=rect.top+"px";marker.style.height=rect.height+"px";marker.textContent=p.email.split("@")[0];host.append(marker);}}}}}const target=pos.cell?[...host.querySelectorAll("input[data-cell]")].find(n=>n.dataset.cell===pos.cell):pos.slide?host.querySelectorAll(".slides-thumb")[pos.slide-1]:null;if(target){target.classList.add(pos.cell?"office-remote-cell":"office-remote-slide");target.dataset.remoteUser=p.email.split("@")[0];}}}if(remoteRanges.length&&globalThis.CSS?.highlights&&globalThis.Highlight)CSS.highlights.set("office-remote-selection",new Highlight(...remoteRanges));presence.textContent+=" · "+data.presence.map(p=>p.email.split("@")[0]).join(", ");if(data.revision!==Number(host.dataset.officeRevision)){if(!document.querySelector("dialog[open]"))try{if(await writer?.sync?.()){notice.textContent="Updated with a collaborator's changes.";setTimeout(()=>{notice.textContent="";},4000);if(doc.readOnly)setReadOnly(doc);}}catch(e){notice.textContent="Could not load a collaborator's changes: "+e.message;}}known=data.revision;first=false;inbox.textContent="Mentions ("+data.mentions.length+")";list.replaceChildren();toggle.textContent="Comments ("+data.comments.filter(c=>!c.resolved_at).length+")";const roots=data.comments.filter(c=>!c.parent_id);const ordered=roots.flatMap(c=>[c,...data.comments.filter(r=>r.parent_id===c.id).reverse()]);ordered.push(...data.comments.filter(c=>c.parent_id&&!roots.some(r=>r.id===c.parent_id)));for(const c of ordered){const item=document.createElement("article"),author=document.createElement("strong"),body=document.createElement("p"),date=document.createElement("small"),avatar=document.createElement("span"),head=document.createElement("div");item.className="office-comment"+(c.resolved_at?" is-resolved":"")+(c.parent_id?" is-reply":"");avatar.className="office-comment-avatar";avatar.setAttribute("aria-hidden","true");avatar.textContent=c.email.split("@")[0].slice(0,2).toUpperCase();author.textContent=c.email;date.textContent=new Date(c.created_at).toLocaleString()+(c.resolved_at?" · Resolved":"");head.className="office-comment-head";head.append(avatar,author,date);item.append(head,body);if(c.parent_id)item.classList.add("office-comment-reply");else item.append(button("Reply",()=>{parentId=c.id;replyStatus.textContent="Replying to "+c.email;cancelReply.hidden=false;input.focus();}));if(data.role==="owner"||c.author_id===offlineScope())item.append(button(c.resolved_at?"Reopen":"Resolve",async()=>{await api("resolve-comment",{id:doc.id,commentId:c.id,resolved:!c.resolved_at});await refresh();}));list.append(item);}if(!data.comments.length){const empty=document.createElement("p");empty.className="office-comments-empty";empty.textContent="No comments yet. Start a conversation about this document.";list.append(empty);} }catch(e){notice.textContent="Collaboration unavailable: "+e.message;}finally{busy=false;if(queuedData&&!closed){const queued=queuedData;queuedData=null;void refresh(queued);}}};
 toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute("aria-expanded",String(!panel.hidden));if(!panel.hidden)void refresh();};send.onclick=()=>run(async()=>{if(!input.value.trim())return;send.disabled=true;try{await api("comment",{id:doc.id,text:input.value,parentId});input.value="";parentId=null;replyStatus.textContent="";cancelReply.hidden=true;await refresh();}finally{send.disabled=false;}});let fallbackTimer=null;const stream=new EventSource("/api/account/office/events?id="+encodeURIComponent(doc.id));stream.addEventListener("update",event=>{try{void refresh(JSON.parse(event.data));}catch{void refresh();}});stream.onopen=()=>{if(fallbackTimer){clearInterval(fallbackTimer);fallbackTimer=null;}};stream.onerror=()=>{if(!fallbackTimer)fallbackTimer=setInterval(()=>{if(!document.hidden)void refresh();},5000);};const resume=()=>{if(!document.hidden)void refresh();};document.addEventListener("visibilitychange",resume);window.addEventListener("online",resume);void refresh();return()=>{closed=true;stream.close();if(fallbackTimer)clearInterval(fallbackTimer);document.removeEventListener("visibilitychange",resume);window.removeEventListener("online",resume);for(const marker of host.querySelectorAll(".office-remote-caret"))marker.remove();globalThis.CSS?.highlights?.delete("office-remote-selection");document.removeEventListener("selectionchange",track);host.removeEventListener("focusin",track);bar.remove();};
}

document.addEventListener("toggle",e=>{if(e.target.matches?.("#files .menu[open]")){for(const other of document.querySelectorAll("#files .menu[open]"))if(other!==e.target)other.open=false;}},true);document.addEventListener("pointerdown",e=>{for(const menu of document.querySelectorAll("#files .menu[open]"))if(!menu.contains(e.target))menu.open=false;});document.addEventListener("keydown",e=>{if(e.key==="Escape"){const menu=document.querySelector("#files .menu[open]");if(menu){menu.open=false;menu.querySelector("summary").focus();}}});

// ---- Full-screen editor bar
async function leaveEditor(){if(writer&&!await writer.close())return;writer=null;stopCollaboration();location.assign("/office");}
$("app-home").onclick=event=>{event.preventDefault();void run(leaveEditor);};
$("app-save").onclick=()=>run(async()=>{await writer?.save?.();});
$("app-share").onclick=()=>run(async()=>{if(!currentDocument)return;await writer?.save?.();await share(currentDocument.id);});
document.addEventListener("keydown",e=>{if(writer&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();void writer.save?.();}});
// Pick up files created or renamed in editor tabs.
window.addEventListener("focus",()=>{if(!editorTab&&!writer&&navigator.onLine)void run(load);});

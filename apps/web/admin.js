import {operations} from "./admin-operations.js?v=ops77";
import {renderEditor} from "./presentation-editor.js?v=site6";
import {flowAudioFiles,flowRequest,publishTrack} from "./flow-upload.js";
const $ = id => document.getElementById(id);
const notice = $("notice");
let grant={owner:false,views:[]};
const allowed=name=>grant.owner||grant.views.includes(name);
const tabs = [...document.querySelectorAll("[data-view]")];
let view = "overview", page = 1, auditPage = 1, term = "", selected = "";
let loading = 0, writing = false;
const units = bytes => new Intl.NumberFormat("en-GB",{maximumFractionDigits:2}).format(Number(bytes) / 1024 ** 3) + " GiB";
const date = value => value ? new Date(value).toLocaleString() : "Never";

function node(tag,text) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  return item;
}
function button(label,handler) {
  const item = node("button",label);
  item.type = "button";
  item.onclick = handler;
  return item;
}
function line(title,note,control) {
  const row = node("li"), description = node("div");
  description.append(node("strong",title),node("small",note));
  row.append(description);
  if (control) row.append(control);
  return row;
}
async function api(path,body) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  let response;
  try {
    response=await fetch("/api/account/admin/"+path,body===undefined
      ? {cache:"no-store",signal:controller.signal}
      : {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:controller.signal});
  } catch(error) {
    if(error.name==="AbortError")throw new Error("The administrator access check timed out. The account service did not respond within 15 seconds. Please retry; your permissions have not been changed.");
    throw error;
  } finally {clearTimeout(timeout);}
  let data;
  try {
    data = await response.json();
  } catch {
    throw Object.assign(new Error(response.ok
      ? "The admin service returned an unreadable response. Check the API deployment and try Refresh."
      : "The admin request failed (" + response.status + "). The API did not return a valid JSON error response."),{status:response.status});
  }
  if (!response.ok) throw Object.assign(new Error(data.error || "OneDock could not complete the request."),{status:response.status});
  return data;
}
function pagination(prefix,current,more) {
  $(prefix+"-pages").hidden = current===1 && !more;
  $(prefix+"-page").textContent = "Page " + current;
  $(prefix+"-prev").disabled = current===1;
  $(prefix+"-next").disabled = !more;
}
async function change(body,prompt) {
  if (writing) return;
  writing = true;
  if(prompt && !await confirmAdmin(prompt)){writing=false;return;}
  notice.textContent = "Saving…";
  try {
    await api("action",body);
    notice.textContent = "Change saved.";
    await load(false);
    return true;
  } catch (error) {
    notice.textContent = error.message;
    return false;
  } finally {
    writing = false;
  }
}
function confirmAdmin(message){return new Promise(resolve=>{const d=node("dialog"),h=node("h2","Confirm administrative change"),p=node("p",message);let accepted=false;d.append(h,p,button("Cancel",()=>d.close()),button("Confirm",()=>{accepted=true;d.close();}));d.addEventListener("close",()=>{d.remove();resolve(accepted);},{once:true});document.body.append(d);d.showModal();});}
let auditTerm = "";
function openSection(name) {
  const tab=tabs.find(item=>item.dataset.view===name);
  if(!tab||tab.hidden||tab.disabled){
    notice.textContent="This admin section is unavailable for your current permissions.";
    return;
  }
  tab.click();
  $("console").scrollIntoView({block:"start"});
}
function openAccounts(status,sort="email") {
  page=1;
  selected=term=$("query").value="";
  $("account-status").value=status;
  $("account-sort").value=sort;
  openSection("accounts");
}
function openAudit(query="") {
  auditPage=1;
  auditTerm=$("audit-query").value=query;
  openSection("audit");
}
$("open-audit").onclick=()=>openAudit();
$("audit-clear").onclick=()=>openAudit();
$("audit-search").onsubmit=event=>{
  event.preventDefault();
  openAudit($("audit-query").value.trim());
};

async function recentChanges(sequence) {
  const list=$("recent-events");
  list.textContent="Loading changes…";
  try {
    const data=await api("audit?page=1");
    if(sequence!==loading)return;
    list.replaceChildren(...data.events.slice(0,5).map(auditRow));
    if(!data.events.length)list.append(node("li","No admin changes yet."));
  } catch(error) {
    if(sequence===loading)list.textContent=error.message;
  }
}

function renderOverview(data) {
  const paused=data.services.filter(service=>service.paused);
  const shortcuts=[
    ["Unverified accounts",data.stats.unverified,()=>openAccounts("unverified")],
    ["Suspended accounts",data.stats.suspended,()=>openAccounts("suspended")],
    ["Deletion requests",data.stats.pending_deletions,()=>openSection("deletions")],
    ["Unavailable services",paused.length,()=>openSection("services")],
    ["Connected devices",data.stats.sync_devices,()=>openSection("overview")]
  ];
  $("review").replaceChildren(...shortcuts.map(([label,count,go])=>{
    const item=button("",go);
    item.append(node("strong",String(count)),node("span",label+" →"));
    return item;
  }));
  $("recent-events").closest(".admin-card").hidden=!allowed("audit");
  if(allowed("audit"))void recentChanges(loading);
  $("review").hidden=!grant.owner;
  document.querySelector(".flow-shortcut").hidden=!grant.owner;
  const labels = {accounts:"Accounts",storage_bytes:"Drive storage used",drive_files:"Drive files",
    office_documents:"Office documents",transfers:"Active transfers",sync_devices:"Connected devices",backup_sets:"Backup sets"};
  $("stats").replaceChildren(...Object.entries(labels).map(([key,label])=>{
    const card=node("div");
    card.append(node("dt",label),node("dd",key==="storage_bytes"?units(data.stats[key]):Number(data.stats[key]).toLocaleString()));
    if(grant.owner&&key==="accounts") card.append(button("Browse accounts",()=>openAccounts("all")));
    if(grant.owner&&key==="storage_bytes") card.append(button("Top users",()=>openAccounts("all","storage")));
    return card;
  }));
  $("service-summary").textContent=data.services.filter(s=>!s.paused).length+" of "+data.services.length+" services available · Updated "+date(new Date());
  renderServices(data.services);
}
function selector(values,current,onchange) {
  const control=node("select");
  for(const value of values) control.append(new Option(value||"None",value));
  control.value=current;
  control.onchange=()=>onchange(control.value);
  return control;
}

function renderServices(services) {
  const list=$("service-list");
  const filter=()=>{
    const query=$("app-query").value.trim().toLowerCase();
    const state=$("app-filter").value;
    let count=0;
    for(const [index,row] of [...list.children].entries()){
      const service=services[index];
      row.hidden=!service.name.toLowerCase().includes(query)||!!state&&service.state!==state;
      if(!row.hidden)count++;
    }
    $("app-summary").textContent=count+" of "+services.length+" controls shown";
  };
  list.replaceChildren(...services.map(service=>{
    const controls=node("div");
    controls.className="controls";
    const message=node("input");
    message.type="text";
    message.maxLength=240;
    message.value=service.message;
    message.placeholder="Use standard maintenance notice";
    const note=labeledControl("Public message",message);
    const state=selector(["enabled","maintenance","disabled"],service.state,update);
    const save=button("Apply",()=>change({action:"service",service:service.id,state:state.value,message:message.value},
      "Set "+service.name+" to "+state.value+" for everyone?"+(service.id==="drive"?" This also affects Photos, Music and Videos.":"")));
    function update(){
      note.hidden=state.value!=="maintenance";
      save.disabled=state.value===service.state&&message.value===service.message;
    }
    message.oninput=update;
    update();
    controls.append(labeledControl(service.name+" status",state),note,save);
    const row=line(service.name,service.state==="maintenance"?service.message||"Under maintenance":service.state==="disabled"?"Disabled":"Enabled",controls);
    row.dataset.state=service.state;
    return row;
  }));
  $("app-query").oninput=filter;
  $("app-filter").onchange=filter;
  filter();
}

function renderAdRail(data) {
  const section=$("ad-rail"),save=$("ad-save"),status=$("ad-status"),preview=$("ad-preview");
  let image=undefined; // undefined keeps the stored image, null removes it, a data URL replaces it
  const shown=()=>image===undefined?data.imagePreview:image;
  const dirty=()=>{section.dataset.dirty="true";save.disabled=false;status.textContent="Unpublished changes";};
  function draw() {
    const src=shown();
    if(!src){preview.replaceChildren(node("small","No image yet."));}
    else{
      const img=node("img");img.src=src;img.alt="Preview of the advertising image";
      img.style.cssText="display:block;max-width:"+Number($("ad-width").value)+"px;max-height:620px;height:auto;border:1px solid #dbe4ef;border-radius:10px";
      preview.replaceChildren(img);
    }
    $("ad-remove").disabled=!src;
  }
  $("ad-enabled").checked=data.enabled;
  const pageBoxes=[...$("ad-pages").querySelectorAll('input[type="checkbox"]')];
  const selectedPages=data.pages?.length?data.pages:["all"];
  for(const box of pageBoxes)box.checked=selectedPages.includes(box.value);
  function readPages(){const chosen=pageBoxes.filter(box=>box.checked).map(box=>box.value);return chosen.includes("all")?["all"]:chosen;}
  $("ad-audience").value=data.audience;
  $("ad-width").value=String(data.width);
  $("ad-label").value=data.label;
  $("ad-link").value=data.link;
  $("ad-alt").value=data.alt;
  $("ad-file").value="";
  section.dataset.dirty="false";
  save.disabled=true;
  status.textContent="Published revision "+data.revision+(data.enabled?" · showing":" · hidden");
  for(const id of ["ad-enabled","ad-audience","ad-width","ad-label","ad-link","ad-alt"])$(id).oninput=$(id).onchange=()=>{dirty();draw();};
  for(const box of pageBoxes)box.onchange=()=>{
    if(box.value==="all"&&box.checked)for(const other of pageBoxes)if(other!==box)other.checked=false;
    else if(box.checked)pageBoxes.find(item=>item.value==="all").checked=false;
    if(!pageBoxes.some(item=>item.checked))pageBoxes.find(item=>item.value==="all").checked=true;
    dirty();
  };
  $("ad-file").onchange=()=>{
    const file=$("ad-file").files[0];
    if(!file)return;
    const extension=(file.name.split(".").pop()||"").toLowerCase();
    const mimeByExtension={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif"};
    let type=String(file.type||"").toLowerCase();
    if(type==="image/jpg")type="image/jpeg";
    if(!["image/png","image/jpeg","image/webp","image/gif"].includes(type))type=mimeByExtension[extension]||"";
    if(!type||file.size>data.maxImageBytes){
      $("ad-file").value="";
      status.textContent=!type?"Unsupported image format. Choose a PNG, JPG, JPEG, WebP or GIF file.":"Image is too large ("+Math.ceil(file.size/1024)+" KiB). Maximum size is 2 MiB.";
      image=undefined;draw();return;
    }
    status.textContent="Reading "+file.name+"…";
    const reader=new FileReader();
    reader.onload=()=>{
      try{
        if(!(reader.result instanceof ArrayBuffer))throw new Error("The browser did not return image data.");
        const bytes=new Uint8Array(reader.result);
        const head=Array.from(bytes.slice(0,12)).map(value=>value.toString(16).padStart(2,"0")).join("");
        const valid=type==="image/png"?head.startsWith("89504e470d0a1a0a"):
          type==="image/jpeg"?head.startsWith("ffd8ff"):
          type==="image/gif"?["474946383761","474946383961"].some(signature=>head.startsWith(signature)):
          type==="image/webp"?head.startsWith("52494646")&&head.slice(16,24)==="57454250":false;
        if(!valid)throw new Error("The selected file does not match a supported PNG, JPEG, WebP or GIF image.");
        let binary="";
        const chunk=0x8000;
        for(let offset=0;offset<bytes.length;offset+=chunk)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+chunk,bytes.length)));
        image="data:"+type+";base64,"+btoa(binary);
        dirty();
        status.textContent="Image ready: "+file.name+" · "+Math.ceil(file.size/1024)+" KiB. Select Save and publish advertising to upload it.";
        draw();
      }catch(error){
        image=undefined;draw();status.textContent=error.message||"Image preview could not be prepared. Choose the file again.";
      }
    };
    reader.onerror=()=>{image=undefined;draw();status.textContent="The browser could not read that image. Try another file."};
    reader.readAsArrayBuffer(file);
  };
  $("ad-remove").onclick=()=>{image=null;$("ad-file").value="";if($("ad-enabled").checked)$("ad-enabled").checked=false;dirty();draw();};
  $("ad-form").onsubmit=event=>{
    event.preventDefault();
    if(save.disabled)return;
    if($("ad-enabled").checked&&!shown()){status.textContent="Upload an image before showing the advertising space.";return;}
    const body={action:"ad-rail",revision:data.revision,enabled:$("ad-enabled").checked,pages:readPages(),audience:$("ad-audience").value,
      width:Number($("ad-width").value),label:$("ad-label").value.trim(),link:$("ad-link").value.trim(),alt:$("ad-alt").value.trim()};
    if(image!==undefined)body.image=image;
    status.textContent=image!==undefined&&image!==null?"Uploading image and saving advertising settings…":"Saving advertising settings…";
    save.disabled=true;
    void change(body,$("ad-enabled").checked?"Publish the advertising space for all matching visitors on their next page load?":"Publish these advertising settings? The space will stay hidden.").then(ok=>{
      if(ok){const current=$("ad-status");if(current)current.textContent="Saved successfully · "+(body.image&&body.image!==null?"Image uploaded and stored":"Advertising settings saved")+" · revision "+(data.revision+1);}
      else {const current=$("ad-save");if(current)current.disabled=false;}
    });
  };
  draw();
}

function renderNavigation(data) {
  let items=data.items;
  const list=$("menu-editor");
  const publish=$("menu-save");
  const custom=item=>!data.defaults.some(original=>original.href===item.href);
  let dragged;
  function changed() {
    publish.disabled=false;
    $("menu-status").textContent="Unpublished changes";
    preview();
  }
  function preview(){
    const mobile=$("menu-preview-mode").value==="mobile";
    $("menu-preview").replaceChildren(...data.groups.flatMap(group=>{
      const visible=items.filter(i=>i.group===group&&i[mobile?"mobile":"desktop"]);
      return visible.length?[node("strong",group),...visible.map(i=>node("span",i.label+(i.badge?" · "+i.badge:"")))]:[];
    }));
  }
  function move(from,to){
    if(from===to||to<0||to>=items.length)return;
    const target=items[to];
    const [item]=items.splice(from,1);
    item.group=target.group;
    items.splice(to,0,item);
    changed();
    draw();
  }
  function draw(){
    items.sort((a,b)=>data.groups.indexOf(a.group)-data.groups.indexOf(b.group));
    list.replaceChildren(...items.map((item,index)=>{
      const row=node("li");
      const title=node("strong",item.label);
      const head=node("div");
      head.className="controls";
      const handle=node("span","⠿");
      handle.title="Drag to reorder";
      handle.draggable=true;
      handle.ondragstart=e=>{dragged=index;e.dataTransfer.setData("text/plain",String(index));};
      handle.ondragend=()=>dragged=undefined;
      row.ondragover=e=>e.preventDefault();
      row.ondrop=e=>{e.preventDefault();if(dragged!==undefined)move(dragged,index);dragged=undefined;};
      head.append(handle,title);
      for(const delta of [-1,1]){
        const arrow=button(delta===1?"↓":"↑",()=>move(index,index+delta));
        arrow.disabled=items[index+delta]?.group!==item.group;
        arrow.setAttribute("aria-label","Move "+item.label+(delta===1?" down":" up"));
        head.append(arrow);
      }
      for(const key of ["desktop","mobile"]){
        const box=node("input");
        box.type="checkbox";
        box.checked=item[key];
        box.onchange=()=>{item[key]=box.checked;changed();};
        head.append(labeledControl(key==="mobile"?"Mobile":"Desktop",box));
      }
      const details=node("details"),fields=node("div");
      fields.className="controls";
      details.append(node("summary","Edit link"),fields);
      function input(key,label,max){
        const field=node("input");
        field.value=item[key];
        field.maxLength=max;
        field.required=true;
        field.oninput=()=>{item[key]=field.value;if(key==="label")title.textContent=field.value;changed();};
        fields.append(labeledControl(label,field));
      }
      input("label","Label",36);
      if(custom(item)){
        input("href","Path or HTTPS URL",240);
        fields.append(button("Remove",()=>{items.splice(index,1);changed();draw();}));
      }else fields.append(node("small",item.href));
      for(const [key,label,values] of [["icon","Icon",data.icons],["badge","Badge",["","New","Beta","Premium"]],["tier","Minimum bundle",["all","premium","ultimate"]],["group","Group",data.groups]]){
        fields.append(labeledControl(label,selector(values,item[key],value=>{
          item[key]=value;changed();if(key==="group")draw();
        })));
      }
      row.append(head,details);
      return row;
    }));
    $("menu-add").disabled=items.length>=32;
    preview();
  }
  $("group-form").onsubmit=event=>{
    event.preventDefault();
    const name=$("group-name").value.trim();
    if(!/^[A-Za-z0-9][A-Za-z0-9 &-]{0,23}$/.test(name)||data.groups.includes(name)||data.groups.length>=10){
      $("menu-status").textContent="Use a unique name with letters, numbers, spaces, & or -. Maximum 10 groups.";
      return;
    }
    data.groups.push(name);
    $("group-name").value="";
    $("menu-status").textContent="Choose "+name+" under Edit link.";
    draw();
  };
  $("menu-add").onclick=()=>{
    items.push({label:"New link",href:"",group:"Resources",icon:"Applications",desktop:true,mobile:true,badge:"",tier:"all"});
    const item=items.at(-1);
    changed();draw();
    const details=list.children[items.indexOf(item)].querySelector("details");
    details.open=true;
    details.querySelector("input").focus();
  };
  $("menu-reset").onclick=async()=>{
    if(await confirmAdmin("Replace this draft with the default menu? Publish to apply.")){
      items=structuredClone(data.defaults);changed();draw();
    }
  };
  $("menu-preview-mode").onchange=preview;
  publish.onclick=()=>change({action:"navigation",revision:data.revision,items},"Publish the menu for all users on their next page load?");
  publish.disabled=true;
  $("menu-status").textContent="Published revision "+data.revision;
  draw();
}
const more = $("admin-more");

more.onchange = () => tabs.find(t=>t.dataset.view===(more.value || tabs.find(t=>!t.hidden)?.dataset.view)).click();
for (const shortcut of document.querySelectorAll(".flow-shortcut,.open-flow")) {
  shortcut.onclick = () => {
    const tab = tabs.find(t=>t.dataset.view==="flow");
    tab.click();
    tab.focus();
    tab.closest("nav").scrollIntoView({block:"start"});
  };
}

const flowForm = $("flow-form"), controls = flowForm.querySelector("fieldset");
const flowStatus = $("flow-status"), publish = $("flow-publish"), progress = $("flow-progress");
let queue = [], catalogue = [], uploading = false, canPublish = false, flowRevision = 0;

function renderQueue() {
  const list = $("flow-queue");
  list.hidden = !queue.length;
  list.replaceChildren(...queue.map(item=>{
    const row=node("li");row.className="flow-queue-item";
    const heading=node("div");heading.append(node("strong",item.file.name),node("small",item.error || (item.file.size/1048576).toFixed(1)+" MB"));
    const metadata=node("div");metadata.className="flow-fields";
    for(const [key,label,placeholder] of [["artist","Track artist","Auto-detect from filename or audio tags"],["genre","Track genre","Auto-detect from tags or folder"]]){
      const wrap=node("label",label),input=node("input");input.maxLength=200;input.value=item[key]||"";input.placeholder=placeholder;
      input.oninput=()=>{item[key]=input.value;};wrap.append(input);metadata.append(wrap);
    }
    const remove=button("Remove",()=>{queue=queue.filter(entry=>entry!==item);renderQueue();});
    remove.setAttribute("aria-label","Remove "+item.file.name);
    row.append(heading,metadata,remove);return row;
  }));
  publish.disabled = !queue.length;
  publish.textContent = queue.length ? "Publish "+queue.length+(queue.length===1?" song":" songs")+" to Flow" : "Publish to Flow";
}
if (!("webkitdirectory" in $("flow-folder"))) {
  $("pick-album").hidden = true;
  $("flow-hint").textContent = "Select multiple songs and enter an album name to publish them together.";
}
for (const [trigger,id] of [["pick-tracks","flow-files"],["pick-album","flow-folder"]]) {
  const picker = $(id);
  $(trigger).onclick = ()=>picker.click();
  picker.onchange = ()=>{
    const files = flowAudioFiles(picker.files);
    const skipped = picker.files.length - files.length;
    picker.value = "";
    if (!files.length) {flowStatus.textContent="No supported audio found. Choose MP3, WAV, AAC, M4A, Ogg, Opus or FLAC.";return;}
    if (queue.length && !confirm("Replace the current song selection?")) return;
    queue = files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(file=>({file,artist:"",genre:""}));
    flowForm.elements.album.placeholder = files[0].webkitRelativePath.split("/").at(-2) || "Detect from tags or folder";
    flowStatus.textContent = skipped ? "Skipped "+skipped+" unsupported or empty files." : "";
    renderQueue();
  };
}

const tagLabels = {title:"Song title",artist:"Artist",album:"Album",genre:"Genre",albumArtist:"Album artist",track:"Track number",disc:"Disc number",year:"Year"};
function editTrack(track) {
  const dialog=node("dialog"), form=node("form"), fields=node("div"), status=node("p");
  dialog.className="flow-editor";
  dialog.setAttribute("aria-label","Edit song");
  fields.className="flow-fields";
  status.setAttribute("role","status");
  const inputs={};
  for(const [key,label] of Object.entries(tagLabels)){
    const wrap=node("label",label), input=node("input");
    inputs[key]=input;
    input.value=key==="title"?track.name:track[key]||"";
    input.maxLength=200;
    input.required=key==="title";
    wrap.append(input);
    fields.append(wrap);
  }
  const send=action=>({action,version:track.id,revision:track.revision});
  const scan=button("Detect from file",async()=>{
    scan.disabled=save.disabled=true;
    status.textContent="Reading audio tags…";
    try {
      const {tags}=await flowRequest(send("suggest"));
      const changes=Object.keys(inputs).filter(k=>tags[k] && tags[k]!==inputs[k].value);
      if(!changes.length){status.textContent="No additional details found.";return;}
      for(const key of changes)inputs[key].value=tags[key];
      status.textContent="Review "+changes.length+" detected fields before saving.";
    }catch(e){status.textContent=e.message;}
    finally{scan.disabled=save.disabled=false;}
  });
  const save=node("button","Save changes");
  save.type="submit";
  const actions=node("div");
  actions.className="controls";
  actions.append(button("Cancel",()=>dialog.close()),save);
  form.append(node("h2","Edit song"),scan,status,fields,actions);
  form.onsubmit=async event=>{
    event.preventDefault();
    scan.disabled=save.disabled=true;
    try{
      const data=send("edit");
      for(const [k,input] of Object.entries(inputs))data[k]=input.value.trim();
      await flowRequest(data);
      dialog.close();
      $("repair-result").textContent="Song details saved.";
      await refreshFlow().catch(e=>$("repair-result").textContent=e.message);
    }catch(e){status.textContent=e.message;}
    finally{scan.disabled=save.disabled=false;}
  };
  dialog.append(form);
  dialog.onclose=()=>dialog.remove();
  $("flow").append(dialog);
  dialog.showModal();
}

function matchingTracks(){
  const query=$("flow-filter").value.trim().toLowerCase();
  return catalogue.filter(t=>[t.name,t.artist,t.album,t.albumArtist,t.genre].join(" ").toLowerCase().includes(query));
}
const scanButton=$("flow-scan-all"),fixAllButton=$("flow-fix-all"),repairResult=$("repair-result");
const scanResults=node("ul");scanResults.id="flow-scan-results";scanResults.className="admin-list";scanResults.hidden=true;
$("flow").insertBefore(scanResults,$("flow-library"));
let scanning=false,fixing=false,scanPlan=[];
function trackValue(track,key){return key==="title"?track.name:(track[key]??"");}
scanButton.onclick=async()=>{
  if(scanning||!canPublish)return;
  const tracks=[...catalogue];if(!tracks.length){repairResult.textContent="There are no published files to scan.";return;}
  if(!await confirmAdmin("Scan all "+tracks.length+" current Flow files for artist, genre and other missing metadata? This does not change any songs."))return;
  scanning=true;scanButton.disabled=true;fixAllButton.disabled=true;scanPlan=[];scanResults.replaceChildren();scanResults.hidden=false;
  let scanned=0,issues=0,failed=[];
  try{
    for(const track of tracks){
      repairResult.textContent="Scanning "+(scanned+1)+" of "+tracks.length+" · "+track.name;
      try{
        const {tags}=await flowRequest({action:"suggest",version:track.id,revision:track.revision});
        const changes=Object.entries(tags||{}).filter(([key,value])=>value && String(value)!==String(trackValue(track,key)));
        if(changes.length){scanPlan.push(track);issues++;const detail=changes.map(([key,value])=>key+": "+value).join(" · ");const row=node("li");row.append(node("strong",track.name),node("small",detail));scanResults.append(row);}
      }catch(error){failed.push(track.name+" — "+error.message);}
      scanned++;
    }
    repairResult.textContent="Scan complete: "+scanned+" files checked; "+issues+" need attention."+(failed.length?" "+failed.length+" could not be scanned.":"");
    fixAllButton.disabled=!scanPlan.length;
    if(!issues)scanResults.append(node("li","No metadata corrections were suggested."));
  }catch(error){repairResult.textContent+=" "+error.message;}
  finally{scanning=false;scanButton.disabled=false;}
};
fixAllButton.onclick=async()=>{
  if(fixing||!scanPlan.length||!canPublish)return;
  if(!await confirmAdmin("Fix metadata for all "+scanPlan.length+" flagged Flow files? Manually edited fields will be preserved."))return;
  fixing=true;fixAllButton.disabled=true;scanButton.disabled=true;let done=0,changed=0,failed=[];
  try{
    for(const track of scanPlan){
      repairResult.textContent="Fixing "+(done+1)+" of "+scanPlan.length+" · "+track.name;
      try{const result=await flowRequest({action:"repair",version:track.id,revision:track.revision});if(result.changed)changed++;}
      catch(error){failed.push(track.name+" — "+error.message);}
      done++;
    }
    repairResult.textContent="Fix complete: "+done+" files processed; "+changed+" updated."+(failed.length?" "+failed.length+" failed.":"");
    scanPlan=[];scanResults.replaceChildren();scanResults.hidden=true;await refreshFlow();
  }catch(error){repairResult.textContent+=" "+error.message;}
  finally{fixing=false;fixAllButton.disabled=true;scanButton.disabled=false;}
};

function renderCatalogue() {
  const tracks=matchingTracks();
  $("flow-count").textContent = catalogue.length;
  $("flow-library").replaceChildren(...tracks.map(t=>{
    const remove = button("Unpublish",async()=>{
      if (!await confirmAdmin("Remove "+t.name+" from Flow? The file will remain in Drive.")) return;
      remove.disabled = true;
      try {
        await flowRequest({remove:true,version:t.id});
        await refreshFlow();
      } catch(error) {flowStatus.textContent=error.message;remove.disabled=false;}
    });
    const actions=node("div");
    actions.className="controls";
    actions.append(button("Preview",()=>{const dialog=node("dialog"),audio=node("audio");audio.controls=true;audio.preload="none";audio.src="/api/account/drive/flow-listen?id="+encodeURIComponent(t.id);dialog.append(node("h2",t.name),audio,button("Close",()=>dialog.close()));dialog.onclose=()=>{audio.pause();dialog.remove();};document.body.append(dialog);dialog.showModal();}),button("Edit",()=>editTrack(t)),remove);
    return line(t.name,["Published",t.artist||"Unknown artist",t.album,t.genre,t.year].filter(Boolean).join(" · "),actions);
  }));
  if (!tracks.length) $("flow-library").append(node("li",$("flow-filter").value.trim()?"No matching songs.":"No songs published yet."));
}
$("flow-filter").oninput = renderCatalogue;
async function refreshFlow() {
  const revision = ++flowRevision;
  const data = await flowRequest();
  if (revision!==flowRevision) return;
  canPublish = data.admin===true;
  controls.disabled = uploading || !canPublish;
  if (!canPublish) {
    $("flow-library").replaceChildren();
    catalogue = [];
    throw Error("Administrator access required to publish music.");
  }
  catalogue = data.tracks;
  renderCatalogue();
}
flowForm.onsubmit = async event=>{
  event.preventDefault();
  if (!queue.length || uploading || !canPublish) return;
  uploading = true;
  controls.disabled = true;
  const failures = [];
  const total = queue.length;
  progress.hidden = false;
  progress.max = total;
  progress.value = 0;
  try {
    for (const [index,item] of queue.entries()) {
      flowStatus.textContent = (index+1)+" of "+total+" · "+item.file.name;
      try {
        item.genre=item.genre?.trim() || flowForm.elements.genre.value.trim();
        item.albumArtist=flowForm.elements.albumArtist.value.trim();
        const published=await publishTrack(item,flowForm.elements.artist.value.trim(),flowForm.elements.album.value.trim(),
          (loaded,size)=>{progress.value=index+loaded/size;});
        if(published?.skipped){item.error=published.reason||"Skipped: this song is already in Flow or My Music.";item.skipped=true;}
      } catch(error) {
        item.error = (item.saved?"Saved in Drive. ":"")+error.message;
        failures.push(item);
      }
      progress.value = index+1;
    }
    const skippedItems = queue.filter(item=>item.skipped);
    queue = failures;
    renderQueue();
    flowStatus.textContent = "Published "+(total-failures.length-skippedItems.length)+" of "+total+" songs."+
      (skippedItems.length?" "+skippedItems.length+" skipped: "+skippedItems.map(item=>item.file.name+" — "+item.error).join(" · "):"")+
      (failures.length?" Retry the remaining songs.":"");
    if (!failures.length) flowForm.reset();
    await refreshFlow();
  } catch(error) {flowStatus.textContent+=" "+error.message;}
  finally {progress.hidden=true;uploading=false;controls.disabled=!canPublish;}
};

let subscriptionPage=1,subscriptionQuery="";
function renderSubscriptions(data){
 const list=node("ul");list.className="admin-list";
 for(const p of data.plans)list.append(line(p.name,units(p.bytes)+" · "+(p.monthly/100).toFixed(2)+" USD/month · "+(p.annual/100).toFixed(2)+" USD/year · "+(p.monthlyConfigured?"Monthly configured":"Monthly not configured")+" · "+(p.annualConfigured?"Annual configured":"Annual not configured")));
 const totals=node("ul");totals.className="admin-list";
 for(const t of data.totals)totals.append(line(t.plan_key+" · "+t.status,String(t.count)));
 const subs=node("ul");subs.className="admin-list";
 for(const s of data.subscriptions){
  const controls=node("div");controls.className="controls";
  controls.append(button("View in Stripe",()=>window.open("https://dashboard.stripe.com/subscriptions/"+encodeURIComponent(s.stripe_id),"_blank","noopener,noreferrer")));
  if(["active","trialing","past_due"].includes(s.status)){
   controls.append(button("Cancel at period end",()=>change({action:"subscription-stripe-update",id:s.stripe_id,cancelAtPeriodEnd:true},"Schedule cancellation at the end of the current billing period for "+s.email+"? Access remains until the paid period ends.")));
   controls.append(button("Resume auto-renewal",()=>change({action:"subscription-stripe-update",id:s.stripe_id,cancelAtPeriodEnd:false},"Resume automatic renewal for "+s.email+"?")));
  }
  subs.append(line(s.email,s.plan_key+" · "+s.status+" · Updated "+date(s.updated_at),controls));
 }
 const search=node("input");search.type="search";search.maxLength=254;search.placeholder="Search email, plan or status";search.value=subscriptionQuery;search.setAttribute("aria-label","Search subscriptions");
 search.onkeydown=e=>{if(e.key==="Enter"){subscriptionQuery=search.value.trim();subscriptionPage=1;void load();}};
 const find=button("Search",()=>{subscriptionQuery=search.value.trim();subscriptionPage=1;void load();});
 const clear=button("Clear",()=>{subscriptionQuery="";subscriptionPage=1;void load();});
 const prev=button("Previous",()=>{subscriptionPage--;void load();}),next=button("Next",()=>{subscriptionPage++;void load();});
 prev.disabled=subscriptionPage===1;next.disabled=!data.hasMore;
 $("subscription-content").replaceChildren(node("p","Search subscriptions, review plan totals and manage Stripe renewal. Cancellation is scheduled at period end; it does not remove paid access immediately."),search,find,clear,node("h3","Configured plans"),list,node("h3","Subscription totals"),totals,node("h3","Stripe subscriptions"),subs,prev,node("span"," Page "+subscriptionPage+" "),next);
}

function renderPulseDeckAdmin(data){
 const list=$("pulsedeck-admin-list");if(!list)return;
 list.replaceChildren(...data.subscriptions.map(s=>{
  const status=s.status==="trialing"&&s.ends_at&&new Date(s.ends_at)<=new Date()?"Trial expired":s.status||"Free";
  const source=s.source==="admin"?"Admin grant":s.source==="trial"?"14-day trial":s.source||"No subscription";
  const controls=s.status==="active"&&s.source==="admin"?null:button("Upgrade to Premium",()=>{void change({action:"pulsedeck-grant",email:s.email},"Grant ongoing Pulsedeck Premium access to "+s.email+"? This admin grant does not create a Stripe charge.");});
  return line(s.email,status+" · "+source+" · Ends "+date(s.ends_at),controls);
 }));
 if(!data.subscriptions.length)list.append(node("li","No matching accounts."));
}
$("pulsedeck-grant-form").onsubmit=event=>{event.preventDefault();const email=$("pulsedeck-grant-email").value.trim();void change({action:"pulsedeck-grant",email},"Grant ongoing Pulsedeck Premium access to "+email+"? This admin grant does not create a Stripe charge.");};

function renderMatrix({tiers,cells,features}){
  const table=node("table"),header=table.createTHead().insertRow(),body=table.createTBody();
  table.setAttribute("aria-label","Monthly feature access by subscription tier");
  const edits=new Map(),save=$("matrix-save");
  header.append(node("th","Feature / site policy"));
  for(const tier of tiers){
    const th=node("th",tier.name);
    if(tier.storage_bytes)th.append(node("small",units(tier.storage_bytes)));
    if(tier.draft)th.append(node("small","Draft"));
    header.append(th);
  }
  const app=$("matrix-app"),search=$("matrix-query");
  app.replaceChildren(new Option("All applications",""));
  for(const key of new Set(features.map(f=>f.key.split(".")[0])))app.add(new Option(key,key));
  function update(){
    const invalid=[...edits.values()].some(e=>e.mode==="limited"&&(!Number.isSafeInteger(e.limit)||e.limit<1));
    save.disabled=!edits.size||invalid;
    $("matrix-status").textContent=invalid?"Enter positive whole numbers for limits.":edits.size+" pending changes";
  }
  for(const {key,policy} of features){
    const row=body.insertRow();
    row.dataset.key=key;
    const title=node("th",key.replace("."," · ").replace(/([a-z])([A-Z])/g,"$1 $2"));
    title.scope="row";
    title.append(node("small",policy.mode==="limited"?policy.limit+" / "+policy.period:policy.mode));
    if(key==="transfer.bytes")title.append(node("small","Limits in bytes"));
    row.append(title);
    for(const tier of tiers){
      const td=row.insertCell();
      const existing=cells.find(c=>c.plan_key===tier.plan_key&&c.feature_key===key);
      const initial=!existing?"default":!existing.allowed?"off":existing.monthly_limit==null?"on":"limited";
      const mode=node("select"),limit=node("input");
      for(const [label,value] of [["Default","default"],["On · unlimited","on"],["Off","off"],["Limited","limited"]])mode.add(new Option(label,value));
      const label=tier.name+" "+key;
      mode.setAttribute("aria-label",label);
      limit.setAttribute("aria-label",label+" monthly limit");
      mode.value=initial;
      limit.type="number";limit.min="1";limit.placeholder="Per month";
      limit.value=existing?.monthly_limit??"";
      limit.hidden=initial!=="limited";
      const id=tier.plan_key+":"+key;
      mode.onchange=limit.oninput=()=>{
        limit.hidden=mode.value!=="limited";
        if(mode.value===initial&&(limit.hidden||limit.value===String(existing.monthly_limit)))edits.delete(id);
        else edits.set(id,{tier:tier.plan_key,feature:key,mode:mode.value,limit:limit.hidden?null:Number(limit.value),revision:tier.revision});
        td.classList.toggle("edited",edits.has(id));
        update();
      };
      td.append(mode,limit);
    }
  }
  function filter(){
    for(const row of body.rows)row.hidden=!!app.value&&!row.dataset.key.startsWith(app.value+".")||
      !row.dataset.key.toLowerCase().includes(search.value.toLowerCase().replace(/\s/g,""));
  }
  app.onchange=search.oninput=filter;
  save.onclick=()=>change({action:"matrix",changes:[...edits.values()]},"Save "+edits.size+" changes? Published tiers take effect immediately. Draft tiers remain unpublished.");
  $("matrix-grid").replaceChildren(table);
  filter();update();
}

function dateField(value){
  const input=node("input");
  input.type="datetime-local";
  if(value){
    const instant=new Date(value);
    input.value=new Date(instant.getTime()-instant.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
  return input;
}
const iso=input=>input.value?new Date(input.value).toISOString():null;
function accountPanel(account,{security,notes,storage},apps){
  const panel=node("div");
  panel.className="account-access";
  const id=account.id;
  const status=[];
  if(security.admin_read_only)status.push("Read-only");
  if(security.admin_require_totp)status.push("Authenticator required");
  if(security.admin_reset_required)status.push("Password reset required");
  if(security.admin_blocked_apps.length)status.push(security.admin_blocked_apps.length+" suspended applications");
  if(security.starts_at)status.push("Suspends "+date(security.starts_at));
  if(security.ends_at)status.push("Reinstates "+date(security.ends_at));
  if(status.length)panel.append(node("p",status.join(" · ")));
  function section(title){
    const details=node("details");
    details.append(node("summary",title));
    panel.append(details);
    return details;
  }
  if(!account.isAdministrator){
    const controls=section("Security and application restrictions");
    controls.append(node("p",(account.verified_at?"Verified":"Unverified")+" · Authenticator "+(security.enrolled?"enrolled":"not enrolled")+(security.admin_reset_required?" · Password reset required":"")));
    const options=node("div");
    options.className="controls";
    function check(label,checked,host){
      const input=node("input");
      input.type="checkbox";input.checked=checked;
      host.append(labeledControl(label,input));
      return input;
    }
    const readOnly=check("Read-only access",security.admin_read_only,options);
    const requireTotp=check("Require authenticator",security.admin_require_totp,options);
    const blocks=node("div");
    blocks.className="app-blocks";
    const toggles=apps.map(app=>[app.key,check(app.name,security.admin_blocked_apps.includes(app.key),blocks)]);
    controls.append(options,node("p","Suspend selected applications"),blocks,
      node("p","Read-only blocks account writes except security and sign-out actions. Drive restrictions affect media apps. Sync, Backup and Drive restrictions disconnect sync devices."),
      button("Save restrictions",()=>change({action:"account-policy",id,revision:security.admin_policy_revision,readOnly:readOnly.checked,
        requireTotp:requireTotp.checked,blocked:toggles.filter(([,box])=>box.checked).map(([key])=>key)},
        "Apply restrictions to "+account.email+"? Requiring an authenticator signs out sessions and disconnects devices.")));
    if(!account.suspended_at)controls.append(account.verified_at?
      button("Require password reset",()=>change({action:"account-reset",id},"Sign out all devices, require a new password and email a reset link to "+account.email+"?")):
      button("Resend verification",()=>change({action:"account-verification",id},"Send a new verification link to "+account.email+"?")));
    const schedule=section("Schedule suspension or reinstatement");
    const start=dateField(security.starts_at),end=dateField(security.ends_at);
    const fields=node("div");fields.className="controls";
    if(!account.suspended_at)fields.append(labeledControl("Suspend at",start));
    fields.append(labeledControl("Reinstate at",end),
      button("Save schedule",()=>{
        if(!start.value&&!end.value){notice.textContent="Choose a date first.";return;}
        void change({action:"account-schedule",id,start:iso(start),end:iso(end)},"Schedule this account change for "+account.email+"?");
      }));
    if(security.starts_at||security.ends_at)fields.append(button("Clear schedule",()=>change({action:"account-schedule",id,start:null,end:null},"Cancel the scheduled changes? Current status will stay the same.")));
    schedule.append(node("p","Local time · checked every 30 seconds. Manual suspension or reactivation clears the schedule."),fields);
  }
  const usage=section("Storage breakdown");
  usage.append(node("p","Stored files and versions grouped by file extension, including trash."));
  for(const entry of storage)usage.append(node("p",entry.category+" · "+Number(entry.bytes).toLocaleString()+" bytes"));
  if(!storage.length)usage.append(node("p","No stored files."));
  const support=section("Private support notes ("+notes.length+")");
  const text=node("textarea");
  text.maxLength=2000;text.rows=3;text.placeholder="Add a private note for administrators";
  text.setAttribute("aria-label","Private support note");
  support.append(text,button("Add note",()=>change({action:"account-note",id,note:text.value.trim()},"Save this private note for "+account.email+"?")));
  const list=node("ul");list.className="admin-list";
  for(const note of notes)list.append(line(note.note,(note.author||"Administrator")+" · "+date(note.created_at)));
  support.append(list);
  return panel;
}

async function loadAllAccounts(){
  const loadButton=$("account-load-all");
  loadButton.disabled=true;
  const originalLabel=loadButton.textContent;
  const sequence=loading;
  const filters={q:term,sort:$("account-sort").value,status:$("account-status").value};
  const accounts=[];
  let nextPage=1,hasMore=true,tiers=[];
  loadButton.textContent="Loading accounts…";
  $("account-count").textContent="Loading all matching accounts…";
  try{
    while(hasMore){
      if(sequence!==loading)return;
      const data=await api("accounts?"+new URLSearchParams({...filters,page:nextPage}));
      if(sequence!==loading)return;
      if(nextPage===1)tiers=data.tiers;
      accounts.push(...data.accounts);
      hasMore=!!data.hasMore;
      $("account-count").textContent="Loaded "+accounts.length+" accounts…";
      nextPage++;
      if(nextPage>1001)throw new Error("The account list exceeded the safe 25,000-account load limit. Use search or filters to narrow the list.");
    }
    renderAccounts({accounts,tiers,hasMore:false});
    $("account-count").textContent=accounts.length+" matching accounts · All results loaded";
    loadButton.hidden=true;
  }catch(error){
    notice.textContent="Could not load every account: "+error.message;
    loadButton.disabled=false;
    loadButton.textContent=originalLabel;
  }
}
function renderAccounts(data) {
  $("account-list").replaceChildren(...data.accounts.map(account=>line(account.email,
    [account.display_name,account.suspended_at?"Suspended":account.verified_at?"Active":"Unverified",units(account.used_bytes)+" used","Joined "+date(account.created_at)].filter(Boolean).join(" · "),
    button("Manage",()=>{ selected=account.id; $("account-detail").hidden=true; void load(true); }))));
  const checked=new Set();
  const controls=["suspend","reactivate","revoke-sessions"].map(operation=>button(operation,()=>change({action:"bulk-users",operation,ids:[...checked]},"Apply "+operation+" to "+checked.size+" selected accounts?")));
  const tier=node("select");
  tier.add(new Option("Free · remove manual grant","free"));
  for(const p of data.tiers)tier.add(new Option(p.name,p.plan_key));
  tier.value="";
  const apply=button("Apply to selected",()=>{
    if(!tier.value){notice.textContent="Choose a tier first.";return;}
    void change({action:"bulk-users",operation:"account-tier",ids:[...checked],tier:tier.value},
      "Apply "+tier.selectedOptions[0].text+" to "+checked.size+" accounts? This replaces manual grants and expiry dates. Billing stays unchanged.");
  });
  $("bulk-users").replaceChildren(...controls,labeledControl("Bulk tier",tier),apply);
  controls.push(apply);
  for(const b of controls)b.disabled=true;
  [...$("account-list").children].forEach((row,i)=>{
    const check=node("input");check.type="checkbox";check.setAttribute("aria-label","Select "+data.accounts[i].email);
    check.onchange=()=>{
      if(check.checked)checked.add(data.accounts[i].id);else checked.delete(data.accounts[i].id);
      for(const b of controls)b.disabled=!checked.size;
    };
    row.prepend(check);
  });
  if (!data.accounts.length) $("account-list").append(node("li","No matching accounts."));
  pagination("account",page,data.hasMore);
  $("account-load-all").hidden=!data.hasMore;
  $("account-load-all").disabled=false;
  if (!selected) $("account-detail").hidden = true;
  $("account-count").textContent=data.accounts.length+" accounts on this page";
}
function labeledControl(label,control) {
  const wrapper = node("label",label+" ");
  wrapper.append(control);
  return wrapper;
}
function accessEditor(account,access) {
  const panel=node("div");
  panel.className="account-access";
  const tier=node("select");
  tier.append(new Option("Free · no manual grant","free"));
  for(const plan of access.tiers) {
    tier.append(new Option(plan.name+(plan.storage_bytes?" · "+units(plan.storage_bytes):""),plan.plan_key));
  }
  if(access.tier!=="free"&&!access.tiers.some(p=>p.plan_key===access.tier)){
    tier.append(new Option(access.tier+" (retired)",access.tier));
  }
  tier.value=access.tier;
  const expires=dateField(access.expires);
  const previous=expires.value;
  const save=button("Apply tier",()=>change({action:"account-tier",id:account.id,tier:tier.value,expires:tier.value==="free"?null:iso(expires)},
    (tier.value==="free"?"Remove the manual tier from ":"Grant "+tier.selectedOptions[0].text+" to ")+account.email+"? Billing stays unchanged."));
  save.disabled=true;
  tier.onchange=expires.oninput=()=>{
    expires.disabled=tier.value==="free";
    save.disabled=tier.value===access.tier&&expires.value===previous;
  };
  tier.onchange();
  const tierRow=node("div");
  tierRow.className="controls";
  tierRow.append(labeledControl("Manual tier",tier),labeledControl("Expiry · local time",expires),save);
  panel.append(node("h3","Membership"),tierRow,
    node("p","Active bundles · "+(access.bundles.join(", ")||"None")),
    node("small","Leave expiry blank for ongoing access. Manual grants have no charge. Free removes only this grant. Paid plans, trials, gifts and storage overrides stay in place."),
    node("h3","Feature access"));
  const feature=node("select"),setting=node("select"),info=node("p");
  const label=key=>key.replace("."," · ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,c=>c.toUpperCase());
  for(const item of access.features) feature.append(new Option(label(item.key),item.key));
  setting.append(new Option("Default","default"),new Option("On","on"),new Option("Off","off"));
  const apply=button("Apply setting",()=>change({action:"account-feature",id:account.id,feature:feature.value,mode:setting.value},
    "Set "+label(feature.value)+" to "+setting.value+" for "+account.email+"?"));
  function showSetting() {
    const item=access.features.find(f=>f.key===feature.value);
    const current=item.override===null?"default":item.override?"on":"off";
    setting.value=current;
    info.textContent="Site policy · "+item.policy+" / Account setting · "+current;
    apply.disabled=true;
    setting.onchange=()=>apply.disabled=setting.value===current;
  }
  feature.onchange=showSetting;
  showSetting();
  const row=node("div");
  row.className="controls";
  row.append(labeledControl("Feature",feature),labeledControl("Access",setting),apply);
  panel.append(row,info,node("small","Default follows the plan and site policy. On removes the shared allowance for this feature. Site-wide blocks still apply."));
  const overrides=node("div");
  overrides.className="controls";
  for(const item of access.features.filter(f=>f.override!==null)) {
    overrides.append(button(label(item.key)+(item.override?" · On":" · Off"),()=>{
      feature.value=item.key;
      showSetting();
      setting.focus();
    }));
  }
  panel.append(overrides);
  return panel;
}

function renderAccount({account,access,extras,apps,sessions,devices,transfers,activity,subscriptions,deletion},focus) {
  $("account-detail").hidden = false;
  $("detail-heading").textContent = account.email;
  if(focus)$("detail-heading").focus();
  const actions=node("div");actions.className="controls";
  const current = node("p", (account.suspended_at?"Suspended · ":"") + units(account.used_bytes) + " used of " + units(account.limit_bytes) + " · " + sessions + " active sessions");
  actions.append(button("Audit history",()=>openAudit(account.email)));
  if(!account.isAdministrator) {
    const suspended = Boolean(account.suspended_at);
    actions.append(button(suspended?"Reactivate":"Suspend account",()=>change({action:suspended?"reactivate":"suspend",id:account.id},
      suspended?null:"Suspend this account? Existing sessions and connected Windows devices will be signed out.")),
      button("Sign out sessions",()=>change({action:"revoke-sessions",id:account.id},"Sign this account out of all web sessions?")));
  }
  const quota=node("form");quota.className="controls";
  const allowance=node("input");allowance.type="number";allowance.min="1";allowance.max="10000";allowance.required=true;
  allowance.value=account.override_limit_bytes === null ? "" : String(Number(account.override_limit_bytes)/1024**3);
  const save=node("button","Save quota");save.type="submit";
  quota.append(labeledControl("Storage quota override (GiB)",allowance),save,
    button("Use plan allowance",()=>change({action:"quota",id:account.id,gib:null},"Remove the override and use this account’s plan allowance?")));
  quota.onsubmit=event=>{event.preventDefault();void change({action:"quota",id:account.id,gib:Number(allowance.value)});};
  const plan=node("form");plan.className="controls";
  if(account.managed_office) plan.append(node("p","Office plan is managed through Stripe."));
  else {
    const picker=node("select");
    picker.append(new Option("Standard","standard"),new Option("Premium","premium"));
    picker.value=account.office_plan;
    const savePlan=node("button","Save Office plan");savePlan.type="submit";
    plan.append(labeledControl("Office plan",picker),savePlan);
    plan.onsubmit=event=>{event.preventDefault();void change({action:"office-plan",id:account.id,plan:picker.value});};
  }
  const deviceList=node("ul");deviceList.className="admin-list";
  for(const device of devices)deviceList.append(line(device.name,device.platform+" · Last seen "+date(device.last_seen_at),
    account.isAdministrator?null:button("Disconnect",()=>change({action:"revoke-device",id:account.id,device:device.id},"Disconnect this device?"))));
  if(!devices.length)deviceList.append(node("li","No connected devices."));
  const transferList=node("ul");transferList.className="admin-list";
  for(const transfer of transfers)transferList.append(line("Transfer "+transfer.id.slice(0,8),"Expires "+date(transfer.expires_at)+" · "+transfer.download_count+" downloads",
    button("Revoke link",()=>change({action:"revoke-transfer",id:account.id,transfer:transfer.id},"Revoke this transfer link?"))));
  if(!transfers.length)transferList.append(node("li","No active transfers."));
  const history=node("ul");history.className="admin-list";for(const e of activity||[])history.append(line(e.action,date(e.created_at)));const billing=node("ul");billing.className="admin-list";for(const s of subscriptions||[])billing.append(line(s.plan_key,s.status+" · "+date(s.updated_at)));const invoices=node("ul");invoices.className="admin-list";const invoiceButton=button("Load Stripe invoices",async()=>{try{const data=await api("invoices?"+new URLSearchParams({id:account.id}));invoices.replaceChildren(...data.invoices.map(i=>line(i.id,i.status+" · "+(i.amountPaid/100).toFixed(2)+" "+i.currency.toUpperCase()+" · "+date(i.created*1000))));if(!data.invoices.length)invoices.append(node("li","No invoices."));}catch(e){notice.textContent=e.message;}});const deletionControls=node("div");if(!account.isAdministrator){if(deletion)deletionControls.append(node("p","Pending deletion review: "+deletion.reason),button("Cancel request",()=>change({action:"cancel-deletion",id:account.id},"Cancel deletion request?")));else{const reason=node("input");reason.placeholder="Reason for deletion review";deletionControls.append(reason,button("Request deletion review",()=>change({action:"request-deletion",id:account.id,reason:reason.value},"Record a deletion request? No files will be deleted.")));}}
 $("account-controls").replaceChildren(current,actions,accessEditor(account,access),accountPanel(account,extras,apps),quota,plan,node("h3","Free trial"),button("Grant one-time trial",()=>change({action:"trial-grant",id:account.id},"Grant a free trial without charging this account?")),button("Revoke trial",()=>change({action:"trial-revoke",id:account.id},"End this account’s free trial?")),node("h3","Storage subscriptions"),billing,invoiceButton,invoices,node("h3","Account activity"),history,node("h3","Deletion review"),deletionControls,node("h3","Connected devices"),deviceList,node("h3","Active transfers"),transferList);
}
function auditRow(event) {
  const labels = {"admin.tier":"Manual tier","admin.feature":"Feature access","admin.service":"Service status","admin.quota":"Storage quota","office.plan":"Office plan",
    "admin.suspend":"Account suspended","admin.reactivate":"Account reactivated","admin.revoke-sessions":"Sessions signed out",
    "admin.revoke-device":"Device disconnected","admin.revoke-transfer":"Transfer revoked"};

    const [action,target,...rest] = event.action.split(":");
    const value=rest.join(":");
    const detail = [event.target_email || target,value].filter(Boolean);
    if(action==="admin.quota" && value)detail[1]=value==="plan"?"Plan allowance":units(value);
    return line((labels[action]||action)+" · "+detail.join(" · "), (event.actor||"Unknown administrator")+" · "+date(event.created_at));
}
function renderAudit(data) {
  $("audit-list").replaceChildren(...data.events.map(auditRow));
  if (!data.events.length) $("audit-list").append(node("li","No matching admin changes."));
  pagination("audit",auditPage,data.hasMore);
}

function renderMusicAdmin(data){
 $("music-stats").replaceChildren(...["ok","broken","unsupported","suspect","unverified"].map(key=>{const card=node("div");card.append(node("dt",key),node("dd",String(data.stats.find(s=>s.status===key)?.count||0)));return card;}));
 $("music-flags").replaceChildren(...data.services.map(s=>line(s.name,s.paused?"Paused":"Available",button(s.paused?"Enable":"Pause",()=>change({action:"service",service:s.id,paused:!s.paused},"Change "+s.name+" availability?")))));
 $("music-actions").replaceChildren(...[["scan","Scan audio library"],["artwork","Extract embedded artwork"],["deep","Full audio integrity scan"],["metadata","Fill missing metadata"],["repair","Repair library index"]].map(([kind,label])=>button(label,()=>change({action:"music-job",kind},"Queue "+label+"? Original audio files will not be changed."))));
 $("music-jobs").replaceChildren(...data.jobs.map(j=>line(j.kind+" · "+j.state,j.scanned+" scanned · "+j.issues+" issues · "+date(j.updated_at)+(j.error?" · "+j.error:""),button(["queued","running"].includes(j.state)?"Cancel":"Retry",()=>change({action:"music-job-control",id:j.id,operation:["queued","running"].includes(j.state)?"cancel":"retry"},"Change background job state?")))));
 const settings=data.settings||{};for(const [key,label] of [["scheduled","Daily library scans"],["uploads","Automatic missing metadata"]])$("music-actions").append(button(label+": "+(settings[key]?"On":"Off"),()=>change({action:"music-settings",scheduled:key==="scheduled"?!settings.scheduled:!!settings.scheduled,uploads:key==="uploads"?!settings.uploads:!!settings.uploads},"Change automatic maintenance settings?")));

 $("music-actions").append(button("Download complete diagnostic report",async()=>{try{const rows=[];let cursor=null;do{const data=await api("music-report"+(cursor?"?after="+encodeURIComponent(cursor):""));rows.push(...data.rows);cursor=data.next;}while(cursor);const escape=value=>'"'+String(value??"").replace(/^[=+@\-\t\r\n]/,m=>"'"+m).replaceAll('"','""')+'"';const csv=[["File ID","Name","Status","Detail","Checked"],...rows.map(d=>[d.file_id,d.name,d.status,d.detail,d.checked_at])].map(row=>row.map(escape).join(",")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="onedock-music-diagnostics.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){notice.textContent=e.message;}}));
 const selected=new Set();const bulk=button("Repair selected tracks",()=>change({action:"music-job",kind:"repair",ids:[...selected]},"Recheck selected tracks and fill missing metadata? Original audio is preserved."));bulk.disabled=true;const extra=[button("Restore selected from verified versions",()=>change({action:"music-job",kind:"recover",ids:[...selected]},"Restore verified previous versions? Current versions are preserved.")),...["mp3","flac","wav"].map(format=>button("Convert selected to "+format.toUpperCase(),()=>change({action:"music-job",kind:"convert",format,ids:[...selected]},"Create converted copies?")))];for(const b of extra)b.disabled=true;$("music-actions").append(bulk,...extra);
 $("music-issues").replaceChildren(...data.diagnostics.map(d=>{const row=line(d.status+" · "+(d.name||d.file_id),d.detail+" · "+date(d.checked_at),button("Repair",()=>change({action:"music-job",kind:"repair",ids:[d.file_id]},"Recheck this track and fill missing metadata?")));const check=node("input");check.type="checkbox";check.setAttribute("aria-label","Select "+(d.name||d.file_id));check.onchange=()=>{if(check.checked)selected.add(d.file_id);else selected.delete(d.file_id);bulk.disabled=!selected.size;for(const b of extra)b.disabled=!selected.size;};row.prepend(check);return row;}));
 if(!data.diagnostics.length)$("music-issues").append(node("li","No recorded issues. Run a scan to check the library."));
}

let mediaThumbnailBatchRunning=false;
async function processMediaThumbnailBatch(batch){
 if(mediaThumbnailBatchRunning||!batch?.items?.length)return;
 mediaThumbnailBatchRunning=true;let continueBatch=false;
 try{
  for(const item of batch.items){
   try{
    const binary=atob(item.source),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const type=({jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",avif:"image/avif"})[item.name.split(".").pop().toLowerCase()];
    const bitmap=await createImageBitmap(new Blob([bytes],{type:type||"application/octet-stream"}));
    try{
     const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement("canvas");
     canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
     const context=canvas.getContext("2d");if(!context)throw Error("Canvas unavailable");
     context.drawImage(bitmap,0,0,canvas.width,canvas.height);
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",.72));
     if(!blob||blob.type!=="image/webp"||blob.size>65536)throw Error("WebP thumbnail encoding failed");
     const raw=new Uint8Array(await blob.arrayBuffer());let encoded="";for(let i=0;i<raw.length;i+=0x8000)encoded+=String.fromCharCode(...raw.subarray(i,i+0x8000));
     await api("action",{action:"media-thumbnail-save",jobId:batch.jobId,id:item.id,version:item.version,thumbnail:btoa(encoded)});
    }finally{bitmap.close();}
   }catch(error){notice.textContent="Thumbnail regeneration paused: "+(error.message||"image processing failed");return;}
  }
  continueBatch=true;
 }finally{mediaThumbnailBatchRunning=false;if(continueBatch)void load(false);}
}
function renderMediaAdmin(data){
 const t=data.totals||{},h=data.health||{};
 const cards=[["Photos in library",t.photos||0],["Photo storage",units(t.photo_bytes||0)],["Broken media references",h.broken||0],["Missing or stale thumbnails",h.thumbnails_missing_or_stale||0],["Unsupported storage provider",h.unsupported_provider||0],["All active files",t.files||0]];
 $("media-stats").replaceChildren(...cards.map(([label,value])=>{const c=node("div");c.append(node("dt",label),node("dd",String(value)));return c;}));
 $("media-features").replaceChildren(...data.features.map(f=>line(f.key,f.enabled?"Enabled":"Disabled",button(f.enabled?"Disable":"Enable",()=>change({action:"media-feature",key:f.key,enabled:!f.enabled},"Change "+f.key+"?")))));
 $("media-actions").replaceChildren(button("Scan photo library",()=>change({action:"media-job",kind:"scan"},"Scan all active photos and thumbnails?")),button("Repair media index",()=>change({action:"media-job",kind:"repair"},"Run safe media reference repair? Original files will not be changed.")),button("Queue thumbnail regeneration",()=>change({action:"media-job",kind:"regenerate"},"Queue thumbnail regeneration?")));
 $("media-jobs").replaceChildren(...data.jobs.map(j=>line(j.kind+" · "+j.state,(j.processed||0)+" / "+(j.total||0)+" processed · "+(j.issues||0)+" issues · "+date(j.updated_at)+(j.error?" · "+j.error:""),button(["queued","running"].includes(j.state)?"Cancel":"Retry",()=>change({action:"media-job-control",id:j.id,operation:["queued","running"].includes(j.state)?"cancel":"retry"},"Change media job state?")))));
 if(!data.jobs.length)$("media-jobs").append(node("li","No media processing jobs yet."));
 $("media-formats").replaceChildren(...data.formats.map(f=>line(String(f.format||"Unknown").toUpperCase(),f.files+" photos")));
 $("media-issues").replaceChildren(...data.issues.map(d=>line(d.name||d.file_id,d.status+" · "+d.detail+" · "+date(d.checked_at))));
 if(!data.issues.length)$("media-issues").append(node("li","No recorded media issues. Run a scan to check the library."));
 const history=$("media-history");if(history){history.replaceChildren(...(data.history||[]).map(s=>line(date(s.captured_at),s.photos+" photos · "+units(s.photo_bytes)+" · "+s.broken+" broken · "+s.missing_thumbnails+" thumbnails missing")));if(!data.history?.length)history.append(node("li","Historical metrics will appear after the first scheduled snapshot."));}
 if(data.thumbnailBatch?.items?.length)void processMediaThumbnailBatch(data.thumbnailBatch);
}

function renderStorageAdmin(data){
 const stats=[["Stored objects",data.totals.objects],["Total storage",units(data.totals.bytes)],["Non-R2 objects",data.totals.non_r2_objects],["Quota records needing reconciliation",data.quotaDrift]];
 $("storage-admin-stats").replaceChildren(...stats.map(([label,value])=>{const card=node("div");card.append(node("dt",label),node("dd",String(value)));return card;}));
 const config=$("storage-provider-config");
 config.replaceChildren(...(data.providerConfig||[]).map(p=>{
  const card=node("article");card.className="admin-card";
  card.append(node("h4",p.name),node("p",p.configured?"Configuration complete":"Configuration incomplete"));
  const list=node("ul");
  for(const key of p.environment){const item=node("li",key);list.append(item);}
  card.append(list,node("small",p.configured?"All required server-side values are present. Connection and bucket permissions still need to be verified.":"Add the four listed environment variables to the API service. Keep secret values out of the admin UI."));
  return card;
 }));
 $("storage-provider-note").textContent="Cloudflare R2 and Backblaze B2 are both supported as S3-compatible configuration targets. Existing uploads continue using the currently wired storage backend; provider switching, failover and migration are not enabled by this status panel.";
 $("storage-providers").replaceChildren(...data.providers.map(p=>line(p.provider,p.objects+" objects · "+units(p.bytes))));
 $("storage-largest").replaceChildren(...data.largest.map(p=>line(p.email,units(p.object_bytes)+" stored · quota used "+units(p.used_bytes)+" / "+units(p.override_limit_bytes||p.limit_bytes))));
 $("storage-quota-drift").textContent=data.quotaDrift?data.quotaDrift+" account quota counters differ from object totals. Review before making manual changes.":"Quota counters match stored object totals.";
}

function renderInfrastructure(data){
 const statItems=[
  ["Database size",units(data.database.database_bytes),"Current database footprint"],
  ["Connections",data.database.connections+" / "+data.database.max_connections,"Current / configured maximum"],
  ["Active queries",data.database.active_queries,"Queries running now"],
  ["Developer API keys",data.apiKeys.active+" active of "+data.apiKeys.total,"Non-revoked keys"],
  ["Enterprise workspaces",data.enterprise.total,"Workspaces created"],
  ["Integrity findings",data.findings.reduce((n,x)=>n+Number(x.count),0),"Unresolved storage issues"]
 ];
 $("infra-stats").replaceChildren(...statItems.map(([label,value,hint])=>{const card=node("div");card.className="infra-stat";card.append(node("dt",label),node("dd",String(value)),node("small",hint));return card;}));
 const definitions=[
  ["admin.feature_toggles","Feature access","Manage central feature availability."],
  ["admin.storage_controls","Storage controls","Advanced storage administration."],
  ["admin.background_jobs","Background jobs","Manage background processing features."],
  ["admin.integrity_scans","Integrity scans","Allow automated storage integrity checks."],
  ["admin.infrastructure_metrics","Infrastructure metrics","Enable infrastructure performance monitoring."],
  ["admin.database_diagnostics","Database diagnostics","Allow database performance diagnostics."],
  ["admin.enterprise","Enterprise workspaces","Enable enterprise administration."],
  ["admin.developer_api","Developer API","Enable public developer API access."],
  ["admin.integrations","Third-party integrations","Enable connected application integrations."]
 ];
 const existing=new Map(data.toggles.map(x=>[x.key,x]));
 const search=$("infra-toggle-search"),filter=$("infra-toggle-filter"),list=$("infra-toggles");
 const draw=()=>{
  const query=search.value.trim().toLowerCase(),mode=filter.value;
  const visible=definitions.filter(([key,name,description])=>{
   const current=existing.get(key)||{enabled:false,tier:"premium"};
   return (!query||(key+" "+name+" "+description).toLowerCase().includes(query))&&(mode==="all"||(mode==="enabled"&&current.enabled)||(mode==="disabled"&&!current.enabled));
  });
  list.replaceChildren(...visible.map(([key,name,description])=>{
   const current=existing.get(key)||{enabled:false,tier:"premium",description};
   const card=node("article");card.className="infra-toggle-card";
   const title=node("h4",name),help=node("p",description);
   const enabled=node("input");enabled.type="checkbox";enabled.checked=!!current.enabled;
   const tier=node("select");for(const value of ["free","premium","enterprise"])tier.add(new Option(value[0].toUpperCase()+value.slice(1),value));tier.value=current.tier||"premium";
   const state=node("span",enabled.checked?"Enabled":"Disabled");state.className="infra-toggle-state";
   enabled.onchange=()=>{state.textContent=enabled.checked?"Enabled":"Disabled";state.dataset.enabled=String(enabled.checked);};
   state.dataset.enabled=String(enabled.checked);
   const save=button("Save changes",()=>change({action:"infrastructure-toggle",key,enabled:enabled.checked,tier:tier.value,description:current.description||description},"Save "+name.toLowerCase()+" settings?"));
   const fields=node("div");fields.className="infra-toggle-fields";
   fields.append(labeledControl("Status",enabled),labeledControl("Required membership",tier));
   card.append(title,help,state,fields,save);return card;
  }));
  $("infra-toggle-count").textContent=visible.length+" of "+definitions.length+" controls";
  if(!visible.length)list.append(node("p","No infrastructure controls match this search."));
 };
 search.oninput=draw;filter.onchange=draw;draw();
 $("infra-jobs").replaceChildren(...data.jobs.map(x=>line(x.state,x.count+" jobs · "+x.scanned+" items scanned · "+x.issues+" issues")));
 if(!data.jobs.length)$("infra-jobs").append(node("li","No background job records."));
 $("infra-findings").replaceChildren(...data.findings.map(x=>line(x.finding,x.count+" unresolved")));
 if(!data.findings.length)$("infra-findings").append(node("li","No unresolved findings."));
 $("infra-tables").replaceChildren(...data.tables.map(x=>line(x.table_name,Number(x.live_rows).toLocaleString()+" rows · "+Number(x.dead_rows).toLocaleString()+" dead tuples · "+x.seq_scan+" sequential scans · "+x.idx_scan+" index scans")));
 $("infra-advanced").textContent="Integrations: "+(data.integrations.length?data.integrations.map(x=>x.status+": "+x.count).join(" · "):"No integration records")+" · Enterprise workspaces: "+data.enterprise.total;
 $("infra-worker-status").textContent=data.backgroundPaused?"Paused":"Running";
 $("infra-worker-status").dataset.state=data.backgroundPaused?"paused":"running";
 $("infra-worker").replaceChildren(node("p",data.backgroundPaused?"Music background processing is paused.":"Music background processing is running."),button(data.backgroundPaused?"Resume music processing":"Pause music processing",()=>change({action:"music-background-jobs-pause",paused:!data.backgroundPaused},data.backgroundPaused?"Resume music processing? Queued jobs will start again.":"Pause music processing? The current batch may finish.")));
 $("infra-scan").onclick=async()=>{const b=$("infra-scan");b.disabled=true;$("infra-scan-result").textContent="Scanning…";try{const result=await api("action",{action:"infrastructure-scan"});$("infra-scan-result").textContent="Scan complete · "+result.missingVersions+" files without versions · "+result.unreferencedObjects+" unreferenced storage objects.";await load();}catch(e){$("infra-scan-result").textContent=e.message;}finally{b.disabled=false;}};
 $("infra-refresh").onclick=()=>load();
}


async function renderStudentVerifications(sequence){
 const list=$("student-verification-list"),filter=$("student-verification-filter");
 if(!filter.dataset.bound){filter.onchange=()=>load();$("student-verification-refresh").onclick=()=>load();filter.dataset.bound="true";}
 list.replaceChildren(node("p","Loading submissions…"));
 try{
  const data=await api("student-verifications?status="+encodeURIComponent(filter.value));
  if(sequence!==loading)return;
  list.replaceChildren();
  if(!data.submissions.length){list.append(node("p","No submissions in this queue."));return;}
  for(const item of data.submissions){
   const card=node("article");card.className="admin-card";
   const details=item.details||{};
   card.append(node("h3",item.email),node("p","Institution: "+(details.institutionName||"Not supplied")),
    node("p","Institution email: "+item.institutionEmail),
    node("p","Course: "+(details.course||"Not supplied")),
    node("p","Expected graduation: "+(details.graduationYear||"Not supplied")),
    node("p","Institution email verified: "+(item.emailVerifiedAt?date(item.emailVerifiedAt):"Not independently verified")),
    node("p","Submitted: "+date(item.submittedAt)),node("p","Status: "+item.status));
   const docs=node("div");docs.className="controls";
   for(const [label,url] of [["Student ID",item.studentIdUrl],["Selfie",item.selfieUrl]]){
    const wrap=node("div");wrap.append(node("h4",label));
    if(url){const link=node("a","Open private "+label.toLowerCase());link.href=url;link.target="_blank";link.rel="noopener noreferrer";wrap.append(link);}
    else wrap.append(node("p","Private file preview unavailable."));
    docs.append(wrap);
   }
   card.append(docs);
   if(item.status==="pending"){
    const reason=node("textarea");reason.placeholder="Reason for rejection (required only when rejecting)";reason.maxLength=500;reason.rows=3;
    card.append(reason,button("Approve student discount",()=>change({action:"student-verification-review",id:item.id,status:"approved"},"Approve this student's discount eligibility?")),
      button("Reject submission",()=>{if(!reason.value.trim()){notice.textContent="Enter a rejection reason first.";reason.focus();return;}void change({action:"student-verification-review",id:item.id,status:"rejected",reason:reason.value.trim()},"Reject this student verification?");}));
   }else if(item.rejectionReason)card.append(node("p","Rejection reason: "+item.rejectionReason));
   list.append(card);
  }
 }catch(error){if(sequence===loading)list.replaceChildren(node("p","Could not load student submissions: "+error.message));}
}



async function load(focus=false) {
  const sequence = ++loading;
  const current = view;
  $("console").setAttribute("aria-busy","true");
  try {
    if(["announcements","analytics","permissions","history"].includes(current)){
      await operations(current,api,change,()=>load(),()=>sequence===loading);
    } else if(["homepage","dashboard","branding"].includes(current)){
      const data=await api(current);
      if(sequence===loading)renderEditor(current,data,change,confirmAdmin);
    } else if(current==="matrix"){
      const data=await api("matrix");
      if(sequence===loading)renderMatrix(data);
    } else if(current==="infrastructure"){
      const data=await api("infrastructure");
      if(sequence===loading)renderInfrastructure(data);
    } else if(current==="storage-admin"){
      const data=await api("storage-admin");
      if(sequence===loading)renderStorageAdmin(data);
    } else if(current==="student-verifications"){
      await renderStudentVerifications(sequence);
    } else if(current==="media-admin"){
      const data=await api("media-admin");
      if(sequence===loading)renderMediaAdmin(data);
    } else if(current==="ad-rail"){
      const data=await api("ad-rail");
      if(sequence===loading)renderAdRail(data);
    } else if(current==="navigation"){
      const data=await api("navigation");
      if(sequence===loading)renderNavigation(data);
    } else if (current === "flow") await refreshFlow();
    else if (current === "accounts") {
      const data = await api("accounts?"+new URLSearchParams({page,q:term,sort:$("account-sort").value,status:$("account-status").value}));
      if(sequence!==loading)return;
      renderAccounts(data);
      if(selected){
        const details=await api("account?"+new URLSearchParams({id:selected}));
        if(sequence===loading)renderAccount(details,focus);
      }
    } else if(current==="subscriptions"){const data=await api("subscriptions?"+new URLSearchParams({page:subscriptionPage,q:subscriptionQuery}));const catalogue=await api("subscription-catalogue");const pulse=await api("pulsedeck-subscriptions");if(sequence===loading){renderSubscriptions(data);renderPulseDeckAdmin(pulse);renderPlanBuilder(catalogue.plans,catalogue.features,catalogue.featureKeys);void renderSharedAccess(sequence);const trial=await api("trial-policy");if(sequence===loading){renderTrialPolicy(trial);void loadPromotionRevenue(sequence);renderSubscriberVerification();void renderFeatureAnalytics(sequence);}}
    } else if(current==="deletions"){const data=await api("deletions");if(sequence===loading&&!data.requests.length)$("deletion-list").replaceChildren(node("li","No pending requests."));else if(sequence===loading)$("deletion-list").replaceChildren(...data.requests.map(r=>line(r.email,r.reason+" · "+date(r.requested_at),button("Cancel request",()=>change({action:"cancel-deletion",id:r.owner_id},"Cancel deletion request?")))));
    } else if(current==="convert"){const data=await api("convert");if(sequence===loading){$("convert-stats").replaceChildren(...[["Reporting accounts",data.usage.accounts],["Completed conversions",data.usage.completed],["Input processed",units(data.usage.input)],["Output produced",units(data.usage.output)]].map(([label,value])=>{const card=node("div");card.append(node("dt",label),node("dd",String(value)));return card;}));$("convert-flags").replaceChildren(...[["convert","Convert",data.paused],["convertPremium","Convert Premium",data.premiumPaused]].map(([service,label,paused])=>line(label,paused?"Paused":"Available",button(paused?"Resume":"Pause",()=>change({action:"service",service,paused:!paused},paused?null:"Pause "+label+"?")))));}}
    else if(current==="music"){const data=await api("music");if(sequence===loading)renderMusicAdmin(data);
    } else if (current === "audit") {
      const data=await api("audit?"+new URLSearchParams({page:auditPage,q:auditTerm}));
      if(sequence===loading)renderAudit(data);
    } else {
      const data=await api("overview");
      if(sequence===loading)renderOverview(data);
    }
  } catch (error) {
    if(sequence===loading)notice.textContent=error.message;
  } finally {if(sequence===loading)$("console").setAttribute("aria-busy","false");}
}
function dirtyMenu(){
  const section=$(view);
  return !!section&&section.dataset.dirty==="true"||view==="navigation"&&!$("menu-save").disabled||view==="matrix"&&!!$("matrix-grid").querySelector(".edited");
}
window.addEventListener("beforeunload",event=>{
  if(dirtyMenu()){event.preventDefault();event.returnValue=true;}
});
for(const tab of tabs)tab.onclick=async()=>{
  const target=$(tab.dataset.view);
  if(!allowed(tab.dataset.view)||!target){
    notice.textContent="This admin section is not available. Refresh the page or contact the deployment owner.";
    return;
  }
  if(dirtyMenu()&&!await confirmAdmin("Discard unsaved changes?")){
    more.value=view;
    return;
  }
  $(view).dataset.dirty="false";
  $("menu-save").disabled=true;
  view=tab.dataset.view;
  more.value = tabs.indexOf(tab)>=3 ? view : "";
  history.replaceState(null,"","#"+view);
  notice.textContent="";
  for(const item of tabs){
    const active=item===tab;
    item.setAttribute("aria-pressed",String(active));
    const section=$(item.dataset.view);
    if(section)section.hidden=!active;
  }
  void load();
};
$("account-sort").onchange=$("account-status").onchange=()=>{page=1;selected="";void load();};
$("search").onsubmit=event=>{event.preventDefault();page=1;term=$("query").value.trim();selected="";void load();};
$("account-prev").onclick=()=>{if(page>1)page--;selected="";void load();};
$("account-next").onclick=()=>{page++;selected="";void load();};
$("account-load-all").onclick=()=>void loadAllAccounts();
$("audit-prev").onclick=()=>{if(auditPage>1)auditPage--;void load();};
$("audit-next").onclick=()=>{auditPage++;void load();};

const adminLogin=$("admin-login"),adminLoginForm=$("admin-login-form"),adminLoginMessage=$("admin-login-message"),adminLoginSubmit=$("admin-login-submit");
adminLoginForm.onsubmit=async event=>{
  event.preventDefault();
  adminLoginSubmit.disabled=true;
  adminLoginMessage.textContent="Signing in…";
  const fields={identifier:$("admin-login-email").value.trim(),password:$("admin-login-password").value};
  const code=adminLoginForm.querySelector('input[name="code"]');
  if(code)fields.code=code.value.trim();
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{
    const response=await fetch("/api/account/login",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(fields),signal:controller.signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||"Sign in failed ("+response.status+").");
    if(data.twoFactorRequired){
      if(!code){
        const label=node("label","Authenticator code");
        const input=node("input");
        input.name="code";input.inputMode="numeric";input.autocomplete="one-time-code";input.pattern="[0-9]{6}";input.maxLength=6;input.required=true;
        label.append(input);adminLoginForm.insertBefore(label,adminLoginSubmit);
      }
      adminLoginMessage.textContent="Enter the six-digit code from your authenticator app.";
      adminLoginForm.querySelector('input[name="code"]').focus();
      return;
    }
    adminLoginMessage.textContent="Signed in. Checking administrator permissions…";
    const access=await api("capabilities");
    grant=access;
    if(!grant.owner&&!grant.roles?.length)throw new Error("This account does not have administrator permissions.");
    location.reload();
  }catch(error){
    adminLoginMessage.textContent=error.name==="AbortError"?"Sign in timed out. Please try again.":error.message;
  }finally{
    clearTimeout(timeout);
    adminLoginSubmit.disabled=false;
  }
};
try {
  grant=await api("capabilities");
  adminLogin.hidden=true;
  for(const [index,tab] of tabs.entries()){
    tab.hidden=!allowed(tab.dataset.view);
    if(index>=3&&!tab.hidden)more.add(new Option(tab.textContent,tab.dataset.view));
  }
  if(!grant.owner)$("console").classList.add("delegated");
  $("access-status").textContent=grant.owner?"":"Delegated access · "+grant.roles.join(", ");
  $("console").hidden=false;
  const initial=tabs.find(t=>!t.hidden&&t.dataset.view===location.hash.slice(1))||tabs.find(t=>!t.hidden);
  initial.click();
} catch(error) {
  const access=$("access-status");
  if(error.status===401) {
    access.textContent="Please sign in with your OneDock administrator account.";
    adminLogin.hidden=false;
  } else {
    access.textContent=error.message;
    adminLogin.hidden=false;
  }
}

$("admin-refresh").onclick=async()=>{
  if(dirtyMenu()&&!await confirmAdmin("Discard unsaved changes and reload?"))return;
  notice.textContent="";
  void load();
};

function renderPlanBuilder(plans,features=[],keys=[]){
 const panel=node("section");panel.className="admin-card";
 const list=node("ul");list.className="admin-list";
 const editor=node("div");
 function edit(p){
 const form=node("form");form.className="controls";
 const service=node("select");for(const s of ["drive","office","photos","bundle","music","videos","backup","transfer","sync","vault","ai"])service.add(new Option(s,s));
 service.value=p?.service||"bundle";service.disabled=!!p;
 const field=(value,type="text")=>{const el=node("input");el.type=type;el.value=value??"";return el;};
 const key=field(p?.plan_key),name=field(p?.name),description=node("textarea"),currency=node("select");
 key.disabled=!!p;key.required=true;key.pattern="[a-z][a-z0-9_-]{0,39}";name.required=true;name.maxLength=100;description.maxLength=1000;description.value=p?.description||"";
 for(const cur of ["USD","GBP","EUR"])currency.add(new Option(cur,cur));currency.value=p?.currency||"USD";
 const storage=field(p?.storage_bytes==null?"":Number(p.storage_bytes)/1024**3,"number"),monthly=field(p?.monthly_minor==null?"":p.monthly_minor/100,"number"),annual=field(p?.annual_minor==null?"":p.annual_minor/100,"number");
 for(const el of [storage,monthly,annual])el.min="0";storage.step="1";monthly.step=annual.step="0.01";
 for(const el of [currency,storage,monthly,annual])el.disabled=!!p&&!p.draft&&!(p.service==='bundle'&&!p.enabled);
 const save=node("button","Save plan");save.type="submit";
 for(const [label,el] of [["Application",service],["Plan key",key],["Display name",name],["Description",description],["Currency",currency],["Storage (GiB)",storage],["Monthly price",monthly],["Annual price",annual]])form.append(labeledControl(label,el));
 form.append(save,button("Close",()=>editor.replaceChildren()));
 const amount=(el,scale)=>el.value===""?null:Math.round(Number(el.value)*scale);
 form.onsubmit=e=>{e.preventDefault();void change({action:"subscription-plan-save",service:service.value,planKey:key.value,name:name.value,description:description.value,currency:currency.value,storageGib:amount(storage,1),monthlyMinor:amount(monthly,100),annualMinor:amount(annual,100),revision:p?.revision??null},"Save catalogue changes? Existing billing is unchanged.");};
 editor.replaceChildren(node("h4",p?"Edit "+p.name:"Create draft plan"),form);
 if(p?.draft){const feature=node("select");for(const k of keys)feature.add(new Option(k,k));const allowed=node("input");allowed.type="checkbox";const limit=field("","number");limit.min="0";limit.step="1";const refresh=()=>{const f=features.find(f=>f.service===p.service&&f.plan_key===p.plan_key&&f.feature_key===feature.value);allowed.checked=f?.allowed??true;limit.value=f?.monthly_limit??"";};feature.onchange=refresh;refresh();editor.append(node("h4","Draft feature configuration"),labeledControl("Feature",feature),labeledControl("Allowed",allowed),labeledControl("Monthly limit (blank = unlimited)",limit),button("Save feature",()=>change({action:"subscription-feature-save",service:p.service,planKey:p.plan_key,revision:p.revision,feature:feature.value,allowed:allowed.checked,limit:limit.value===""?null:Number(limit.value)},"Save draft feature configuration?")));}
 if(p?.service==="bundle"&&!p.enabled&&["premium","ultimate"].includes(p.plan_key))editor.append(button("Validate Stripe and publish",()=>change({action:"subscription-plan-publish",service:p.service,planKey:p.plan_key,revision:p.revision,confirm:true},"Publish this plan for live purchases?")));

 }
 for(const p of plans)list.append(line(p.name+" · "+p.service,(p.draft?"Draft":p.enabled?"Enabled":"Disabled")+" · "+p.plan_key+" · "+(p.storage_bytes==null?"No configured storage":units(p.storage_bytes)),button("Edit",()=>edit(p))));
 panel.append(node("h3","Subscription plan builder"),node("p","Draft prices and allowances are proposals only. Existing billing prices and quotas are locked until a verified publishing workflow is available."),button("Create plan",()=>edit(null)),list,editor);
 $("subscription-content").prepend(panel);
}

function renderTrialPolicy(data){
 const panel=node("section");panel.className="admin-card";const form=node("form");form.className="controls";
 const enabled=node("input");enabled.type="checkbox";enabled.checked=data.policy.enabled;
 const days=node("input");days.type="number";days.min="1";days.max="30";days.required=true;days.value=data.policy.days;
 const self=node("input");self.type="checkbox";self.checked=data.policy.self_service;const stripe=node("input");stripe.type="checkbox";stripe.checked=data.policy.stripe_conversion;
 const save=node("button","Save trial policy");save.type="submit";
 form.append(labeledControl("Enable administrator-granted trials",enabled),labeledControl("Duration (days)",days),labeledControl("Customer self-service",self),labeledControl("Stripe renewal trials",stripe),save);
 form.onsubmit=e=>{e.preventDefault();void change({action:"trial-policy",enabled:enabled.checked,days:Number(days.value),selfService:self.checked,stripeConversion:stripe.checked},"Save trial policy for future grants?");};
 panel.append(node("h3","Free trial management"),node("p","No payment card or automatic renewal. Existing trial expiry dates are unchanged."),form,node("p",Object.entries(data.stats).map(([k,v])=>k+": "+v).join(" · ")),node("p","Converted: "+(data.analytics?.converted??0)+" · Conversion rate: "+((data.analytics?.conversionRate??0)*100).toFixed(1)+"%"));
 $("subscription-content").prepend(panel);
}

async function loadPromotionRevenue(sequence){
 const panel=node("section");panel.className="admin-card";panel.append(node("h3","Promotional codes and subscription revenue"));$("subscription-content").prepend(panel);
 try{const data=await api("subscription-promotions");if(sequence!==loading)return;
 const form=node("form");form.className="controls";const code=node("input");code.required=true;code.pattern="[A-Za-z0-9_-]{3,32}";
 const number=(v,min,max)=>{const el=node("input");el.type="number";el.required=true;el.min=String(min);el.max=String(max);el.value=String(v);return el;};
 const percent=number(20,1,100),max=number(100,1,100000),days=number(30,1,365),save=node("button","Create Stripe promotion");save.type="submit";
 form.append(labeledControl("Code",code),labeledControl("First invoice discount (%)",percent),labeledControl("Maximum redemptions",max),labeledControl("Expires in days",days),save);
 form.onsubmit=e=>{e.preventDefault();void change({action:"promotion-create",code:code.value,percent:Number(percent.value),maxRedemptions:Number(max.value),days:Number(days.value)},"Create this live Stripe promotional code?");};
 panel.append(form);for(const p of data.promotions)panel.append(line(p.code,p.percent_off+"% off first invoice · "+(p.active?"Enabled":"Disabled")+" · expires "+date(p.expires_at),p.active?button("Disable",()=>change({action:"promotion-disable",code:p.code},"Disable this promotional code?")):node("span","Disabled")));
 }catch(e){panel.append(node("p","Promotions unavailable: "+e.message));}
 const revenue=node("div");panel.append(revenue,node("p","Revenue uses gross paid subscription invoices, before refunds and fees."));
 try{const data=await api("subscription-revenue");if(sequence!==loading)return;revenue.append(node("h4","Paid invoices — last 30 days"));for(const [currency,t] of Object.entries(data.totals)){revenue.append(node("p",new Intl.NumberFormat(undefined,{style:"currency",currency:currency.toUpperCase()}).format(t.paidMinor/100)+" · "+t.invoices+" invoices"));}if(!Object.keys(data.totals).length)revenue.append(node("p","No matching paid invoices."));if(data.partial)revenue.append(node("p","Partial results: invoice scan limit reached."));}catch(e){revenue.append(node("p","Revenue unavailable: "+e.message));}
}

function renderSubscriberVerification(){
 const panel=node("section");panel.className="admin-card";const report=node("div");const run=button("Verify existing subscribers",async()=>{run.disabled=true;report.textContent="Checking database consistency…";try{const data=await api("subscriber-verification");report.replaceChildren(node("h4",data.passed?"Local checks passed":"Discrepancies detected"),node("p",data.scope),node("p","Checked: "+date(data.verifiedAt)));for(const c of data.counts)report.append(node("p",c.service+": "+c.count+" records"));for(const c of data.checks)report.append(node("p",c.service+" · "+c.issue+" · "+c.count));}catch(e){report.textContent="Verification failed: "+e.message;}finally{run.disabled=false;}});
 panel.append(node("h3","Subscriber migration verification"),node("p","Read-only check of existing subscription records, lifecycle history and quota consistency."),run,report);$("subscription-content").prepend(panel);
}

async function renderFeatureAnalytics(sequence){
 const panel=node("section");panel.className="admin-card";panel.append(node("h3","Premium feature usage analytics"),node("p","Monthly metered operations and distinct customers over six calendar months."));$("subscription-content").prepend(panel);
 try{const data=await api("feature-analytics");if(sequence!==loading)return;
 if(!data.features.length){panel.append(node("p","No recorded feature usage yet."));return;}
 const select=node("select");for(const key of [...new Set(data.features.map(f=>f.feature_key))])select.add(new Option(key,key));const report=node("div");const render=()=>{report.replaceChildren();const rows=data.features.filter(f=>f.feature_key===select.value);const max=Math.max(1,...rows.map(f=>Number(f.units)));for(const f of rows){const bar=node("progress");bar.max=max;bar.value=Number(f.units);bar.setAttribute("aria-label",f.period+" usage");report.append(node("p",f.period+" · "+Number(f.units).toLocaleString()+" units · "+f.customers+" customers"),bar);}};select.onchange=render;panel.append(labeledControl("Feature",select),report);render();
 }catch(e){panel.append(node("p","Usage analytics unavailable: "+e.message));}
}

async function renderSharedAccess(sequence){
 const data=await api("feature-access");if(sequence!==loading)return;
 const section=node("section"),search=field("Search features"),app=node("select"),filter=node("select"),preview=node("select"),list=node("div"),bulk=node("select"),selected=new Set(),controls=new Map();
 section.append(node("h3","Shared feature access"),node("p","Configure Free, Limited, Premium or Disabled access. Allowances reset in UTC."));
 app.add(new Option("All applications",""));for(const name of [...new Set(Object.keys(data.policies).map(k=>k.split(".")[0]))].sort())app.add(new Option(name,name));
 filter.add(new Option("All access modes",""));for(const m of ["free","limited","premium","disabled"]){filter.add(new Option(m,m));bulk.add(new Option(m,m));}
 preview.add(new Option("Free member","free"));preview.add(new Option("Premium member","premium"));
 const payload=(key)=>{const x=controls.get(key);return {feature:key,mode:x.mode.value,limit:Number(x.limit.value),premiumLimit:x.premium.value?Number(x.premium.value):null,period:x.period.value};};
 const draw=()=>{list.replaceChildren();let group="";for(const [key,p] of Object.entries(data.policies).sort(([a],[b])=>a.localeCompare(b))){const name=key.split(".")[0];if(app.value&&app.value!==name||filter.value&&filter.value!==p.mode||!key.toLowerCase().includes(search.value.toLowerCase()))continue;if(group!==name){group=name;list.append(node("h4",name.toUpperCase()));}let x=controls.get(key);if(!x){const mode=node("select"),limit=field("","number"),premium=field("","number"),period=node("select"),check=node("input");check.type="checkbox";check.onchange=()=>{if(check.checked)selected.add(key);else selected.delete(key);};for(const m of ["free","limited","premium","disabled"])mode.add(new Option(m,m));mode.value=p.mode==="legacy"?"free":p.mode;limit.min=premium.min="1";limit.value=p.limit??"";premium.value=p.premiumLimit??"";for(const v of ["day","week","month"])period.add(new Option(v,v));period.value=p.period||"month";const update=()=>{limit.disabled=premium.disabled=period.disabled=mode.value!=="limited";};mode.onchange=update;update();x={mode,limit,premium,period,check};controls.set(key,x);}
 const row=node("div");row.append(labeledControl("Select "+key,x.check),labeledControl("Access",x.mode),labeledControl("Free allowance",x.limit),labeledControl("Premium allowance (blank = unlimited)",x.premium),labeledControl("Reset period",x.period),node("p","Preview: "+(p.mode==="disabled"?"Unavailable":p.mode==="premium"&&preview.value==="free"?"Locked — Premium":p.mode==="limited"?String((preview.value==="premium"?p.premiumLimit:p.limit)??"Unlimited")+" / "+p.period:"Included")),button("Save "+key,()=>change({action:"feature-access-save",...payload(key)},"Save global feature access?")));list.append(row);}};
 search.oninput=app.onchange=filter.onchange=preview.onchange=draw;
 const bulkLimit=field("","number"),bulkPremium=field("","number"),bulkPeriod=node("select");for(const v of ["day","week","month"])bulkPeriod.add(new Option(v,v));
 section.append(labeledControl("Search",search),labeledControl("Application",app),labeledControl("Access mode",filter),labeledControl("Membership preview",preview),labeledControl("Bulk mode",bulk),labeledControl("Bulk free allowance",bulkLimit),labeledControl("Bulk Premium allowance",bulkPremium),labeledControl("Bulk reset period",bulkPeriod),button("Apply to selected",()=>{if(!selected.size)return;return change({action:"feature-access-bulk",items:[...selected].map(feature=>({feature,mode:bulk.value,limit:Number(bulkLimit.value),premiumLimit:bulkPremium.value?Number(bulkPremium.value):null,period:bulkPeriod.value}))},"Change selected feature policies?");}),list);
 const account=field("Customer UUID"),feature=node("select");for(const key of Object.keys(data.policies))feature.add(new Option(key,key));section.append(node("h4","Reset customer allowance"),labeledControl("Customer ID",account),labeledControl("Feature",feature),button("Reset current allowance",()=>change({action:"feature-access-reset",id:account.value,feature:feature.value},"Reset this customer's current allowance?")),node("h4","Recent policy changes"));for(const h of data.history||[])section.append(node("p",new Date(h.created_at).toLocaleString()+" — "+h.action+" — "+h.actor_id));draw();
 const anchor=[...document.querySelectorAll("h3,h4")].find(e=>e.textContent==="Draft feature configuration");if(anchor)anchor.parentElement.after(section);else document.querySelector("main")?.append(section);
}

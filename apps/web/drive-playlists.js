export function playlistManager({request, play, focusFallback, uploadArtwork, enqueue}) {
  const dialog = document.querySelector("#playlist-dialog");
  const title = document.querySelector("#playlists-title");
  const target = document.querySelector("#playlist-file");
  const list = document.querySelector("#playlist-list");
  const form = document.querySelector("#new-playlist");
  const status = document.querySelector("#playlist-status");
  const details = document.querySelector("#playlist-details");
  const playButton = document.querySelector("#play-playlist");
  const deleteButton = document.querySelector("#delete-playlist");
  const library = document.querySelector("#playlist-library");
  const libraryTitle = document.querySelector("#playlist-picker-title");
  const previousPage = document.querySelector("#playlist-library-prev");
  const nextPage = document.querySelector("#playlist-library-next");
  const add = document.querySelector("#playlist-add");
  let page;
  let libraryQuery="";
  let kind;
  let file;
  let selected;
  let trigger;
  let busy = false;
  let opening = 0;
  let startingPlayback = false;
  const searchList=document.querySelector("#playlist-search"),layout=document.querySelector("#playlist-layout");
  searchList.oninput=()=>{for(const row of list.querySelectorAll(".playlist-card"))row.hidden=!row.dataset.name.toLowerCase().includes(searchList.value.toLowerCase());for(const group of list.querySelectorAll(".playlist-group")){let next=group.nextElementSibling,visible=false;while(next&&!next.classList.contains("playlist-group")){if(!next.hidden)visible=true;next=next.nextElementSibling;}group.hidden=!visible;}};
  layout.onclick=()=>{const compact=list.dataset.layout!=="list";list.dataset.layout=compact?"list":"grid";layout.textContent=compact?"Grid view":"List view";layout.setAttribute("aria-pressed",String(compact));};
  function navState(active){for(const nav of document.querySelectorAll(".music-dedicated-nav,.video-dedicated-nav")){for(const b of nav.querySelectorAll("button")){if(active){b.dataset.previousPressed=b.getAttribute("aria-pressed")||"false";b.setAttribute("aria-pressed",String(b.textContent.trim()==="Playlists"));}else if(b.dataset.previousPressed!==undefined){b.setAttribute("aria-pressed",b.dataset.previousPressed);delete b.dataset.previousPressed;}}}}

  const sort=document.querySelector("#playlist-sort");sort.onchange=()=>ready(readPlaylists);
  function fields(title,spec){return new Promise(resolve=>{const d=document.createElement("dialog");d.className="playlist-form";const f=document.createElement("form");const h=document.createElement("h3");h.textContent=title;f.append(h);const controls={};for(const s of spec){const l=document.createElement("label");l.textContent=s.label;const input=document.createElement(s.options?"select":s.type==="textarea"?"textarea":"input");if(s.options){for(const [v,t] of s.options){const o=document.createElement("option");o.value=v;o.textContent=t;input.append(o);}}else if(s.type!=="textarea")input.type=s.type||"text";input.value=s.value??"";if(s.max)input.maxLength=s.max;input.required=!!s.required;controls[s.key]=input;l.append(input);f.append(l);}const cancel=action("Cancel",()=>d.close());const save=document.createElement("button");save.type="submit";save.textContent="Save";save.className="primary";f.append(cancel,save);let result=null;f.onsubmit=e=>{e.preventDefault();result=Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value]));d.close();};d.onclose=()=>{d.remove();resolve(result);};d.append(f);document.body.append(d);d.showModal();});}
  async function textField(title,label,value,max=80){return (await fields(title,[{key:"value",label,value,max}]))?.value??null;}
  async function sharedView(id){const data=await request("playlist-collaboration",{operation:"view",id});const editor=["owner","editor"].includes(data.role);const d=document.createElement("dialog");d.className="zunko-text-dialog";const h=document.createElement("h2");h.textContent=data.name+" · "+data.role;d.append(h);const audio=document.createElement("audio");audio.controls=true;audio.hidden=true;d.append(audio);const list=document.createElement("div");d.append(list);const close=action("Close",()=>d.close());const invoke=async(operation,extra={})=>{try{await request("playlist-collaboration",{id,operation,...extra});d.close();await sharedView(id);}catch(e){error.textContent=e.message;}};const error=document.createElement("p");error.setAttribute("role","alert");d.append(error);const approved=new Set(data.approved.map(t=>t.file_id));for(const [index,t] of data.tracks.entries()){const row=document.createElement("p");row.textContent=t.name+" · votes "+t.score+" ";if(approved.has(t.file_id))row.append(action("Play",()=>{audio.hidden=false;audio.src="/api/account/drive/shared-listen?"+new URLSearchParams({playlist:id,id:t.file_id});audio.play().catch(e=>error.textContent=e.message);}));row.append(action("Upvote",()=>invoke("vote",{file:t.file_id,vote:1})),action("Downvote",()=>invoke("vote",{file:t.file_id,vote:-1})),action("Clear vote",()=>invoke("vote",{file:t.file_id,vote:0})));if(editor){row.append(action("Remove",()=>invoke("remove",{file:t.file_id})));for(const delta of [-1,1]){const btn=action(delta<0?"Move up":"Move down",()=>{const ids=data.tracks.map(t=>t.file_id);[ids[index],ids[index+delta]]=[ids[index+delta],ids[index]];return invoke("reorder",{fileIds:ids});});btn.disabled=index+delta<0||index+delta>=data.tracks.length;row.append(btn);}}if(data.role==="owner")row.append(action(approved.has(t.file_id)?"Withdraw sharing":"Approve sharing (only music you have rights to share)",()=>invoke("approve",{file:t.file_id,approved:!approved.has(t.file_id)})));list.append(row);}if(editor)for(const t of data.approved.filter(t=>!data.tracks.some(x=>x.file_id===t.file_id)))d.append(action("Add "+t.name,()=>invoke("add",{fileIds:[t.file_id]})));const history=document.createElement("details");const summary=document.createElement("summary");summary.textContent="Activity history";history.append(summary);for(const a of data.activity){const p=document.createElement("p");p.textContent=new Date(a.created_at).toLocaleString()+" · "+a.action;history.append(p);}d.append(history,close);document.body.append(d);d.addEventListener("close",()=>{audio.pause();audio.removeAttribute("src");audio.load();d.remove();},{once:true});d.showModal();}
  function notice(text, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }

  function action(label, callback) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", callback);
    return button;
  }

  async function ready(work) {
    if (busy) return;
    busy = true;
    const revision = opening;
    const controls = [...dialog.querySelectorAll("button, input")].filter(control => !control.disabled);
    controls.forEach(control => {control.disabled = true;});
    try {
      await work(revision);
    } catch (error) {
      if (revision === opening && !dialog.hidden) notice(error.message, true);
    } finally {
      if (revision === opening) busy = false;
      controls.forEach(control => {
        if (control.isConnected && (revision === opening || dialog.hidden)) control.disabled = false;
      });
      if (revision === opening) {
        playButton.disabled = !selected?.items.some(item => item.available);
        add.disabled = !library.querySelector("input:checked");
      }
    }
  }

  async function readPlaylists(revision) {
    const {playlists,folders=[],history=[]} = await request("playlists?" + new URLSearchParams({kind}));
    if (revision !== opening || dialog.hidden) return;
    list.replaceChildren();
    const panel=document.createElement("li");panel.style.gridColumn="1/-1";const run=(label,key,fn)=>{const b=action(label,()=>ready(fn));window.ZunkoAccess?.bind(b,key,label);panel.append(b);};
    const options=folders.map(f=>[f.path,f.path]);
    run("New folder","music.playlistFolders",async revision=>{const path=await textField("Create folder","Folder path","");if(path){await request("playlist-folder",{kind,path,operation:"create"});await readPlaylists(revision);}});
    run("Manage folders","music.playlistFolders",async revision=>{const f=await fields("Manage folders",[{key:"path",label:"Folder",options,required:true},{key:"operation",label:"Action",options:[["rename","Rename"],["delete","Delete (keep playlists)"]]},{key:"destination",label:"New path",max:80}]);if(f){await request("playlist-folder",{kind,...f});await readPlaylists(revision);}});
    run("Bulk actions","music.playlistBulk",async revision=>{const ids=[...list.querySelectorAll("input[data-playlist-select]:checked")].map(i=>i.value);if(!ids.length)throw Error("Select playlists first.");const f=await fields("Bulk actions",[{key:"operation",label:"Action",options:[["pin","Pin"],["move","Move"],["delete","Delete (recoverable)"]]},{key:"folder",label:"Destination",options:[["","Unfiled"],...options]}]);if(f){await request("playlist-bulk",{ids,...f});selected=undefined;details.hidden=true;await readPlaylists(revision);}});
    for(const deleted of [true,false])run(deleted?"Recover deleted":"Version history",deleted?"music.playlistRecovery":"music.playlistHistory",async revision=>{const choices=history.filter(h=>h.deleted===deleted).map(h=>[h.id,h.name+" · "+new Date(h.created_at).toLocaleString()]);if(!choices.length)throw Error("No saved versions.");const f=await fields("Restore playlist",[{key:"id",label:"Version",options:choices,required:true},{key:"name",label:"New name (optional)",max:80}]);if(f){await request("playlist-restore",f);selected=undefined;details.hidden=true;await readPlaylists(revision);}});
    if(kind==="audio")for(const field of ["genre","mood"])run("Generate "+field+" collections","music.playlistSmart",async revision=>{await request("playlist-generate-collections",{field});await readPlaylists(revision);notice("Collections updated from your library.");});
    run("Shared playlists & notifications",null,async revision=>{const inbox=await request("playlist-collaboration",{operation:"inbox"});const choices=inbox.invites.map(p=>[p.id,p.name+" · "+(p.accepted?p.role:"Invitation")]);const f=await fields("Shared playlists",[{key:"id",label:"Playlist",options:choices},{key:"operation",label:"Action",options:[["view","View"],["accept","Accept invitation"],["decline","Decline / leave"],["follow","Follow"],["unfollow","Unfollow"]]},{key:"notification",label:"Notifications (select to mark read)",options:[["","None"],...inbox.notifications.map(n=>[n.id,(n.read_at?"":"New: ")+n.message])]}]);if(!f)return;if(f.notification)await request("playlist-collaboration",{operation:"read",notification:f.notification});if(!f.id)return;if(f.operation==="view")await sharedView(f.id);else await request("playlist-collaboration",{id:f.id,operation:f.operation==="unfollow"?"follow":f.operation,following:f.operation==="follow"});await readPlaylists(revision);});
    list.append(panel);
    for(const folder of folders){const drop=document.createElement("li");drop.textContent="📁 "+folder.path;drop.ondragover=e=>e.preventDefault();drop.ondrop=e=>{e.preventDefault();const id=e.dataTransfer.getData("application/x-zunko-playlist");if(id)void ready(async revision=>{await request("configure-playlist",{id,folder:folder.path});await readPlaylists(revision);});};list.append(drop);}
    if (!playlists.length) {
      const empty = document.createElement("li");
      empty.textContent = "No playlists yet.";
      list.append(empty);
    }
    let group=null;for (const playlist of [...playlists].sort((a,b)=>(a.folder_label||"").localeCompare(b.folder_label||"")||Number(!!b.pinned)-Number(!!a.pinned)||(sort.value==="recent"?Date.parse(b.modified_at)-Date.parse(a.modified_at):sort.value==="size"?(b.track_count||0)-(a.track_count||0):a.name.localeCompare(b.name)))) {if(group!==(playlist.folder_label||"")){group=playlist.folder_label||"";const heading=document.createElement("li");heading.textContent=group||"Unfiled playlists";heading.className="playlist-group";list.append(heading);}
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = playlist.name;
      if (file) {
        row.append(name, action("Add to " + playlist.name, () => ready(async revision => {
          await request("add-playlist-file", {id: playlist.id, fileId: file.id});
          if (revision === opening && !dialog.hidden) notice("Added to “" + playlist.name + "”.");
        })));
      } else {
        row.className="playlist-card";row.draggable=true;row.ondragstart=e=>e.dataTransfer.setData("application/x-zunko-playlist",playlist.id);const select=document.createElement("input");select.type="checkbox";select.value=playlist.id;select.dataset.playlistSelect="";select.setAttribute("aria-label","Select "+playlist.name);row.append(select);row.dataset.name=playlist.name+" "+(playlist.description||"");row.dataset.id=playlist.id;const openButton=action("",()=>ready(revision=>readDetails(playlist.id,revision)));openButton.className="playlist-open";const art=document.createElement("span");art.className="playlist-art";art.textContent=playlist.smart_rule?"✦":"♫";art.style.background=playlist.colour||"#1456a0";if(playlist.artwork_id){const img=document.createElement("img");img.loading="lazy";img.alt="";img.src="/api/account/drive/preview?"+new URLSearchParams({id:playlist.artwork_id});img.onerror=()=>img.remove();art.append(img);}else if(kind==="audio"&&playlist.covers?.length){const collage=document.createElement("span");collage.className="playlist-collage";for(const cover of playlist.covers){const tile=document.createElement("span");tile.textContent="♪";const img=document.createElement("img");img.alt="";img.loading="lazy";img.src=cover.artwork_id?"/api/account/drive/preview?"+new URLSearchParams({id:cover.artwork_id}):"/api/account/drive/music-artwork?"+new URLSearchParams({id:cover.file_id,version:cover.version_id});img.onerror=()=>img.remove();tile.append(img);collage.append(tile);}art.append(collage);}name.className="playlist-label";const meta=document.createElement("small");meta.textContent=(playlist.pinned?"★ · ":"")+(playlist.smart_rule?"Smart playlist":(playlist.track_count||0)+" tracks");openButton.append(art,name,meta);row.append(openButton);const menu=document.createElement("details");menu.className="playlist-context";const more=document.createElement("summary");more.textContent="⋯";more.setAttribute("aria-label","Manage "+playlist.name);menu.append(more,action("Open playlist",()=>{menu.open=false;void ready(revision=>readDetails(playlist.id,revision));}),action(playlist.pinned?"Unpin":"Pin",()=>{menu.open=false;void ready(async revision=>{await request("configure-playlist",{id:playlist.id,pinned:!playlist.pinned});await readPlaylists(revision);});}),action("Edit details",()=>{menu.open=false;void ready(async revision=>{const result=await fields("Edit playlist",[{key:"name",label:"Name",value:playlist.name,max:80,required:true},{key:"description",label:"Description",type:"textarea",value:playlist.description,max:500}]);if(!result)return;if(result.name!==playlist.name)await request("rename-playlist",{id:playlist.id,name:result.name});await request("configure-playlist",{id:playlist.id,description:result.description});await readPlaylists(revision);await readDetails(playlist.id,revision);});}));row.append(menu);
      }
      list.append(row);
    }
    searchList.oninput();
  }

  async function readLibrary(number, revision) {
    const query = new URLSearchParams({view: kind === "audio" ? "music" : "videos", page: number,q:libraryQuery});
    const {files, hasMore} = await request("files?" + query);
    if (revision !== opening || dialog.hidden) return;
    page = number;
    previousPage.hidden = number === 1;
    nextPage.hidden = !hasMore;
    const existing = new Set(selected.items.map(item => item.id));
    const choices = files.filter(item => !existing.has(item.id));
    library.replaceChildren();
    if (!choices.length) library.textContent = "No more eligible files on this page.";
    for (const item of choices) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = item.id;
      const name = document.createElement("span");
      name.textContent = item.name;
      label.append(input, name);
      library.append(label);
    }
  }

  library.addEventListener("change", () => {add.disabled = !library.querySelector("input:checked");});
  previousPage.addEventListener("click", () => void ready(revision => readLibrary(page - 1, revision)));
  nextPage.addEventListener("click", () => void ready(revision => readLibrary(page + 1, revision)));
  add.addEventListener("click", () => {
    const fileIds = [...library.querySelectorAll("input:checked")].map(input => input.value);
    const id = selected?.id;
    if (!id || !fileIds.length) return;
    void ready(async revision => {
      await request("add-playlist-file", {id, fileIds});
      await readDetails(id, revision, page);
      if (revision === opening && !dialog.hidden) notice(fileIds.length === 1 ? "File added." : fileIds.length + " files added.");
    });
  });

  async function readDetails(id, revision, libraryPage = 1) {
    const data = await request("playlist?" + new URLSearchParams({id}));
    if (revision !== opening || dialog.hidden) return;
    selected = data;
    for(const row of list.querySelectorAll(".playlist-card"))row.dataset.selected=String(row.dataset.id===data.id);
    details.hidden = false;
    document.querySelector("#playlist-name").textContent = data.name;
    const items = document.querySelector("#playlist-items");
    items.replaceChildren();
    const rename = action("Rename playlist", async () => {
      const name = await textField("Rename playlist","Name",data.name);
      if (name === null || name === data.name) return;
      void ready(async revision => {
        await request("rename-playlist", {id: data.id, name});
        await readPlaylists(revision);
        await readDetails(data.id, revision, page);
        notice("Playlist renamed.");
      });
    });
    const toolbar = document.createElement("li");toolbar.className="playlist-tools";
    toolbar.append(rename);
    const search=document.createElement("input");search.type="search";search.placeholder="Search this playlist";search.setAttribute("aria-label","Search playlist tracks");search.oninput=()=>{for(const row of items.querySelectorAll("[data-track-name]"))row.hidden=!row.dataset.trackName.toLowerCase().includes(search.value.toLowerCase());};toolbar.append(search);
    const duplicate=action("Duplicate playlist",()=>ready(async revision=>{const name=await textField("Duplicate playlist","Name for copy",data.name+" copy");if(!name)return;const result=await request("duplicate-playlist",{id:data.id,name});await readPlaylists(revision);await readDetails(result.playlist.id,revision);}));
    const merge=action("Merge another playlist",()=>ready(async revision=>{const {playlists}=await request("playlists?"+new URLSearchParams({kind}));const choices=playlists.filter(p=>p.id!==data.id);const choice=await fields("Merge playlists",[{key:"id",label:"Source playlist",options:choices.map(p=>[p.id,p.name]),required:true}]);const source=choices.find(p=>p.id===choice?.id);if(!source)return;await request("merge-playlist",{id:data.id,sourceId:source.id});await readDetails(data.id,revision);}));
    window.ZunkoAccess?.bind(merge,"music.playlistMerge","Merge playlists");toolbar.append(duplicate,merge);
    const exportButton=action("Export M3U",()=>ready(async()=>{const result=await request("export-playlist",{id:data.id});const url=URL.createObjectURL(new Blob([result.m3u],{type:"audio/x-mpegurl"}));const a=document.createElement("a");a.href=url;a.download=data.name+".m3u";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}));
    window.ZunkoAccess?.bind(exportButton,"music.playlistExport","Export M3U");toolbar.append(exportButton);
    const settings=(label,key,fn)=>{const b=action(label,()=>ready(async revision=>{const fields=await fn();if(!fields)return;await request("configure-playlist",{id:data.id,...fields});await readPlaylists(revision);await readDetails(data.id,revision);}));window.ZunkoAccess?.bind(b,key,label);toolbar.append(b);};
    settings("Move to folder","music.playlistFolders",async()=>{const folder=await textField("Move to folder","Folder path (use / for subfolders)",data.folder_label||"");return folder===null?null:{folder};});
    settings("Playlist artwork","music.playlistArtwork",async()=>{const {files}=await request("files?"+new URLSearchParams({view:"photos",page:1}));const result=await fields("Playlist artwork",[{key:"id",label:"Choose an image",options:[["","Remove artwork"],...files.map(f=>[f.id,f.name])],value:data.artwork_id||""}]);if(!result)return null;if(!result.id)return {artwork:null};const image=files.find(f=>f.id===result.id);return image?{artwork:image.id}:null;});
    settings("Playlist colour","music.playlistColour",()=>fields("Playlist colour",[{key:"colour",label:"Colour",type:"color",value:data.colour||"#1456a0"}]));
    const upload=action("Upload artwork",()=>{const picker=document.createElement("input");picker.type="file";picker.accept="image/jpeg,image/png,image/webp,image/gif";picker.onchange=()=>ready(async revision=>{const image=picker.files[0];if(!image)return;if(!["image/jpeg","image/png","image/webp","image/gif"].includes(image.type)||image.size>8*1024*1024)throw Error("Choose an image up to 8 MB.");const result=await uploadArtwork(image);if(!result?.file?.id)throw Error("Upload did not return an image ID.");await request("configure-playlist",{id:data.id,artwork:result.file.id});await readPlaylists(revision);await readDetails(data.id,revision);notice("Artwork saved.");});picker.click();});window.ZunkoAccess?.bind(upload,"music.playlistArtwork","Upload artwork");toolbar.append(upload);
    const duration=document.createElement("p");duration.textContent="Playback duration: not calculated";const calculate=action("Calculate duration",async()=>{calculate.disabled=true;let seconds=0,known=0;const tracks=data.items.filter(i=>i.available);const current=opening;for(const item of tracks){if(current!==opening||selected?.id!==data.id||!duration.isConnected)break;const value=await new Promise(resolve=>{const media=document.createElement(kind==="audio"?"audio":"video");media.preload="metadata";let finished=false;const done=value=>{if(finished)return;finished=true;clearTimeout(timer);media.onloadedmetadata=media.onerror=null;media.removeAttribute("src");media.load();resolve(value);};const timer=setTimeout(()=>done(null),5000);media.onloadedmetadata=()=>done(Number.isFinite(media.duration)&&media.duration>=0?media.duration:null);media.onerror=()=>done(null);media.src="/api/account/drive/"+(kind==="audio"?"listen":"watch")+"?"+new URLSearchParams({id:item.id});});if(value!==null){seconds+=value;known++;}const trackRow=[...items.querySelectorAll("[data-track-id]")].find(row=>row.dataset.trackId===item.id);if(trackRow){let label=trackRow.querySelector(".playlist-track-duration");if(!label){label=document.createElement("small");label.className="playlist-track-duration";trackRow.append(label);}label.textContent=value===null?"Duration unavailable":Math.floor(value/60)+":"+String(Math.floor(value%60)).padStart(2,"0");}const n=Math.floor(seconds);duration.textContent="Playback duration: "+Math.floor(n/3600)+"h "+Math.floor(n%3600/60)+"m "+n%60+"s ("+known+"/"+tracks.length+" available tracks measured)";}calculate.disabled=false;});toolbar.append(duration,calculate);
    const desc=document.createElement("p");desc.textContent=data.description||"";toolbar.prepend(desc);
    if(data.artwork_id){const image=document.createElement("img");image.src="/api/account/drive/preview?"+new URLSearchParams({id:data.artwork_id});image.alt="Playlist artwork";image.style.cssText="width:72px;height:72px;object-fit:cover;border-radius:8px";toolbar.prepend(image);}
    if(kind==="audio"){const smart=action("Smart playlist builder",()=>ready(async revision=>{const old=data.smart_rule;const existing=old?.conditions||(old?.field?[{field:old.field,operator:"equals",value:old.value}]:[]);const fieldsList=[{key:"preset",label:"Collection",options:[["custom","Custom rules"],["recent","Recently added (Free)"],["popular","Most played (Free)"],["daily","Daily mix"],["rediscover","Rediscover"],["weekly","Played this week"],["annual","Played this year"],["similar","Similar artists"],["remove","Remove smart rules"]],value:old?.preset||"custom"},{key:"match",label:"Match conditions",options:[["all","All (AND)"],["any","Any (OR)"]],value:old?.match||"all"},{key:"seedArtist",label:"Seed artist (similar artists only)",value:old?.preset==="similar"?old.value||"":"",max:100}];for(let i=0;i<8;i++){const x=existing[i];fieldsList.push({key:"field"+i,label:"Condition "+(i+1),options:[["","Unused"],...["artist","album","genre","year","decade","added","lastPlayed","plays","mood"].map(v=>[v,v])],value:x?.field||""},{key:"operator"+i,label:"Comparison",options:[["equals","Equals"],["contains","Contains"],["gte","At least / after"],["lte","At most / before"]],value:x?.operator||"equals"},{key:"value"+i,label:"Value (dates YYYY-MM-DD; decade 1990)",value:x?.value||"",max:100});}const result=await fields("Smart playlist builder",fieldsList);if(!result)return;const conditions=[];for(let i=0;i<8;i++)if(result["field"+i])conditions.push({field:result["field"+i],operator:result["operator"+i],value:result["value"+i]});const rule=result.preset==="remove"?null:{match:result.match,conditions,...(result.preset==="custom"?{}:{preset:result.preset,...(result.preset==="similar"?{value:result.seedArtist}:{})})};await request("configure-playlist",{id:data.id,rule});await readPlaylists(revision);await readDetails(data.id,revision);notice("Smart collection updated.");}));toolbar.append(smart);if(data.smart_rule)toolbar.append(action("Refresh smart collection",()=>ready(revision=>readDetails(data.id,revision))));}

    const savePortable=(content,ext,type)=>{const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement("a");a.href=url;a.download=data.name+"."+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};for(const [label,format,ext] of [["Extended M3U","extended","m3u8"],["CSV export","csv","csv"]]){const b=action(label,()=>ready(async()=>{const result=await request("export-playlist",{id:data.id,format});savePortable(result.csv||result.m3u,ext,"text/plain");}));window.ZunkoAccess?.bind(b,"music.playlistExport",label);toolbar.append(b);}const backup=action("Backup playlist",()=>ready(async()=>{const result=await request("playlist-backup",{id:data.id});savePortable(JSON.stringify(result.backup,null,2),"json","application/json");}));window.ZunkoAccess?.bind(backup,"music.playlistHistory","Backup playlist");toolbar.append(backup);const restore=action("Restore JSON backup",()=>{const input=document.createElement("input");input.type="file";input.accept=".json";input.onchange=()=>ready(async revision=>{const file=input.files[0];if(!file||file.size>60000)return;const backup=JSON.parse(await file.text());if(!confirm("Restore matching tracks into this playlist?"))return;await request("playlist-backup-restore",{id:data.id,backup});await readDetails(data.id,revision);});input.click();});window.ZunkoAccess?.bind(restore,"music.playlistHistory","Restore backup");toolbar.append(restore);if(kind==="audio"){const external=(data.audius||[]).map(t=>({id:"audius:"+t.track_id,source:"audius",name:t.title,artist:t.artist,available:true,playable:true}));const mixed=[...data.items,...external];const order=data.mixed_order||[];mixed.sort((a,b)=>(order.includes(a.id)?order.indexOf(a.id):999)-(order.includes(b.id)?order.indexOf(b.id):999));toolbar.append(action("Play mixed playlist",()=>play(kind,mixed.filter(t=>t.available))));if(external.length){const reorder=document.createElement("details");const heading=document.createElement("summary");heading.textContent="Mixed track order";reorder.append(heading);for(const [index,t] of mixed.entries()){const row=document.createElement("p");row.textContent=t.name+" ";for(const delta of [-1,1]){const b=action(delta<0?"Move up":"Move down",()=>ready(async revision=>{const ids=mixed.map(x=>x.id);[ids[index],ids[index+delta]]=[ids[index+delta],ids[index]];await request("playlist-mixed-order",{id:data.id,order:ids});await readDetails(data.id,revision);}));b.disabled=index+delta<0||index+delta>=mixed.length;row.append(b);}reorder.append(row);}toolbar.append(reorder);}for(const t of external){const row=document.createElement("p");row.textContent="Audius · "+t.name+" · "+t.artist+" ";row.append(action("Play",()=>play(kind,[t])),action("Remove",()=>ready(async revision=>{await request("playlist-audius",{id:data.id,trackId:t.id.slice(7),remove:true});await readDetails(data.id,revision);})));toolbar.append(row);}}
    const importer=action("Import M3U",()=>{const input=document.createElement("input");input.type="file";input.accept=".m3u,.m3u8";input.onchange=()=>ready(async revision=>{const file=input.files[0];if(!file)return;if(file.size>60000)throw Error("M3U file too large.");const m3u=await file.text();const preview=await request("preview-playlist-import",{id:data.id,m3u});const counts=Object.fromEntries(["ready","missing","duplicate","ambiguous"].map(k=>[k,preview.report.filter(x=>x.status===k).length]));const confirm=await fields("Import preview: "+counts.ready+" ready, "+counts.missing+" missing, "+counts.duplicate+" duplicates, "+counts.ambiguous+" ambiguous",[{key:"report",label:"Track report (review before saving)",options:preview.report.map(x=>[x.name,x.status+" · "+x.name])}]);if(!confirm||!counts.ready)return;await request("import-playlist",{id:data.id,m3u});await readDetails(data.id,revision);notice("Matching tracks imported.");});input.click();});toolbar.append(importer);
    const shuffle=action("Shuffle playlist",()=>{const tracks=data.items.filter(i=>i.available);for(let i=tracks.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[tracks[i],tracks[j]]=[tracks[j],tracks[i]];}play(kind,tracks,{shuffle:false});});toolbar.append(shuffle);
    if(kind==="audio"&&!data.smart_rule){for(const field of ["album","artist"])toolbar.append(action("Add entire "+field,()=>ready(async revision=>{const value=await textField("Add entire "+field,field,"",200);if(!value)return;await request("playlist-add-group",{id:data.id,field,value});await readPlaylists(revision);await readDetails(data.id,revision);})));}if(kind==="audio"){const preferences=action("Playback settings",()=>ready(async revision=>{const f=await fields("Playlist playback settings",[{key:"shuffle",label:"Shuffle",options:[["false","Off"],["true","On"]],value:String(!!data.playback_settings?.shuffle)},{key:"repeat",label:"Repeat",options:[["0","Off"],["1","All tracks"],["2","One track"]],value:String(data.playback_settings?.repeat||0)}]);if(!f)return;await request("playlist-playback-settings",{id:data.id,shuffle:f.shuffle==="true",repeat:Number(f.repeat)});await readDetails(data.id,revision);}));window.ZunkoAccess?.bind(preferences,"music.playlistPlaybackSettings","Playback settings");toolbar.append(preferences);}
    const share=action("Share & contributors",()=>ready(async revision=>{const state=await request("playlist-collaboration",{operation:"view",id:data.id});const f=await fields("Private playlist sharing",[{key:"operation",label:"Action",options:[["invite","Invite account"],["role","Change permission"],["revoke","Revoke access"],["view","Tracks, votes and activity"]]},{key:"email",label:"Invite by account email",max:254},{key:"userId",label:"Existing contributor",options:[["","Select contributor"],...state.contributors.map(c=>[c.user_id,c.email+" · "+c.role+(c.accepted?"":" · pending")])]},{key:"role",label:"Permission",options:[["viewer","Viewer"],["editor","Editor"]]}]);if(!f)return;if(f.operation==="view")await sharedView(data.id);else await request("playlist-collaboration",{id:data.id,...f});await readDetails(data.id,revision);}));toolbar.append(share);
    const trackSort=document.createElement("select");trackSort.setAttribute("aria-label","Sort tracks");for(const key of ["position","title","artist","album","year"]){const o=document.createElement("option");o.value=key;o.textContent=key;trackSort.append(o);}trackSort.onchange=()=>{const rows=[...items.querySelectorAll("[data-track-id]")];const byId=new Map(data.items.map((i,n)=>[i.id,{...i,n}]));rows.sort((a,b)=>{const x=byId.get(a.dataset.trackId),y=byId.get(b.dataset.trackId);return trackSort.value==="position"?x.n-y.n:String(x.tags?.[trackSort.value]||x.name).localeCompare(String(y.tags?.[trackSort.value]||y.name),undefined,{numeric:true});});items.append(...rows);};toolbar.append(trackSort);
    const batch=(label,operation)=>action(label,()=>ready(async revision=>{const ids=[...items.querySelectorAll("[data-track-select]:checked")].map(i=>i.value);let destination;if(operation==="move"){const {playlists}=await request("playlists?"+new URLSearchParams({kind}));const f=await fields("Move tracks",[{key:"id",label:"Destination",options:playlists.filter(p=>p.id!==data.id&&!p.smart_rule).map(p=>[p.id,p.name]),required:true}]);if(!f)return;destination=f.id;}if(!(await fields(operation==="deduplicate"?"Remove matching title, artist and album duplicates?":"Apply to selected tracks?",[])))return;await request("playlist-track-batch",{id:data.id,operation,ids,destination});await readPlaylists(revision);await readDetails(data.id,revision); }));if(!data.smart_rule){toolbar.append(action("Select visible tracks",()=>{for(const i of items.querySelectorAll("[data-track-select]"))if(!i.closest("li").hidden)i.checked=true;}),batch("Remove selected","remove"),batch("Move selected","move"));const dedup=batch("Remove duplicates","deduplicate");window.ZunkoAccess?.bind(dedup,"music.playlistDeduplicate","Remove duplicates");toolbar.append(dedup);}
    const pickerSearch=document.createElement("input");pickerSearch.type="search";pickerSearch.placeholder="Search uploaded filenames";pickerSearch.value=libraryQuery;pickerSearch.onchange=()=>{libraryQuery=pickerSearch.value;void ready(revision=>readLibrary(1,revision));};toolbar.append(pickerSearch);items.append(toolbar);
    const reorder = (from, to) => {
      if (data.smart_rule || from === to || to < 0 || to >= data.items.length) return;
      const fileIds = data.items.map(item => item.id);
      fileIds.splice(to, 0, fileIds.splice(from, 1)[0]);
      void ready(async revision => {
        await request("reorder-playlist", {id: data.id, fileIds});
        await readDetails(data.id, revision, page);
        notice("Playlist order saved.");
      });
    };
    let dragging = null;
    for (const [index, item] of data.items.entries()) {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = item.name + (item.available ? "" : " · Unavailable");
      row.dataset.trackName=[item.name,item.tags?.title,item.tags?.artist,item.tags?.album,item.tags?.year].filter(Boolean).join(" ");row.draggable = !data.smart_rule;row.dataset.trackId=item.id;
      row.addEventListener("dragstart", event => {dragging = index; event.dataTransfer.setData("text/plain", item.id);});
      row.addEventListener("dragend", () => {dragging = null;});
      row.addEventListener("dragover", event => {if (dragging !== null) event.preventDefault();});
      row.addEventListener("drop", event => {event.preventDefault(); if (dragging !== null) reorder(dragging, index); dragging = null;});
      const up = action("Move up", () => reorder(index, index - 1));
      const down = action("Move down", () => reorder(index, index + 1));
      up.disabled = index === 0;
      down.disabled = index === data.items.length - 1;
      const check=document.createElement("input");check.type="checkbox";check.dataset.trackSelect="";check.value=item.id;check.setAttribute("aria-label","Select "+item.name);check.disabled=!!data.smart_rule;const art=document.createElement("img");art.className="playlist-track-art";art.alt="";art.loading="lazy";if(kind==="audio"&&item.version_id){art.src=item.tags?.artwork_id?"/api/account/drive/preview?"+new URLSearchParams({id:item.tags.artwork_id}):"/api/account/drive/music-artwork?"+new URLSearchParams({id:item.id,version:item.version_id});art.onerror=()=>art.remove();row.append(art);}name.textContent=[item.tags?.title||item.name,item.tags?.artist,item.tags?.album,item.tags?.year,item.available?"":"Unavailable"].filter(Boolean).join(" · ");const single=action("Play",()=>play(kind,[item,...data.items.slice(index+1).filter(i=>i.available)]));single.disabled=!item.available;row.append(check,single);if(kind==="audio"){for(const [label,next] of [["Play next",true],["Add to queue",false]]){const b=action(label,()=>{enqueue(item,next);notice(label+": "+item.name);});b.disabled=!item.available;row.append(b);}}row.append(name, up, down, action("Remove " + item.name, () => ready(async revision => {
        await request("remove-playlist-file", {id: data.id, fileId: item.id});
        await readDetails(data.id, revision, page);
        if (revision === opening && !dialog.hidden) notice("Removed from playlist.");
      })));
      items.append(row);
    }
    libraryTitle.textContent = kind === "audio" ? "Add uploaded tracks" : "Add uploaded videos";
    library.textContent = "Loading files…";
    previousPage.hidden = nextPage.hidden = true;
    notice("");
    try {
      await readLibrary(libraryPage, revision);
    } catch (error) {
      if (revision === opening && !dialog.hidden) library.replaceChildren(action("Retry loading files", () => ready(revision => readLibrary(libraryPage, revision))));
      throw error;
    }
  }

  function open(type, item, source) {
    opening++;
    busy = false;
    startingPlayback = false;
    kind = type;
    libraryQuery="";
    file = item;
    trigger = source;
    selected = undefined;
    details.hidden = true;
    title.textContent = type === "audio" ? "Music playlists" : "Video playlists";
    target.hidden = !file;
    target.textContent = file ? "Add “" + file.name + "” to a playlist." : "";
    list.replaceChildren();
    form.reset();
    for (const control of dialog.querySelectorAll("button, input")) control.disabled = false;
    notice("Loading playlists…");
    for(let i=0;i<6;i++){const skeleton=document.createElement("li");skeleton.className="playlist-skeleton";skeleton.setAttribute("aria-hidden","true");list.append(skeleton);}
    const wasOpen=!dialog.hidden;dialog.hidden=false;document.body.classList.add("playlist-page-active");if(!wasOpen)navState(true);searchList.value="";dialog.scrollIntoView({block:"start"});const url=new URL(location.href);if(url.searchParams.get("section")!=="playlists"){url.searchParams.set("section","playlists");history.pushState(null,"",url);}
    void ready(async revision => {
      await readPlaylists(revision);
      if (revision === opening && !dialog.hidden) notice("");
    });
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const name = form.elements.name.value;
    const fileId = file?.id;
    void ready(async revision => {
      const {playlist} = await request("create-playlist", {kind, name, fileId});
      if (revision !== opening || dialog.hidden) return;
      form.reset();
      await readPlaylists(revision);
      if (!fileId) await readDetails(playlist.id, revision);
      if (revision === opening && !dialog.hidden) notice(fileId ? "Playlist created and file added." : "Playlist created.");
    });
  });

  playButton.addEventListener("click", () => {
    const items = selected?.items.filter(item => item.available) ?? [];
    if (!items.length) return;
    startingPlayback = true;
    play(kind, items, selected?.playback_settings);
  });

  deleteButton.addEventListener("click", async () => {
    if (!selected || !(await fields("Delete playlist? Your files will stay in Drive.",[]))) return;
    const id = selected.id;
    void ready(async revision => {
      await request("delete-playlist", {id});
      if (revision !== opening || dialog.hidden) return;
      selected = undefined;
      details.hidden = true;
      await readPlaylists(revision);
      if (revision === opening && !dialog.hidden) notice("Playlist deleted.");
    });
  });

  function hidePage(preserveUrl=false){opening++;busy=false;dialog.hidden=true;document.body.classList.remove("playlist-page-active");navState(false);if(!preserveUrl){const url=new URL(location.href);url.searchParams.delete("section");history.replaceState(null,"",url);}dialog.dispatchEvent(new Event("close"));}
  function close(preserveUrl=false) {
    if (!dialog.hidden) hidePage(preserveUrl);
  }
  document.querySelector("#close-playlists").addEventListener("click", ()=>close());
  dialog.addEventListener("close", () => {
    if (startingPlayback) return;
    if (trigger?.isConnected && trigger.offsetParent) trigger.focus();
    else focusFallback();
  });

  return {
    close,
    open,
    isOpen:()=>!dialog.hidden,
    button(kind, file) {
      const button = action("Add to playlist", () => open(kind, file, button));
      button.setAttribute("aria-label", "Add " + file.name + " to playlist");
      return button;
    },
  };
}

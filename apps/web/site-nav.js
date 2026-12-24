// Legacy mobile submenu (absent now that the slide-in drawer owns navigation).
const menu = document.querySelector(".zunko-mobile-menu");

if (menu) {
  const summary = menu.querySelector("summary");

  menu.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    summary.focus();
  });

  menu.addEventListener("click", event => {
    if (event.target.closest("a")) menu.open = false;
  });

  document.addEventListener("pointerdown", event => {
    if (!menu.contains(event.target)) menu.open = false;
  });

  menu.addEventListener("focusout", event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
}

// Warn before leaving a document that owns an active transfer.
window.addEventListener("beforeunload",event=>{if(document.querySelector('dialog.upload-modal[open] progress:not([hidden])')&&[...document.querySelectorAll('dialog.upload-modal[open] progress:not([hidden])')].some(p=>!p.hasAttribute("value")||p.value<p.max)){event.preventDefault();event.returnValue="";}});

const decorateNav=window.ZunkoIcons?.decorate;
document.querySelectorAll(".zunko-nav-link,.od-link[data-nav-icon]").forEach(a=>{if(typeof decorateNav==="function")decorateNav(a,a.textContent.trim());});
// The slide-in drawer itself is driven by menu-controller.js.
const rail=document.querySelector(".od-drawer[data-workspace=\"true\"]");
const menus=[...document.querySelectorAll(".zunko-app-switcher,.zunko-account-menu,.zunko-mobile-menu")];
(async()=>{
 const host=document.querySelector("[data-zunko-account-links]");
 const mobileMenu=document.querySelector(".zunko-mobile-menu");
 const make=(href,label,signout=false)=>{
   const a=document.createElement("a");a.href=href;a.className="od-link zunko-nav-link";a.dataset.navIcon=label==="Account settings"?"Account":label==="Subscriptions"?"Database":label==="My Add-ons"?"Puzzle":label==="Help Center"?"CircleHelp":signout?"LogOut":"Account";a.textContent=label;
   if(signout)a.dataset.zunkoSignout="true";
   return a;
 };
 try{
   const res=await fetch("/api/account/subscriptions",{credentials:"same-origin",cache:"no-store"});
   if(host){
     host.replaceChildren();
     if(res.ok)host.append(make("/account","Account settings"),make("/storage","Subscriptions"),make("/my-addons","My Add-ons"),make("/help","Help Center"),make("/","Sign out",true));
     else host.append(make("/account","Sign In"),make("/account?mode=register","Register"));
   }
   if(res.ok&&mobileMenu){
     const panel=mobileMenu.querySelector(".zunko-mobile-panel")||mobileMenu;
     if(!panel.querySelector("[data-zunko-mobile-signout]")){
       const signout=make("/","Sign out",true);
       signout.dataset.zunkoMobileSignout="true";
       panel.append(signout);
     }
   }
 }catch{
   if(host)host.replaceChildren(make("/account","Sign In"),make("/account?mode=register","Register"));
 }
})();

const groups=[...document.querySelectorAll(".zunko-rail-group")];for(const group of groups){if(group.classList.contains("zunko-rail-more")){group.open=false;continue;}group.addEventListener("toggle",()=>{if(group.open)for(const other of groups)if(other!==group&&!other.classList.contains("zunko-rail-more"))other.open=false;});}
function fitNavMenu(d){const panel=d.querySelector(".zunko-app-panel,.zunko-mobile-panel");if(!panel||!d.open)return;panel.style.translate="";panel.style.maxHeight="";const rect=panel.getBoundingClientRect();const dx=Math.min(0,innerWidth-8-rect.right)+Math.max(0,8-rect.left);panel.style.translate=dx+"px 0";panel.style.maxHeight=Math.max(80,innerHeight-rect.top-12)+"px";panel.style.overflowY="auto";}
for(const d of menus)d.addEventListener("toggle",()=>fitNavMenu(d));window.addEventListener("resize",()=>menus.forEach(fitNavMenu));
window.zunkoTextDialog=(title,value="")=>new Promise(resolve=>{const dialog=document.createElement("dialog");dialog.className="zunko-text-dialog";const form=document.createElement("form");form.method="dialog";const heading=document.createElement("h2");heading.textContent=title;const input=document.createElement("input");input.value=value;input.setAttribute("aria-label",title);const actions=document.createElement("div");actions.className="zunko-dialog-actions";const cancel=document.createElement("button"),ok=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";ok.type="submit";ok.textContent="Continue";ok.className="primary";actions.append(cancel,ok);form.append(heading,input,actions);dialog.append(form);document.body.append(dialog);cancel.onclick=()=>dialog.close();form.onsubmit=e=>{e.preventDefault();dialog.close("ok");};dialog.addEventListener("close",()=>{const result=dialog.returnValue==="ok"?input.value:null;dialog.remove();resolve(result);},{once:true});dialog.showModal();input.focus();input.select();});

 // R02: shared navigation actions and active state.
 function syncNavState(){
   const url=new URL(location.href);
   const current=url.pathname==="/home"?"/home":url.pathname==="/drive"&&url.searchParams.get("view")==="music"?"/music":url.pathname==="/drive"&&url.searchParams.get("view")==="videos"?"/videos":url.pathname.startsWith("/office/")?"/office":url.pathname;
   for(const a of document.querySelectorAll(".zunko-nav-link,.od-link")){
     const target=new URL(a.href,location.href);
     if(target.hash)continue;
     const key=target.pathname+target.search;
     if(key===current)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
   }
 }
 syncNavState();window.addEventListener("popstate",syncNavState);
 document.addEventListener("click",e=>{if(e.target.closest('a[href^="/drive"],a[href^="/music"],a[href^="/videos"]'))queueMicrotask(syncNavState);});
 document.addEventListener("click",async e=>{
   const a=e.target.closest("[data-zunko-signout]");if(!a)return;
   e.preventDefault();if(a.dataset.busy)return;a.dataset.busy="true";
   const overlay=document.createElement("div");
   overlay.setAttribute("role","status");
   overlay.setAttribute("aria-live","polite");
   overlay.textContent="Signing out…";
   Object.assign(overlay.style,{position:"fixed",inset:"0",zIndex:"2147483647",display:"grid",placeItems:"center",background:"#f5f8fc",color:"#172334",font:"600 17px system-ui,sans-serif"});
   document.body.append(overlay);
   document.body.style.visibility="hidden";
   overlay.style.visibility="visible";
   try{const response=await fetch("/api/account/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",cache:"no-store",credentials:"same-origin"});if(!response.ok&&response.status!==401)throw Error("Sign out failed");location.replace("/");}
   catch{document.body.style.visibility="";overlay.remove();a.dataset.busy="";location.replace("/account#signout-form");}
 });
 const more=document.querySelector("[data-zunko-more]");
 more?.addEventListener("click",()=>{if(menu){menu.open=!menu.open;if(menu.open)menu.querySelector("summary")?.focus();}else location.assign("/account");});

async function refreshRailStorage(){const meter=rail?.querySelector(".zunko-rail-storage");if(!meter)return;try{const r=await fetch("/api/account/drive/usage",{cache:"no-store"});if(!r.ok)throw Error();const d=await r.json(),used=Number(d.used_bytes),limit=Number(d.limit_bytes);if(!Number.isFinite(used)||!(limit>0))throw Error();const p=meter.querySelector("progress");p.value=Math.min(100,100*used/limit);p.hidden=false;meter.querySelector("small").textContent=(used/1073741824).toFixed(2)+" / "+(limit/1073741824).toFixed(2)+" GB";}catch{meter.querySelector("small").textContent="Storage unavailable";}}
void refreshRailStorage();setInterval(()=>{if(!document.hidden)void refreshRailStorage();},60000);
document.querySelectorAll("[data-zunko-search]").forEach(trigger=>{trigger.onclick=()=>{const d=document.createElement("dialog");d.className="zunko-text-dialog zunko-workspace-search";const h=document.createElement("h2");h.textContent="Search workspace applications";const input=document.createElement("input");input.type="search";input.placeholder="Find an application, setting or file";input.setAttribute("aria-label","Search applications");const results=document.createElement("div");const links=[...document.querySelectorAll(".od-drawer a[href],.zunko-app-panel a,.zunko-app-dock a")].filter(a=>!a.hasAttribute("data-zunko-signout"));function render(){results.replaceChildren();const seen=new Set();for(const a of links){const label=a.textContent.trim();if(!label.toLowerCase().includes(input.value.toLowerCase())||seen.has(a.href))continue;seen.add(a.href);const link=a.cloneNode(true);results.append(link);}if(input.value.trim()){const file=document.createElement("a");file.href="/drive?"+new URLSearchParams({q:input.value.trim().slice(0,200)});file.textContent="Search Drive files for "+input.value.trim();results.append(file);}if(!results.children.length)results.textContent="No matching applications.";}input.oninput=render;const close=document.createElement("button");close.textContent="Close";close.onclick=()=>d.close();d.append(h,input,results,close);document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});render();d.showModal();input.focus();};});

/* Shared disclosure controller, including dynamically rendered item menus. */
const disclosureSelector="details.zunko-app-switcher,details.zunko-account-menu,details.zunko-mobile-menu,details.action-menu,details.switcher";
const disclosures=()=>[...document.querySelectorAll(disclosureSelector)];
document.addEventListener("toggle",e=>{
 const d=e.target;if(!(d instanceof HTMLDetailsElement)||!d.matches(disclosureSelector))return;
 const summary=d.querySelector(":scope > summary");summary?.setAttribute("aria-expanded",String(d.open));
 if(d.open){for(const other of disclosures())if(other!==d&&!other.contains(d)&&!d.contains(other))other.open=false;fitNavMenu(d);}
},true);
document.addEventListener("pointerdown",e=>{for(const d of disclosures())if(d.open&&!d.contains(e.target))d.open=false;});
document.addEventListener("focusin",e=>{for(const d of disclosures())if(d.open&&!d.contains(e.target))d.open=false;});
document.addEventListener("keydown",e=>{
 const d=e.target.closest?.(disclosureSelector);if(!d?.open)return;
 const summary=d.querySelector(":scope > summary");
 if(e.key==="Escape"){e.preventDefault();d.open=false;summary?.focus();return;}
 if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key)||e.target.matches("input,select,textarea"))return;
 const items=[...d.querySelectorAll("a[href],button:not(:disabled)")].filter(x=>x.getClientRects().length);
 if(!items.length)return;e.preventDefault();const i=items.indexOf(document.activeElement);
 items[e.key==="Home"?0:e.key==="End"?items.length-1:e.key==="ArrowDown"?(i+1)%items.length:(i<0?items.length-1:(i-1+items.length)%items.length)].focus();
});
document.addEventListener("click",e=>{const a=e.target.closest?.("a[href]");const d=a?.closest(disclosureSelector);if(d)d.open=false;});

/* Authenticated workspace notifications and search results. */
const accountGet=async(path,signal)=>{const r=await fetch("/api/account/"+path,{cache:"no-store",signal});if(!r.ok)throw Error("Unavailable");return r.json();};
document.addEventListener("input",e=>{const input=e.target;if(!input.matches?.(".zunko-workspace-search input[type=search]"))return;const dialog=input.closest("dialog");clearTimeout(dialog.searchTimer);dialog.searchAbort?.abort();dialog.querySelector(".zunko-live-results")?.remove();const q=input.value.trim().slice(0,200);if(q.length<2)return;const controller=new AbortController();dialog.searchAbort=controller;dialog.searchTimer=setTimeout(async()=>{const host=document.createElement("div");host.className="zunko-live-results";const results=await Promise.allSettled([fetch("/api/account/drive/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({q,page:1}),signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}),accountGet("office/list?q="+encodeURIComponent(q),controller.signal)]);if(controller.signal.aborted||!dialog.open)return;for(const [i,result] of results.entries()){if(result.status!=="fulfilled")continue;for(const f of (Array.isArray(i===0?result.value.hits:result.value.documents)?(i===0?result.value.hits:result.value.documents):[]).slice(0,8)){const a=document.createElement("a");a.textContent=(i===0?"Drive: ":"Office: ")+(f.name||f.title);a.href=i===1?"/office?id="+encodeURIComponent(f.id):"/drive?"+new URLSearchParams(f.kind==="folder"?{folder:f.id}:{...(f.parent_id?{folder:f.parent_id}:{}),open:f.id});host.append(a);}}if(!host.children.length)host.textContent="No matching files or documents available.";dialog.insertBefore(host,dialog.lastElementChild);},250);});


async function showRailPlan(){const meter=rail?.querySelector(".zunko-rail-storage");if(!meter)return;try{const d=await accountGet("subscriptions");const label=d.bundlePlans.includes("ultimate")?"OneDock Ultimate":d.bundlePlans.includes("premium")?"OneDock Premium":"Drive "+(d.storagePlan==="free"?"Free":d.storagePlan);const badge=document.createElement("strong");badge.textContent=label;badge.style.cssText="display:block;color:inherit;font-size:12px;margin-bottom:5px";meter.prepend(badge);const link=document.createElement("a");link.href="/storage";link.textContent=d.bundlePlans.length?"Manage plans":"Explore OneDock Premium";link.style.cssText="display:block;font-size:12px;margin-top:6px;color:inherit;text-decoration:underline";meter.append(link);}catch{}}
void showRailPlan();

// Account and storage navigation stays in the current tab; background music continues across same-tab navigation.


// All native dialogs, including dynamically created tools and upload panels, share a single
// accessible dismissal control. Use native cancel semantics so busy/dirty guards still run.
function ensureDialogClose(dialog){
 if(!dialog.open)return;
 const own=button=>!button.closest||button.closest("dialog")===dialog;
 const generated=[...dialog.querySelectorAll("[data-zunko-generated-close]")].filter(own);
 const existingControls=()=>[...dialog.querySelectorAll("button,input[type=button],input[type=submit]")].filter(button=>{
   if(!own(button)||button.hasAttribute?.("data-zunko-generated-close")||button.hidden||button.closest?.("[hidden]"))return false;
   const labels=[button.getAttribute("aria-label"),button.getAttribute("title"),button.textContent,button.value].filter(Boolean).map(s=>s.trim().toLowerCase());
   return button.hasAttribute?.("data-zunko-close")||labels.some(s=>/^(close(?: dialog| modal| preview| window)?|cancel|cancel upload|dismiss|done|×|✕|✖|x)$/.test(s))||/^(close|cancel|dismiss)(-|$)/.test(button.id)||button.matches(".modal-close,.dialog-close,.close-button");
 });
 if(existingControls().length){
   generated.forEach(button=>button.remove());
   dialog.classList.remove("zunko-dismissible");
   return;
 }
 if(generated.length){generated.slice(1).forEach(button=>button.remove());return;}
 const control=document.createElement("button");
 control.type="button";control.className="zunko-dialog-close";control.dataset.zunkoClose="true";control.dataset.zunkoGeneratedClose="true";
 control.setAttribute("aria-label","Close dialog");control.title="Close dialog";
 control.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
 dialog.classList.add("zunko-dismissible");
 control.addEventListener("click",()=>{
   if(!dialog.open)return;
   // A panel can add a cancel action before the mutation observer refreshes the dialog.
   const replacement=existingControls().find(button=>button.getClientRects().length);
   if(replacement){if(!replacement.disabled)replacement.click();return;}
   if(typeof dialog.requestClose==="function")dialog.requestClose("cancel");
   else if(dialog.dispatchEvent(new Event("cancel",{cancelable:true})))dialog.close("cancel");
 });
 const header=dialog.classList.contains("upload-modal")?dialog.querySelector(".upload-progress-heading"):null;
 (header||dialog).append(control);
}
function refreshDialogCloses(root=document){if(root instanceof HTMLDialogElement)ensureDialogClose(root);root.querySelectorAll?.("dialog[open]").forEach(ensureDialogClose);}
refreshDialogCloses();
const dialogCloseObserver=new MutationObserver(records=>{
 const affected=new Set();
 for(const record of records){
   const target=record.target instanceof Element?record.target:null;
   const parent=target?.closest("dialog[open]");if(parent)affected.add(parent);
   for(const node of record.addedNodes??[])if(node instanceof Element){if(node.matches("dialog[open]"))affected.add(node);node.querySelectorAll("dialog[open]").forEach(dialog=>affected.add(dialog));}
 }
 affected.forEach(ensureDialogClose);
});
dialogCloseObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["open","hidden","aria-label","title"]});

/* Workspace announcements remain visible as page banners; the navbar notification bell is removed. */
if(rail){
 async function loadAnnouncements(){const r=await fetch("/api/account/notifications",{cache:"no-store"});if(!r.ok)throw Error("Notifications unavailable.");return r.json();}
 const promo=document.createElement("aside");
 promo.className="site-promo announcement-promo";
 promo.hidden=true;
 document.querySelector("main")?.prepend(promo);
 function announcement(n,host){
   const article=document.createElement("article"),title=document.createElement("strong"),text=document.createElement("p");
   title.textContent=n.title;text.textContent=n.message;article.append(title,text);
   if(n.link){const link=document.createElement("a");link.href=n.link;link.textContent="Open";article.append(link);}
   if(!n.read_at){
     const read=document.createElement("button");read.type="button";read.textContent="Mark read";
     read.onclick=async()=>{read.disabled=true;try{const r=await fetch("/api/account/notification-read",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:n.id})});if(!r.ok)throw Error();read.remove();await refresh();}catch{read.textContent="Retry";read.disabled=false;}};
     article.append(read);
   }
   article.className="announcement-item";host.append(article);
 }
 async function refresh(){
   try{
     const d=await loadAnnouncements(),unread=(d.announcements||[]).filter(x=>!x.read_at),featured=unread.find(x=>x.show_banner);
     promo.hidden=!featured;
     if(featured?.id!==promo.dataset.id){promo.replaceChildren();promo.dataset.id=featured?.id||"";if(featured)announcement(featured,promo);}
   }catch{promo.hidden=true;}
 }
 void refresh();setInterval(()=>{if(!document.hidden)void refresh();},60000);
}

// Keep the same clean OneDock logo on every page and for every account tier.

// Landing-page back-to-top control.
const backToTop=document.querySelector(".back-to-top");
if(backToTop){
  const updateBackToTop=()=>{backToTop.hidden=window.scrollY<420;};
  window.addEventListener("scroll",updateBackToTop,{passive:true});
  updateBackToTop();
  backToTop.addEventListener("click",()=>window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"}));
}


// Shared upload activity: only appears while transfers are active.
(()=>{
 if(!document.querySelector(".od-drawer[data-workspace=\"true\"]"))return;
 const header=document.querySelector(".zunko-site-header-inner");if(!header||document.querySelector("#onedock-activity-trigger"))return;
 const trigger=document.createElement("button");trigger.type="button";trigger.id="onedock-activity-trigger";trigger.className="onedock-activity-trigger";trigger.hidden=true;trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-label","Upload activity");
 trigger.innerHTML='<span class="onedock-activity-ring" aria-hidden="true"></span><span class="onedock-activity-label">Activity</span><span class="onedock-activity-count" aria-live="polite"></span>';
 const drawer=document.createElement("section");drawer.id="onedock-activity-drawer";drawer.className="onedock-activity-drawer";drawer.hidden=true;drawer.setAttribute("role","dialog");drawer.setAttribute("aria-modal","false");drawer.setAttribute("aria-labelledby","onedock-activity-title");
 const top=document.createElement("header");top.className="onedock-activity-head";const title=document.createElement("h2");title.id="onedock-activity-title";title.textContent="Upload activity";const close=document.createElement("button");close.type="button";close.className="onedock-activity-close";close.setAttribute("aria-label","Close activity");close.textContent="×";top.append(title,close);
 const summary=document.createElement("p");summary.className="onedock-activity-summary";summary.textContent="Your recent uploads";const list=document.createElement("ul");list.className="onedock-activity-list";list.setAttribute("aria-label","Upload activity items");drawer.append(top,summary,list);document.body.append(drawer);header.append(trigger);
 const entries=new Map();let drawerOpened=false;
 const active=e=>["uploading","saving","queued"].includes(e.status);
 const fmt=n=>{if(!Number.isFinite(n)||n<=0)return "0 B";const u=["B","KB","MB","GB"];let i=0;while(n>=1024&&i<u.length-1){n/=1024;i++;}return n.toFixed(i?1:0)+" "+u[i];};
 function render(){const rows=[...entries.values()].slice(-30).reverse();const running=rows.filter(active).length;trigger.hidden=running===0&&!drawerOpened;trigger.querySelector(".onedock-activity-count").textContent=running?String(running):"";trigger.setAttribute("aria-label",running?running+" uploads active":"Upload activity");trigger.classList.toggle("is-active",running>0);list.replaceChildren();summary.textContent=running?running+ (running===1?" upload in progress":" uploads in progress"):rows.length?"Recent upload activity":"No uploads yet";
 for(const e of rows){const li=document.createElement("li");li.className="onedock-activity-item status-"+e.status;const meta=document.createElement("div");meta.className="onedock-activity-meta";const name=document.createElement("strong");name.textContent=e.name;name.title=e.name;const state=document.createElement("span");state.textContent=e.status==="saving"?"Saving to OneDock":e.status==="success"?"Completed":e.status==="failure"?"Failed":e.status==="queued"?"Queued":"Uploading";meta.append(name,state);li.append(meta);
 if(e.status==="uploading"||e.status==="saving"){const p=document.createElement("progress");p.max=e.total||1;p.value=Math.min(e.loaded||0,e.total||1);p.setAttribute("aria-label","Upload progress for "+e.name);li.append(p);const bytes=document.createElement("small");bytes.textContent=fmt(e.loaded||0)+" of "+fmt(e.total||0)+(e.status==="saving"?" · Finalising":"");li.append(bytes);}
 if(e.status==="failure"){const err=document.createElement("small");err.className="onedock-activity-error";err.textContent=e.error||"Upload failed";li.append(err);if(typeof e.retry==="function"){const retry=document.createElement("button");retry.type="button";retry.textContent="Retry";retry.onclick=()=>{e.status="queued";render();Promise.resolve().then(e.retry).catch(()=>{});};li.append(retry);}}
 if(e.status==="success"){const done=document.createElement("small");done.textContent="Upload complete";li.append(done);}list.append(li);
 }
 }
 trigger.addEventListener("click",()=>{drawerOpened=!drawerOpened;drawer.hidden=!drawerOpened;trigger.setAttribute("aria-expanded",String(drawerOpened));if(drawerOpened){trigger.hidden=false;close.focus();}else render();});
 close.addEventListener("click",()=>{drawerOpened=false;drawer.hidden=true;trigger.setAttribute("aria-expanded","false");render();trigger.focus();});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&drawerOpened){drawerOpened=false;drawer.hidden=true;trigger.setAttribute("aria-expanded","false");render();trigger.focus();}});
 window.addEventListener("onedock:upload",event=>{const d=event.detail||{};if(!d.id)return;const e=entries.get(d.id)||{id:d.id,name:d.name||"Upload",status:"queued",loaded:0,total:d.total||0};if(d.name)e.name=d.name;if(d.total)e.total=d.total;if(d.type==="start"){e.status="uploading";e.retry=d.retry||e.retry;}if(d.type==="progress"){e.status="uploading";e.loaded=d.loaded||0;e.total=d.total||e.total;}if(d.type==="saving"){e.status="saving";e.loaded=d.loaded||e.loaded;e.total=d.total||e.total;}if(d.type==="success"){e.status="success";e.loaded=d.total||e.loaded;e.total=d.total||e.total;}if(d.type==="failure"){e.status="failure";e.error=d.error||"Upload failed";e.retry=d.retry||e.retry;}entries.set(d.id,e);render();if(d.type==="success"&&!drawerOpened){trigger.hidden=true;setTimeout(()=>{if(!drawerOpened)entries.delete(d.id);render();},6500);}});
 render();
})();


/* Shared company address footer on every page using the site navigation. */
(()=>{
 if(document.querySelector(".onedock-company-footer"))return;
 const footer=document.createElement("footer");
 footer.className="onedock-company-footer";
 footer.setAttribute("aria-label","Company address");
 footer.textContent="OneDock Cloud, 120 Triple Diamond Blvd, Unit E, Suite AAD5JW, North Venice, FL 34275-3641, USA";
 footer.style.cssText="box-sizing:border-box;width:100%;padding:12px 18px 16px;text-align:center;font:400 11px/1.5 system-ui,-apple-system,\"Segoe UI\",sans-serif;color:var(--z-muted,#718096);border-top:1px solid var(--z-border,#dce3ec);background:var(--z-surface,#fff);";
 document.body.append(footer);
})();

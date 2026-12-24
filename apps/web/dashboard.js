import {player} from "./music-global.js?v=left-persistent-1";
const $=id=>document.getElementById(id);
async function api(path,body){const r=await fetch("/api/account/"+path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});if(!r.ok)throw Error("Information unavailable");return r.json();}
const apps=[["Drive","/drive","Files and folders","folder"],["Photos","/photos","Your photo library","image"],["Music","/drive?view=music","Listen to your collection","music"],["Videos","/drive?view=videos","Watch your videos","video"],["Office Suite","/office","Documents and spreadsheets","file"],["Backup & Sync","/sync","Protect your files and synchronise devices","sync"],["Transfer","/transfer","Send files securely","transfer"],["Vault","/vault","Private encrypted storage","lock"],["Convert","/convert","Convert files locally","refresh"],["Tools","/tools","File conversion and utilities","refresh"],["OneDock Life","/life","Your personal organiser and important records","life"]];
const paths={folder:"M3 7h7l2 2h9v11H3z",image:"M3 3h18v18H3z M3 17l6-6 5 5 3-3 4 4",music:"M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0",video:"M3 5h18v14H3z M10 9l5 3-5 3z",file:"M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h8",cloud:"M5 17a5 5 0 0 1 0-10 7 7 0 0 1 13-1 5 5 0 0 1 1 11 M12 11v10m-4-6 4-4 4 4",sync:"M20 4v5h-5 M4 20v-5h5 M4 10a8 8 0 0 1 14-5l2 4 M20 14a8 8 0 0 1-14 5l-2-4",transfer:"M3 7h18m-4-4 4 4-4 4 M21 17H3m4-4-4 4 4 4",lock:"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",life:"M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11z"};
Object.assign(paths,{folder:"M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",image:"M3 5h18v14H3z M3 16l6-6 5 5 3-3 4 4 M15 8h.01",music:"M3 14v-3a9 9 0 0 1 18 0v3 M3 13h4v8H5a2 2 0 0 1-2-2z M21 13h-4v8h2a2 2 0 0 0 2-2z",video:"M3 4h18v16H3z M3 8h18 M7 4v4 M13 4v4 M10 11l5 3-5 3z",file:"M5 3h9l5 5v13H5z M14 3v6h5 M8 12h8 M8 16h8",upload:"M12 16V3m-5 5 5-5 5 5 M4 16v5h16v-5",add:"M3 6h7l2 2h9v12H3z M12 11v6 M9 14h6",refresh:"M20 7v5h-5 M4 17v-5h5 M4 10a8 8 0 0 1 14-5l2 3 M20 14a8 8 0 0 1-14 5l-2-3",chevron:"m9 5 7 7-7 7",clock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2",storage:"M4 4h16v16H4z M4 14h16 M7 17h.01 M10 17h.01"});
function icon(key){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");const p=document.createElementNS(svg.namespaceURI,"path");p.setAttribute("d",paths[key]);svg.append(p);return svg;}
const layout=JSON.parse($("main").dataset.layout||"null");
let recentKey="";
const appKey=app=>app[1]==="/tools"?"tools":app[3];
function applyLayout(){
  if(!layout)return;
  $("welcome").nextElementSibling.textContent=layout.subtitle;
  $("quick-title").textContent=layout.quickTitle;
  $("apps-title").textContent=layout.appsTitle;
  function arrange(parent,items,nodes){
    for(const item of items){
      const element=nodes[item.key];
      element.dataset.suppressed=String(!item.visible);
      element.hidden=!item.visible;
      parent.append(element);
    }
  }
  const quick=$("quick-title").parentElement,applications=$("apps-title").parentElement;
  const widgets=document.querySelector(".dashboard-columns");
  arrange($("main"),layout.sections,{quick,applications,widgets});
  const actions=document.querySelector(".dashboard-actions");
  const [upload,photos,folder,documentLink,transfer,convert,tools]=actions.children;
  arrange(actions,layout.shortcuts,{upload,photos,folder,document:documentLink,transfer,convert,tools});
  const [files,storage,images,music,documents,versions]=widgets.children;
  arrange(widgets,layout.widgets,{files,storage,photos:images,music,documents,versions});
}
function orderedApps(){
  if(!layout)return apps;
  const ordered=layout.apps.filter(i=>i.visible).map(i=>apps.find(app=>appKey(app)===i.key));
  if(!layout.recent)return ordered;
  try{
    const recent=JSON.parse(localStorage.getItem(recentKey)||"[]");
    const rank=key=>recent.includes(key)?recent.indexOf(key):Infinity;
    ordered.sort((a,b)=>rank(appKey(a))-rank(appKey(b)));
  }catch{}
  return ordered;
}
$("dashboard-apps").addEventListener("click",event=>{
  const key=event.target.closest("[data-launch]")?.dataset.launch;
  if(!key||!layout?.recent||!recentKey)return;
  try{
    const previous=JSON.parse(localStorage.getItem(recentKey)||"[]");
    localStorage.setItem(recentKey,JSON.stringify([key,...previous.filter(i=>i!==key)].slice(0,5)));
  }catch{}
});

function renderApps(available,disabled=[]){
  for(const link of document.querySelectorAll(".dashboard a[href]")){
    const path=link.pathname==="/drive"&&["music","videos"].includes(new URL(link.href).searchParams.get("view"))?link.pathname+link.search:
      link.pathname.startsWith("/office/")?"/office":link.pathname;
    link.hidden=link.dataset.suppressed==="true"||disabled.includes(path);
  }
  $("dashboard-apps").replaceChildren();for(const [name,url,desc,key] of orderedApps()){if(disabled.includes(url))continue;const a=document.createElement("a");const needsStorage=["Photos","Music","Videos","Backup & Sync","Transfer"].includes(name);a.href=needsStorage&&!available?"/roadmap":url;const title=document.createElement("strong"),detail=document.createElement("small");title.textContent=name;detail.textContent=needsStorage&&!available?"Currently unavailable":desc;a.dataset.app=key;a.dataset.launch=url==="/tools"?"tools":key;const arrow=icon("chevron");arrow.classList.add("dashboard-arrow");a.append(icon(key),title,detail,arrow);$("dashboard-apps").append(a);}}
function date(value){return value?new Date(value).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"";}
function rows(id,items,link,label,time){const host=$(id);host.replaceChildren();if(!items.length){host.textContent="Nothing here yet.";return;}for(const item of items){const a=document.createElement("a");a.className="dashboard-row";a.href=link(item);const name=document.createElement("span"),meta=document.createElement("small");name.textContent=label(item);meta.textContent=date(time(item));a.append(name,meta);host.append(a);}}
function unavailable(...ids){for(const id of ids)$(id).textContent="Information currently unavailable.";}
function bytes(value){return (Number(value)/1073741824).toLocaleString("en-GB",{maximumFractionDigits:2})+" GiB";}
async function start(){let session;try{session=await api("session");}catch{location.replace("/");return;}const user=session?.user;if(!user){location.replace("/");return;}recentKey="zunko:recent-apps:"+user.id;
  const name=user.name||user.username||"";
  $("welcome").textContent=layout?layout.welcome.replaceAll("{name}",()=>name||"there"):"Welcome back"+(name?", "+name:"")+".";
  renderApps(false);
await refreshDashboard();}
let refreshing=false;
async function refreshDashboard(){if(refreshing)return;refreshing=true;try{
await Promise.allSettled([(async()=>{try{const d=await api("dashboard");renderApps(d.storageAvailable,d.disabled);const folder=f=>"/drive?"+new URLSearchParams({...(f.folder_id?{folder:f.folder_id}:{}),open:f.id});rows("recent-files",d.recent,folder,f=>f.name,f=>f.updated_at);rows("upload-activity",d.uploads||[],folder,f=>f.name+(Number(f.revision)>1?" (new version)":""),f=>f.uploaded_at);const photos=$("recent-photos");photos.replaceChildren();if(!d.photos.length)photos.textContent="No recently viewed photographs.";for(const f of d.photos){const a=document.createElement("a");a.href="/photos?open="+encodeURIComponent(f.id);const img=document.createElement("img");img.src="/api/account/drive/preview?id="+encodeURIComponent(f.id);img.alt=f.name;img.loading="lazy";img.onerror=()=>{img.remove();a.textContent=f.name;};a.append(img);photos.append(a);}const musicHost=$("recent-music");musicHost.replaceChildren();if(!d.music.length){musicHost.textContent="Nothing here yet.";}for(const track of d.music){const row=document.createElement("div");row.className="dashboard-row dashboard-music-row";const link=document.createElement("a");link.href="/drive?view=music&open="+encodeURIComponent(track.id);link.textContent=track.name;const play=document.createElement("button");play.type="button";play.className="dashboard-music-play";play.textContent="▶";play.setAttribute("aria-label","Play "+track.name);play.onclick=()=>player.activate({...track,playable:true});row.append(link,play);musicHost.append(row);}const used=Number(d.usage.used_bytes??d.usage.usedBytes),limit=Number(d.usage.limit_bytes??d.usage.limitBytes);if(!Number.isFinite(used)||!Number.isFinite(limit))throw Error("Storage unavailable");const pct=limit>0?Math.min(100,Math.max(0,used/limit*100)):0;$("storage-status").textContent=bytes(used)+" used of "+bytes(limit);$("storage-percent").textContent=Math.round(pct)+"%";$("dashboard-storage-ring").style.setProperty("--storage-percent",pct+"%");$("dashboard-storage-ring").setAttribute("aria-label",Math.round(pct)+" percent of storage used");if(limit>0){$("storage-meter").value=pct;$("storage-meter").hidden=false;}}catch{unavailable("recent-files","upload-activity","recent-photos","recent-music","storage-status");}})(),(async()=>{try{const d=await api("office/list?page=1");rows("recent-docs",d.documents.slice(0,6),f=>"/office?id="+encodeURIComponent(f.id),f=>f.title,f=>f.updated_at);}catch{unavailable("recent-docs");}})(),(async()=>{try{const d=await api("sync-devices",{});const devices=d.devices.filter(x=>!x.revoked_at);const lastContact=devices.map(x=>x.last_seen_at).filter(Boolean).sort().at(-1);$("sync-status").textContent=devices.length?devices.length+" registered device"+(devices.length===1?"":"s")+". Last contact: "+(lastContact?date(lastContact):"Not connected yet"):"No registered devices.";const bannerSync=$("dashboard-sync-status");if(bannerSync)bannerSync.textContent=devices.length?(lastContact?"Sync connected · Last device contact "+new Date(lastContact).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"}):"Sync connected · "+devices.length+" registered device"+(devices.length===1?"":"s")):"No connected devices";}catch{unavailable("sync-status");const bannerSync=$("dashboard-sync-status");if(bannerSync)bannerSync.textContent="Sync status unavailable";}})()]);}finally{refreshing=false;}}
for(const [i,a] of [...document.querySelectorAll(".dashboard-actions a")].entries())a.prepend(icon(["upload","image","add","file","transfer"][i]));for(const [i,h] of [...document.querySelectorAll(".dashboard-panel h2")].entries())h.prepend(icon(["clock","storage","sync","image","music","file","upload"][i]));$("dashboard-refresh").prepend(icon("refresh"));
async function loadReferralRewards(){
  const link=$("referral-link"),copy=$("referral-copy"),progress=$("referral-progress"),status=$("referral-status");
  if(!link||!copy||!progress||!status)return;
  try{
    const data=await api("referrals");
    link.value=data.link;
    progress.textContent=data.successful+" / "+data.limit+" successful referrals · "+data.remaining+" remaining";
    status.textContent=data.pending
      ? data.pending+" referral"+(data.pending===1?" is":"s are")+" waiting for verification and a first upload. Both users receive 10 GB when the referral qualifies."
      : "You have earned "+data.successful*10+" GB through referrals. Up to five successful referrals are available.";
    copy.disabled=false;
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(link.value);copy.textContent="Copied!";setTimeout(()=>copy.textContent="Copy referral link",1800);}
      catch{link.focus();link.select();status.textContent="Select and copy your referral link."; }
    };
  }catch{progress.textContent="Referral rewards unavailable";status.textContent="Please refresh to try again.";}
}
applyLayout();
void loadReferralRewards();
void start().catch(()=>{unavailable("recent-files","upload-activity","recent-photos","recent-music","storage-status","recent-docs","sync-status");});
$("dashboard-refresh").onclick=()=>void refreshDashboard();setInterval(()=>{if(!document.hidden&&$("dashboard-sync-status").textContent)void refreshDashboard();},60000);

document.addEventListener("visibilitychange",()=>{if(!document.hidden&&$("dashboard-updated").textContent)void refreshDashboard();});window.addEventListener("focus",()=>{if($("dashboard-sync-status").textContent)void refreshDashboard();});

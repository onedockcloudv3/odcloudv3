const $=id=>document.getElementById(id);
const checks=[
 {name:"Account session",group:"Platform",kind:"api",path:"/api/account/session",description:"Sign-in session and account authentication."},
 {name:"Dashboard data",group:"Platform",kind:"api",path:"/api/account/dashboard",description:"Account overview, storage and recent activity."},
 {name:"Drive",group:"Storage & files",path:"/drive",description:"File and folder workspace."},
 {name:"Photos",group:"Storage & files",path:"/photos",description:"Photo library and previews."},
 {name:"Music",group:"Media",path:"/music",description:"Music library and playback workspace."},
 {name:"Videos",group:"Media",path:"/videos",description:"Video library and playback workspace."},
 {name:"Office Suite",group:"Productivity",path:"/office",description:"Documents, spreadsheets and presentations."},
 {name:"Backup & Sync",group:"Storage & files",path:"/sync",description:"Backup and device synchronisation."},
 {name:"Transfer",group:"Storage & files",path:"/transfer",description:"Secure file transfers."},
 {name:"Vault",group:"Security",path:"/vault",description:"Private encrypted storage."},
 {name:"Sign",group:"Productivity",path:"/sign",description:"Document signing."},
 {name:"Convert",group:"Tools",path:"/convert",description:"File conversion tools."},
 {name:"Tools",group:"Tools",path:"/tools",description:"Utilities and workspace tools."},
 {name:"Radio",group:"Media",path:"/radio",description:"OneDock Radio."},
 {name:"OneDock Life",group:"Life",path:"/life",description:"Personal organiser and Life workspace."},
 {name:"Family",group:"Memberships",path:"/family",description:"Family membership and shared access."},
 {name:"Business",group:"Memberships",path:"/business",description:"Business workspace and team tools."},
 {name:"Add-ons",group:"Account",path:"/addons",description:"Manage OneDock add-ons."},
 {name:"Downloads",group:"Account",path:"/download",description:"OneDock apps and downloads."},
 {name:"Account settings",group:"Account",path:"/account",description:"Profile, security and billing settings."}
];
let running=false;
function setOverall(state,title,detail){
 const mark=$("overall-mark");mark.className="status-overview-mark "+state;mark.textContent=state==="good"?"✓":state==="bad"?"!":state==="mixed"?"!":"—";
 $("overall-title").textContent=title;$("overall-detail").textContent=detail;
}
function renderPending(){
 const host=$("status-list");host.replaceChildren();
 for(const item of checks){const row=document.createElement("article");row.className="status-item";
  const copy=document.createElement("div");copy.className="status-item-copy";
  const name=document.createElement("strong");name.textContent=item.name;
  const desc=document.createElement("p");desc.textContent=item.description;
  const group=document.createElement("small");group.textContent=item.group;
  copy.append(name,desc,group);const badge=document.createElement("span");badge.className="status-pill pending";badge.textContent="Waiting";
  row.append(copy,badge);host.append(row);
 }
}
function renderResult(item,result){
 const row=document.createElement("article");row.className="status-item";
 const copy=document.createElement("div");copy.className="status-item-copy";
 const name=document.createElement("strong");name.textContent=item.name;
 const desc=document.createElement("p");desc.textContent=result.detail||item.description;
 const group=document.createElement("small");group.textContent=item.group;
 copy.append(name,desc,group);
 const badge=document.createElement("span");badge.className="status-pill "+result.state;badge.textContent=result.label;
 const timing=document.createElement("small");timing.className="status-time";timing.textContent=result.ms+" ms";
 const right=document.createElement("div");right.className="status-item-result";right.append(badge,timing);
 row.append(copy,right);return row;
}
async function probe(item){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);const started=performance.now();
 try{
  const response=await fetch(item.path,{method:"GET",credentials:"same-origin",cache:"no-store",redirect:"follow",headers:{"Accept":item.kind==="api"?"application/json":"text/html"},signal:controller.signal});
  const ms=Math.round(performance.now()-started);
  if(response.status===401||response.status===403)return {state:"restricted",label:"Access restricted",detail:"This feature requires an additional permission or plan.",ms};
  if(response.status===404)return {state:"bad",label:"Not available",detail:"The service returned a 404 response.",ms};
  if(!response.ok)return {state:"bad",label:"Issue detected",detail:"The service returned HTTP "+response.status+".",ms};
  if(item.kind==="api"){
   const type=response.headers.get("content-type")||"";
   if(!type.includes("json"))return {state:"bad",label:"Unexpected response",detail:"The endpoint did not return the expected JSON response.",ms};
  }
  return {state:"good",label:"Operational",detail:item.kind==="api"?"Live API responded successfully.":"Workspace route responded successfully.",ms};
 }catch(error){
  const ms=Math.round(performance.now()-started);
  return {state:"bad",label:error.name==="AbortError"?"Timed out":"Connection failed",detail:error.name==="AbortError"?"The check exceeded 12 seconds.":"Could not reach this service from your browser.",ms};
 }finally{clearTimeout(timer);}
}
async function run(){
 if(running)return;running=true;const button=$("run-checks");button.disabled=true;button.textContent="Checking…";
 setOverall("pending","Checks in progress","Testing "+checks.length+" OneDock services and features.");
 $("check-progress").textContent="0 / "+checks.length+" checked";
 $("passed-count").textContent="0";$("attention-count").textContent="0";$("restricted-count").textContent="0";
 const host=$("status-list");host.replaceChildren();
 const results=[];let complete=0;
 const batch=async item=>{
  const result=await probe(item);results.push(result);host.append(renderResult(item,result));complete++;
  $("check-progress").textContent=complete+" / "+checks.length+" checked";
  $("passed-count").textContent=results.filter(x=>x.state==="good").length;
  $("attention-count").textContent=results.filter(x=>x.state==="bad").length;
  $("restricted-count").textContent=results.filter(x=>x.state==="restricted").length;
 };
 await Promise.all(checks.map(batch));
 const failed=results.filter(x=>x.state==="bad").length,restricted=results.filter(x=>x.state==="restricted").length,passed=results.filter(x=>x.state==="good").length;
 const state=failed?"bad":restricted?"mixed":"good";
 setOverall(state,failed?"Some services need attention":restricted?"Core checks passed; some features are restricted":"All checked services are operational",
  passed+" operational · "+failed+" need attention · "+restricted+" restricted");
 $("last-checked").textContent="Last checked "+new Date().toLocaleString("en-GB");
 button.disabled=false;button.textContent="↻ Run all checks";running=false;
}
$("run-checks").addEventListener("click",run);
renderPending();

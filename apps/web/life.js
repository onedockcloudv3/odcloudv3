const $=selector=>document.querySelector(selector);
const status=$("#life-status");
const profileForm=$("#life-profile-form");
const documentForm=$("#life-document-form");
const picker=$("#life-file-picker");
const documentFilter=$("#life-document-filter");
let files=[];
const escape=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const lifeWorkspaceId=new URLSearchParams(location.search).get("workspace")||"";
async function api(path,options={}){
 if(lifeWorkspaceId&&!path.startsWith("shares")){const [route,query=""]=path.split("?");const params=new URLSearchParams(query);params.set("workspace",lifeWorkspaceId);path=route+"?"+params.toString();}
 const response=await fetch("/api/life/"+path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...options.headers}});
 let data={};try{data=await response.json();}catch{}
 if(response.status===401){location.replace("/account?next=%2Flife");throw new Error("Sign in to use OneDock Life.");}
 if(!response.ok)throw new Error(data.error||"OneDock Life could not complete that request.");
 return data;
}
function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
function formValues(){return Object.fromEntries(new FormData(profileForm).entries());}
function populateProfile(profile){
 for(const [key,value] of Object.entries(profile||{})){const input=profileForm.elements.namedItem(key);if(input)input.value=value||"";}
}
function renderRecent(items){
 const list=$("#life-recent-files");list.replaceChildren();
 if(!items?.length){list.innerHTML='<li class="life-muted">No files have been added to Drive yet.</li>';return;}
 for(const item of items){const li=document.createElement("li");li.innerHTML='<span class="life-file-name">'+escape(item.name)+'</span><a href="/drive">Open Drive</a>';list.append(li);}
}
function renderDocuments(){
 const linked=files.filter(file=>file.linked),search=($("#life-document-search")?.value||"").trim().toLowerCase(),sort=$("#life-document-sort")?.value||"name";
 $("#life-document-count").textContent=String(linked.length);
 $("#life-documents-summary").textContent=linked.length+" important document"+(linked.length===1?"":"s")+" linked";
 picker.replaceChildren(new Option("Choose a Drive file",""));
 for(const file of files.filter(file=>!file.linked))picker.add(new Option(file.name,file.id));
 if(picker.options.length===1)picker.add(new Option("No unlinked Drive files available",""));
 const list=$("#life-document-list");list.replaceChildren();
 const visible=linked.filter(file=>(documentFilter.value==="all"||(file.category||"personal")===documentFilter.value)&&[file.name,file.note,file.category].join(" ").toLowerCase().includes(search)).sort((a,b)=>sort==="expiry"?(a.expiry_date||"9999-12-31").localeCompare(b.expiry_date||"9999-12-31"):sort==="recent"?String(b.updated_at||"").localeCompare(String(a.updated_at||"")):a.name.localeCompare(b.name));
 if(!visible.length){const empty=document.createElement("li");empty.className="life-muted";empty.textContent=linked.length?"No documents match your search or category.":"No documents linked yet. Choose a file from Drive to get started.";list.append(empty);return;}
 for(const file of visible){
  const li=document.createElement("li");li.className="life-document-item";
  const detail=document.createElement("div"),link=document.createElement("a");link.href="/drive";link.textContent=file.name;
  const expiry=file.expiry_date?new Date(file.expiry_date+"T00:00:00"):null,days=expiry?Math.ceil((expiry-new Date(new Date().toDateString()))/86400000):null;
  const meta=document.createElement("div");meta.className="life-file-meta";meta.textContent=[file.category||"personal",file.note||"Stored securely in OneDock Drive",file.expiry_date?"Expires "+formatAgendaDate(file.expiry_date):"No expiry date"].join(" · ");
  if(days!==null){const badge=document.createElement("span");badge.className="life-document-expiry "+(days<0?"is-expired":days<=30?"is-due":"");badge.textContent=days<0?"Expired":days===0?"Expires today":days<=30?"Expires in "+days+" days":"Expiry scheduled";meta.append(" · ",badge);}
  detail.append(link,meta);
  const actions=document.createElement("div");actions.className="life-document-actions";
  const preview=document.createElement("a");preview.className="life-secondary-button";preview.href="/drive";preview.textContent="Preview in Drive";preview.setAttribute("aria-label","Open "+file.name+" in Drive to preview");
  const edit=document.createElement("button");edit.type="button";edit.className="life-secondary-button";edit.textContent="Edit details";edit.addEventListener("click",()=>{picker.value=file.id;$("#life-document-category").value=file.category||"personal";documentForm.elements.expiryDate.value=file.expiry_date||"";documentForm.elements.note.value=file.note||"";documentForm.scrollIntoView({behavior:"smooth",block:"center"});message("Update the category, expiry date or note, then save.");});
  const unlink=document.createElement("button");unlink.type="button";unlink.className="life-secondary-button";unlink.textContent="Remove";unlink.setAttribute("aria-label","Remove "+file.name+" from Life");unlink.addEventListener("click",async()=>{unlink.disabled=true;try{await api("documents?fileId="+encodeURIComponent(file.id),{method:"DELETE"});await loadDocuments();message("Document removed from Life. The original remains in Drive.");}catch(error){message(error.message,true);unlink.disabled=false;}});
  actions.append(preview,edit,unlink);li.append(detail,actions);list.append(li);
 }
}
async function loadOverview(){
 const data=await api("overview");
 $("#life-drive-count").textContent=String(data.driveFiles??0);
 $("#life-document-count").textContent=String(data.lifeDocuments??0);
 $("#life-profile-completion").textContent=data.profileComplete?"Started":"Not set up";
 renderRecent(data.recent);
}
function formatAgendaDate(value){
 const date=new Date(value+"T00:00:00");
 return Number.isNaN(date.getTime())?"Date unavailable":new Intl.DateTimeFormat(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"}).format(date);
}
function renderAgenda(items){
 const list=$("#life-agenda-list"),count=$("#life-agenda-count");
 if(!list||!count)return;
 list.replaceChildren();
 count.textContent=items.length+" item"+(items.length===1?"":"s");const agendaStat=$("#life-agenda-stat");if(agendaStat)agendaStat.textContent=String(items.length);
 if(!items.length){
  const empty=document.createElement("li");empty.className="life-muted";empty.textContent="Nothing upcoming. Add a task, bill, renewal or important date and it will appear here.";list.append(empty);return;
 }
 const destinations={Task:"/life/tasks",Bill:"/life/bills",Renewal:"/life/renewals",Appointment:"/life/dates","Important date":"/life/dates"};
 for(const item of items){
  const li=document.createElement("li");li.className="life-agenda-item";
  const main=document.createElement("div");main.className="life-agenda-main";
  const heading=document.createElement("div");heading.className="life-agenda-heading";
  const title=document.createElement("strong");title.textContent=item.title||item.type;
  const kind=document.createElement("span");kind.className="life-agenda-type";kind.textContent=item.type;
  heading.append(title,kind);
  const detail=document.createElement("p");detail.textContent=item.detail||"";
  const date=document.createElement("time");date.dateTime=item.date;date.textContent=formatAgendaDate(item.date);
  if(item.overdue){date.className="life-agenda-overdue";date.textContent="Overdue · "+date.textContent;}
  main.append(heading);if(item.detail)main.append(detail);main.append(date);
  const link=document.createElement("a");link.className="life-agenda-open";link.href=destinations[item.type]||"/life/reminders";link.textContent="View";
  li.append(main,link);list.append(li);
 }
}
async function loadAgenda(){
 const data=await api("reminders");
 renderAgenda(data.reminders||[]);
}
async function loadProfile(){const data=await api("profile");populateProfile(data.profile);}
async function loadDocuments(){const data=await api("documents");files=data.files||[];renderDocuments();}
const lifeSearchInput=$("#life-global-search"),lifeSearchResults=$("#life-global-search-results");
let lifeSearchTimer=null,lifeSearchRequest=0;
function closeLifeSearch(){if(!lifeSearchResults||!lifeSearchInput)return;lifeSearchResults.hidden=true;lifeSearchInput.setAttribute("aria-expanded","false");}
function renderLifeSearchResults(results,query){
 lifeSearchResults.replaceChildren();
 if(!results.length){const empty=document.createElement("p");empty.className="life-search-empty";empty.textContent='No Life records found for "'+query+'".';lifeSearchResults.append(empty);}
 for(const result of results){
  const link=document.createElement("a");link.className="life-search-result";link.href=result.url+(lifeWorkspaceId?"?workspace="+encodeURIComponent(lifeWorkspaceId):"");link.setAttribute("role","option");
  const heading=document.createElement("span"),kind=document.createElement("small"),detail=document.createElement("span");
  heading.textContent=result.title;kind.textContent=result.type;detail.textContent=[result.detail,result.date].filter(Boolean).join(" · ");
  link.append(heading,kind);if(detail.textContent)link.append(detail);lifeSearchResults.append(link);
 }
 lifeSearchResults.hidden=false;lifeSearchInput.setAttribute("aria-expanded","true");
}
async function runLifeSearch(){
 const query=lifeSearchInput.value.trim(),request=++lifeSearchRequest;
 if(query.length<2){closeLifeSearch();return;}
 lifeSearchResults.replaceChildren();const loading=document.createElement("p");loading.className="life-search-empty";loading.textContent="Searching your Life records…";lifeSearchResults.append(loading);lifeSearchResults.hidden=false;lifeSearchInput.setAttribute("aria-expanded","true");
 try{const data=await api("search?q="+encodeURIComponent(query));if(request!==lifeSearchRequest)return;renderLifeSearchResults(data.results||[],query);}
 catch(error){if(request!==lifeSearchRequest)return;lifeSearchResults.replaceChildren();const item=document.createElement("p");item.className="life-search-empty";item.textContent=error.message;lifeSearchResults.append(item);lifeSearchResults.hidden=false;}
}
if(lifeSearchInput&&lifeSearchResults){
 lifeSearchInput.addEventListener("input",()=>{clearTimeout(lifeSearchTimer);lifeSearchTimer=setTimeout(runLifeSearch,220);});
 lifeSearchInput.addEventListener("focus",()=>{if(lifeSearchInput.value.trim().length>=2)runLifeSearch();});
 lifeSearchInput.addEventListener("keydown",event=>{if(event.key==="Escape")closeLifeSearch();if(event.key==="Enter"){event.preventDefault();runLifeSearch();}});
 document.addEventListener("click",event=>{if(!event.target.closest(".life-topbar-search"))closeLifeSearch();});
}


const dateOnly=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||""))?new Date(value+"T00:00:00"):null;
const dayDiff=(value,today)=>{const date=dateOnly(value);return date?Math.round((date-today)/86400000):null;};
function renderInsightList(id,items,empty){
 const list=$("#"+id);if(!list)return;list.replaceChildren();
 if(!items.length){const li=document.createElement("li");li.className="life-muted";li.textContent=empty;list.append(li);return;}
 for(const item of items.slice(0,4)){const li=document.createElement("li");li.textContent=item;list.append(li);}
}
function renderLifeInsights({tasks=[],bills=[],dates=[],members=[],documents=[]}){
 const today=new Date();today.setHours(0,0,0,0);
 const overdue=tasks.filter(x=>x.status!=="done"&&dayDiff(x.dueDate,today)!==null&&dayDiff(x.dueDate,today)<0);
 const dueBills=bills.filter(x=>x.status!=="paid"&&dayDiff(x.dueDate,today)!==null&&dayDiff(x.dueDate,today)>=0&&dayDiff(x.dueDate,today)<=7);
 const expiring=documents.filter(x=>x.expiry_date&&dayDiff(x.expiry_date,today)!==null&&dayDiff(x.expiry_date,today)<=30);
 const birthdayRows=[];
 const nextBirthday=value=>{const birth=dateOnly(value);if(!birth)return null;const next=new Date(today.getFullYear(),birth.getMonth(),birth.getDate());if(next<today)next.setFullYear(next.getFullYear()+1);return Math.round((next-today)/86400000);};
 for(const person of members){const days=nextBirthday(person.dateOfBirth);if(days!==null&&days<=30)birthdayRows.push({name:person.fullName||"Household member",days});}
 for(const item of dates){if(String(item.type||"").toLowerCase().includes("birthday")){const days=nextBirthday(item.date);if(days!==null&&days<=30)birthdayRows.push({name:item.title||"Birthday",days});}}
 birthdayRows.sort((a,b)=>a.days-b.days);
 $("#life-overdue-count").textContent=String(overdue.length);
 $("#life-bills-soon-count").textContent=String(dueBills.length);
 $("#life-expiring-count").textContent=String(expiring.length);
 $("#life-birthdays-count").textContent=String(birthdayRows.length);
 renderInsightList("life-overdue-list",overdue.map(x=>x.title+" · "+x.dueDate),"No overdue tasks.");
 renderInsightList("life-bills-soon-list",dueBills.map(x=>(x.billName||"Bill")+" · "+x.dueDate),"No bills due in the next 7 days.");
 renderInsightList("life-expiring-list",expiring.map(x=>x.name+" · "+(dayDiff(x.expiry_date,today)<0?"Expired":x.expiry_date)),"No documents expiring in the next 30 days.");
 renderInsightList("life-birthdays-list",birthdayRows.map(x=>x.name+" · "+(x.days===0?"Today":x.days===1?"Tomorrow":"In "+x.days+" days")),"No birthdays in the next 30 days.");
 const nextTasks=tasks.filter(x=>x.status!=="done"&&dayDiff(x.dueDate,today)!==null&&dayDiff(x.dueDate,today)>=0&&dayDiff(x.dueDate,today)<=7).length;
 const nextBills=dueBills.length,docsDue=expiring.length;
 $("#life-weekly-summary").textContent="This week: "+nextTasks+" task"+(nextTasks===1?"":"s")+" due, "+nextBills+" bill"+(nextBills===1?"":"s")+" due, and "+docsDue+" document"+(docsDue===1?"":"s")+" needing expiry attention. "+overdue.length+" task"+(overdue.length===1?" is":"s are")+" already overdue.";
}
async function loadLifeInsights(){
 const [taskData,billData,dateData,memberData]=await Promise.all([api("tasks"),api("bills"),api("important-dates"),api("household/members")]);
 renderLifeInsights({tasks:taskData.tasks||[],bills:billData.bills||[],dates:dateData.dates||[],members:memberData.members||[],documents:files});
}
function downloadText(filename,content,type){
 const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
}
async function collectLifeExport(){
 const [profile,household,members,contacts,bills,tasks,dates,renewals,emergency]=await Promise.all([
  api("profile"),api("household"),api("household/members"),api("contacts"),api("bills"),api("tasks"),api("important-dates"),api("renewals"),api("emergency")
 ]);
 const exported={product:"OneDock Life",formatVersion:1,exportedAt:new Date().toISOString(),profile:profile.profile||{},household:household.household||{},householdMembers:members.members||[],contacts:contacts.contacts||[],bills:bills.bills||[],tasks:tasks.tasks||[],importantDates:dates.dates||[],renewals:renewals.renewals||[],documents:files.filter(x=>x.linked),emergencyInformation:emergency.information||{}};
 try{const entitlement=await api("premium-entitlement");if(entitlement.premium){const features=["assets","insurance","subscriptions","vehicles","finance","automation"];const results=await Promise.all(features.map(feature=>api("premium-records?feature="+feature)));exported.premiumRecords=Object.fromEntries(features.map((feature,index)=>[feature,results[index].records||[]]));}}catch(error){console.warn("Life Premium records were not included in this export:",error);}
 return exported;
}

function lifeCsv(data){
 const rows=[];for(const [category,value] of Object.entries(data)){if(["product","formatVersion","exportedAt"].includes(category))continue;const records=Array.isArray(value)?value:[value];for(const record of records)rows.push([category,record&&typeof record==="object"?(record.id||""):"",JSON.stringify(record??null)]);}
 const quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
 return ["category,id,record_json",...rows.map(row=>row.map(quote).join(","))].join("\r\n");
}
function makeLifeZip(entries){
 const encoder=new TextEncoder(),parts=[],central=[];let offset=0;
 const crc32=bytes=>{let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;};
 const header=(size,write)=>{const bytes=new Uint8Array(size);write(new DataView(bytes.buffer));return bytes;};
 const append=bytes=>{parts.push(bytes);offset+=bytes.length;};
 for(const entry of entries){
  const name=encoder.encode(entry.name),data=encoder.encode(entry.content),crc=crc32(data),localOffset=offset;
  append(header(30,view=>{view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x0800,true);view.setUint16(8,0,true);view.setUint16(10,0,true);view.setUint16(12,0,true);view.setUint32(14,crc,true);view.setUint32(18,data.length,true);view.setUint32(22,data.length,true);view.setUint16(26,name.length,true);view.setUint16(28,0,true);}));
  append(name);append(data);
  const record=header(46,view=>{view.setUint32(0,0x02014b50,true);view.setUint16(4,20,true);view.setUint16(6,20,true);view.setUint16(8,0x0800,true);view.setUint16(10,0,true);view.setUint16(12,0,true);view.setUint16(14,0,true);view.setUint32(16,crc,true);view.setUint32(20,data.length,true);view.setUint32(24,data.length,true);view.setUint16(28,name.length,true);view.setUint16(30,0,true);view.setUint16(32,0,true);view.setUint16(34,0,true);view.setUint16(36,0,true);view.setUint32(38,0,true);view.setUint32(42,localOffset,true);});
  central.push(record,name);
 }
 const centralOffset=offset,centralSize=central.reduce((sum,item)=>sum+item.length,0);for(const part of central)append(part);
 append(header(22,view=>{view.setUint32(0,0x06054b50,true);view.setUint16(4,0,true);view.setUint16(6,0,true);view.setUint16(8,entries.length,true);view.setUint16(10,entries.length,true);view.setUint32(12,centralSize,true);view.setUint32(16,centralOffset,true);view.setUint16(20,0,true);}));
 return new Blob(parts,{type:"application/zip"});
}
async function exportLife(format){
 const button=$("#life-export-"+format),status=$("#life-export-status");button.disabled=true;status.textContent="Preparing your private export…";
 try{
  const data=await collectLifeExport(),stamp=new Date().toISOString().slice(0,10),json=JSON.stringify(data,null,2),csv=lifeCsv(data);
  if(format==="json")downloadText("onedock-life-export-"+stamp+".json",json,"application/json;charset=utf-8");
  else if(format==="csv")downloadText("onedock-life-export-"+stamp+".csv",csv,"text/csv;charset=utf-8");
  else{const blob=makeLifeZip([{name:"onedock-life-export.json",content:json},{name:"onedock-life-export.csv",content:csv}]),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="onedock-life-backup-"+stamp+".zip";document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);}
  status.textContent="Export prepared. Your Life records have been downloaded to this device.";
 }catch(error){status.textContent=error.message||"The export could not be prepared.";status.dataset.error="true";}
 finally{button.disabled=false;}
}
$("#life-export-json")?.addEventListener("click",()=>exportLife("json"));
$("#life-export-csv")?.addEventListener("click",()=>exportLife("csv"));
$("#life-export-zip")?.addEventListener("click",()=>exportLife("zip"));
async function refresh(){
 message("Refreshing OneDock Life…");
 try{await Promise.all([loadOverview(),loadProfile(),loadDocuments(),loadAgenda()]);await loadLifeInsights();message("Your Life workspace is up to date.");}
 catch(error){message(error.message,true);}
}
profileForm.addEventListener("submit",async event=>{
 event.preventDefault();const button=profileForm.querySelector('button[type="submit"]');button.disabled=true;
 try{const data=await api("profile",{method:"PUT",body:JSON.stringify(formValues())});populateProfile(data.profile);await loadOverview();$("#life-profile-save-status").textContent="Saved";message("Your personal information has been encrypted and saved.");}
 catch(error){message(error.message,true);}
 finally{button.disabled=false;}
});
documentForm.addEventListener("submit",async event=>{
 event.preventDefault();const button=documentForm.querySelector('button[type="submit"]');button.disabled=true;
 try{await api("documents",{method:"POST",body:JSON.stringify({fileId:picker.value,note:documentForm.elements.note.value,category:documentForm.elements.category.value,expiryDate:documentForm.elements.expiryDate.value})});documentForm.reset();await Promise.all([loadDocuments(),loadOverview()]);message("Document linked to OneDock Life. Its original remains in Drive.");}
 catch(error){message(error.message,true);}
 finally{button.disabled=false;}
});
const lockout=$("#life-lockout"),lockedName=lockout?.querySelector("[data-life-locked-name]");
const premiumWorkspace=$("#life-premium-workspace"),premiumGrid=document.querySelector(".life-premium-grid"),premiumForm=$("#life-premium-form"),premiumRecords=$("#life-premium-records");
let lockoutReturnFocus=null,lifePremiumEnabled=false,currentPremiumFeature="";
const premiumFeatureNames={assets:"Assets & Property",insurance:"Insurance Register",subscriptions:"Subscriptions Tracker",vehicles:"Vehicle Register",finance:"Advanced Finance",automation:"Automation & Reports"};
function openLifeLockout(name){if(!lockout)return;lockoutReturnFocus=document.activeElement;if(lockedName)lockedName.textContent=name||"Premium features";lockout.hidden=false;lockout.querySelector("[data-life-lock-close]")?.focus();}
function closeLifeLockout(){if(!lockout)return;lockout.hidden=true;if(lockoutReturnFocus instanceof HTMLElement)lockoutReturnFocus.focus();}

const premiumSchemas={
 assets:[["title","Asset name","text",true],["category","Category","text"],["provider","Make / supplier","text"],["amount","Original purchase price","number"],["currentValue","Current valuation","number"],["currency","Currency (GBP, USD, EUR)","text"],["purchaseDate","Purchase date","date"],["expectedLifeYears","Expected useful life (years)","number"],["depreciationMethod","Depreciation method","select",false,["straight-line","declining-balance","manual"]],["warrantyExpiry","Warranty expiry","date"],["location","Location","text"],["history","Asset history / valuation notes","textarea"]],
 insurance:[["title","Policy name","text",true],["provider","Insurer","text"],["policyType","Policy type","text"],["amount","Premium amount","number"],["currency","Currency (GBP, USD, EUR)","text"],["billingCycle","Premium frequency","select",false,["monthly","quarterly","annually"]],["renewalDate","Renewal date","date"],["coverType","Cover summary","text"],["coverLimit","Cover limit","number"],["excess","Policy excess","number"],["status","Policy status","select",false,["active","renewal due","cancelled"]],["claimStatus","Latest claim status","select",false,["none","submitted","in review","approved","rejected","settled"]],["claimDate","Claim date","date"],["claimAmount","Claim amount","number"],["claimNotes","Claim notes / reference","textarea"],["claimHistory","Claims history (dates, status and outcome)","textarea"]],
 subscriptions:[["title","Subscription / service","text",true],["provider","Provider","text"],["amount","Recurring cost","number"],["currency","Currency (GBP, USD, EUR)","text"],["billingCycle","Billing cycle","select",false,["weekly","monthly","quarterly","annually"]],["nextBillingDate","Next payment date","date"],["trialEndDate","Free trial ends","date"],["cancelByDate","Cancel by date","date"],["cancellationStatus","Cancellation status","select",false,["active","cancellation requested","cancelled"]],["status","Subscription status","select",false,["active","paused","cancelled"]],["details","Notes / cancellation reference","textarea"]],
 vehicles:[["title","Vehicle name","text",true],["provider","Make / model","text"],["registration","Registration","text"],["amount","Purchase price / value","number"],["currency","Currency (GBP, USD, EUR)","text"],["motDueDate","MOT due date","date"],["taxDueDate","Vehicle tax due date","date"],["mileage","Current mileage","number"],["mileageDate","Mileage recorded on","date"],["fuelCost","Fuel cost per month","number"],["serviceCost","Servicing / repairs per month","number"],["insuranceCost","Insurance cost per month","number"],["details","Service and ownership history","textarea"]],
 finance:[["title","Budget / transaction / savings goal","text",true],["recordType","Record type","select",false,["income","expense","budget","saving"]],["amount","Amount","number"],["targetAmount","Budget / savings target","number"],["actualAmount","Actual amount","number"],["balance","Current savings balance","number"],["currency","Currency (GBP, USD, EUR)","text"],["date","Transaction date","date"],["month","Budget month (YYYY-MM)","text"],["status","Status","select",false,["planned","actual","completed"]],["category","Category","text"],["details","Notes","textarea"]],
 automation:[["title","Automation / reminder name","text",true],["actionType","Action type","select",false,["reminder","scheduled action","conditional alert","recurring report"]],["scheduleType","Schedule","select",false,["once","daily","weekly","monthly","quarterly"]],["nextRun","Next run date","date"],["frequency","Repeat / report frequency","text"],["condition","Condition / trigger","select",false,["always","overdue-tasks","bills-due","renewals-due","tasks-due"]],["reminderMessage","What should happen / reminder message","textarea"],["reportType","Report type","select",false,["all","assets","insurance","subscriptions","vehicles","finance","automation"]],["enabled","Enabled","select",false,["yes","no"]],["details","Notes","textarea"]]
};
let currentPremiumEditId="",currentPremiumRecords=[];
const premiumFieldLabels=Object.fromEntries(Object.values(premiumSchemas).flat().filter(x=>Array.isArray(x)).map(x=>[x[0],x[1]]));
function renderPremiumForm(feature,record={}){
 const fields=$("#life-premium-fields");fields.replaceChildren();
 for(const [name,label,type,required,choices] of premiumSchemas[feature]||[]){
  const wrap=document.createElement("label");wrap.className=(type==="textarea"?"life-premium-field-wide":"");
  const caption=document.createElement("span");caption.textContent=label;wrap.append(caption);
  let input;
  if(type==="select"){input=document.createElement("select");for(const choice of choices){const option=new Option(choice.replace(/-/g," "),choice);input.add(option);}}
  else if(type==="textarea"){input=document.createElement("textarea");input.rows=3;input.maxLength=3000;}
  else{input=document.createElement("input");input.type=type==="number"?"number":type==="date"?"date":"text";if(type==="number"){input.step="0.01";input.min="0";}input.maxLength=160;}
  input.name=name;if(required)input.required=true;input.value=record[name]??(name==="currency"?"GBP":name==="enabled"?"yes":"");wrap.append(input);fields.append(wrap);
 }
 currentPremiumEditId=record.id||"";$("#life-premium-cancel-edit").hidden=!currentPremiumEditId;
}
const premiumNumber=value=>{const n=Number.parseFloat(String(value??"").replace(/,/g,""));return Number.isFinite(n)?n:0;};
const premiumDateDays=value=>{if(!value)return null;const d=new Date(value+"T00:00:00");if(Number.isNaN(d.getTime()))return null;const now=new Date();now.setHours(0,0,0,0);return Math.round((d-now)/86400000);};
function premiumMetric(title,value,detail=""){
 const card=document.createElement("article");card.className="life-premium-metric";const strong=document.createElement("strong");strong.textContent=value;const label=document.createElement("span");label.textContent=title;card.append(strong,label);if(detail){const p=document.createElement("small");p.textContent=detail;card.append(p);}return card;
}
function renderPremiumInsights(feature,records){
 const root=$("#life-premium-insights");root.replaceChildren();const metrics=[],alerts=[];let financeCategoryTotals=[];
 const addAlert=(record,field,label)=>{const days=premiumDateDays(record[field]);if(days!==null&&days<=30)alerts.push((record.title||"Record")+" · "+label+" "+(days<0?"overdue":days===0?"today":"in "+days+" days"));};
 if(feature==="assets"){
  let purchase=0,current=0,annualDepreciation=0;for(const r of records){purchase+=premiumNumber(r.amount);current+=premiumNumber(r.currentValue);addAlert(r,"warrantyExpiry","Warranty");const years=r.purchaseDate?Math.max(0,(Date.now()-new Date(r.purchaseDate).getTime())/(365.25*86400000)):0;const life=premiumNumber(r.expectedLifeYears),cost=premiumNumber(r.amount),value=premiumNumber(r.currentValue);if(years>0&&life>0&&cost>0){let annual=0;if(r.depreciationMethod==="declining-balance"&&value>0&&value<cost)annual=cost*(1-Math.pow(value/cost,1/Math.max(years,0.01)));else if(r.depreciationMethod!=="manual")annual=Math.max(0,(cost-value)/Math.max(years,0.01));annualDepreciation+=annual;if(r.depreciationMethod!=="manual")alerts.push((r.title||"Asset")+" · estimated depreciation "+annual.toFixed(2)+"/year ("+(r.depreciationMethod||"straight-line")+")");}}
  metrics.push(premiumMetric("Assets tracked",String(records.length)),premiumMetric("Purchase value",purchase.toFixed(2)),premiumMetric("Current valuation",current.toFixed(2)),premiumMetric("Estimated annual depreciation",annualDepreciation.toFixed(2),"Based on entered valuations and purchase dates"));
 }else if(feature==="insurance"){
  const active=records.filter(r=>r.status!=="cancelled"),openClaims=records.filter(r=>["submitted","in review"].includes(r.claimStatus));metrics.push(premiumMetric("Policies",String(records.length)),premiumMetric("Active cover",String(active.length)),premiumMetric("Open claims",String(openClaims.length)),premiumMetric("Renewals due",String(records.filter(r=>{const d=premiumDateDays(r.renewalDate);return d!==null&&d<=30;}).length)));
  records.forEach(r=>addAlert(r,"renewalDate","Renewal"));
 }else if(feature==="subscriptions"){
  let monthly=0;for(const r of records.filter(x=>x.status!=="cancelled"&&x.cancellationStatus!=="cancelled")){const amount=premiumNumber(r.amount);monthly+=amount/({weekly:7/30.4375,monthly:1,quarterly:3,annually:12}[r.billingCycle]||1);}
  metrics.push(premiumMetric("Subscriptions",String(records.length)),premiumMetric("Estimated monthly cost",monthly.toFixed(2)),premiumMetric("Annualised cost",(monthly*12).toFixed(2)),premiumMetric("Trials ending soon",String(records.filter(r=>{const d=premiumDateDays(r.trialEndDate);return d!==null&&d<=14&&d>=0;}).length)));
  records.forEach(r=>{addAlert(r,"trialEndDate","Trial ends");addAlert(r,"cancelByDate","Cancel by");addAlert(r,"nextBillingDate","Payment due");});
 }else if(feature==="vehicles"){
  const latest=records.reduce((sum,r)=>sum+premiumNumber(r.mileage),0),monthly=records.reduce((s,r)=>s+premiumNumber(r.fuelCost)+premiumNumber(r.serviceCost)+premiumNumber(r.insuranceCost),0);
  metrics.push(premiumMetric("Vehicles",String(records.length)),premiumMetric("Combined recorded mileage",latest.toLocaleString()),premiumMetric("Monthly running costs",monthly.toFixed(2)),premiumMetric("MOT / tax alerts",String(records.filter(r=>[r.motDueDate,r.taxDueDate].some(d=>{const n=premiumDateDays(d);return n!==null&&n<=30;})).length)));
  records.forEach(r=>{addAlert(r,"motDueDate","MOT");addAlert(r,"taxDueDate","Vehicle tax");});
 }else if(feature==="finance"){
  const budgets=records.filter(r=>r.recordType==="budget"),savings=records.filter(r=>r.recordType==="saving"),income=records.filter(r=>r.recordType==="income").reduce((s,r)=>s+premiumNumber(r.amount),0),expenses=records.filter(r=>r.recordType==="expense").reduce((s,r)=>s+premiumNumber(r.amount),0);
  const planned=budgets.reduce((s,r)=>s+premiumNumber(r.targetAmount||r.amount),0),spent=budgets.reduce((s,r)=>s+premiumNumber(r.actualAmount),0),saved=savings.reduce((s,r)=>s+premiumNumber(r.balance||r.actualAmount),0),goal=savings.reduce((s,r)=>s+premiumNumber(r.targetAmount),0);
  const variance=planned-spent,overspent=budgets.filter(r=>premiumNumber(r.actualAmount)>premiumNumber(r.targetAmount||r.amount)).length;financeCategoryTotals=Object.entries(records.filter(r=>r.recordType==="expense").reduce((map,r)=>{const category=r.category||"Uncategorised";map[category]=(map[category]||0)+premiumNumber(r.amount);return map;},{})).sort((a,b)=>b[1]-a[1]);metrics.push(premiumMetric("Income recorded",income.toFixed(2)),premiumMetric("Expenses recorded",expenses.toFixed(2)),premiumMetric("Net cashflow",(income-expenses).toFixed(2)),premiumMetric("Budget remaining",variance.toFixed(2),"Target "+planned.toFixed(2)+" · actual "+spent.toFixed(2)),premiumMetric("Overspent budgets",String(overspent)),premiumMetric("Savings progress",goal?Math.min(100,saved/goal*100).toFixed(0)+"%":"No target",goal?"Saved "+saved.toFixed(2)+" of "+goal.toFixed(2):"Add a savings target"));
 }else if(feature==="automation"){
  const active=records.filter(r=>r.enabled!=="no");metrics.push(premiumMetric("Automations",String(records.length)),premiumMetric("Enabled",String(active.length)),premiumMetric("Scheduled actions",String(active.filter(r=>r.actionType==="scheduled action").length)),premiumMetric("Recurring reports",String(active.filter(r=>r.actionType==="recurring report").length)));
  active.forEach(r=>addAlert(r,"nextRun","Scheduled"));
 }
 for(const metric of metrics)root.append(metric);
 if(alerts.length){const panel=document.createElement("div");panel.className="life-premium-alerts";const heading=document.createElement("strong");heading.textContent="Attention needed";const list=document.createElement("ul");for(const alert of alerts.slice(0,8)){const li=document.createElement("li");li.textContent=alert;list.append(li);}panel.append(heading,list);root.append(panel);}
 const cashflowMonths={};for(const r of records.filter(x=>["income","expense"].includes(x.recordType))){const month=(r.month||r.date||"Unscheduled").slice(0,7);cashflowMonths[month]=(cashflowMonths[month]||0)+(r.recordType==="income"?premiumNumber(r.amount):-premiumNumber(r.amount));}const cashflowMax=Math.max(1,...Object.values(cashflowMonths).map(Math.abs));const chartValues=feature==="finance"?Object.entries(cashflowMonths).sort(([a],[b])=>a.localeCompare(b)).map(([month,net])=>({label:month+" · "+(net>=0?"Net +":"Net −"),value:Math.abs(net),max:cashflowMax})):feature==="assets"?records.map(r=>({label:r.title,value:premiumNumber(r.currentValue),max:Math.max(1,premiumNumber(r.amount))})):feature==="subscriptions"?records.map(r=>({label:r.title,value:premiumNumber(r.amount),max:Math.max(1,premiumNumber(r.amount)*2)})):feature==="insurance"?records.map(r=>({label:r.title+" · "+(r.coverType||"Cover"),value:premiumNumber(r.coverLimit),max:Math.max(1,...records.map(x=>premiumNumber(x.coverLimit)))})):feature==="vehicles"?records.filter(r=>r.mileage).map(r=>({label:(r.title||"Vehicle")+" · "+(r.mileageDate||"Mileage"),value:premiumNumber(r.mileage),max:Math.max(1,...records.map(x=>premiumNumber(x.mileage)))})):[];
 if(chartValues.length){const chart=document.createElement("div");chart.className="life-premium-bars";const title=document.createElement("strong");title.textContent=({finance:"Cashflow & budget entries",assets:"Asset valuations",subscriptions:"Subscription cost comparison",insurance:"Policy cover comparison",vehicles:"Recorded mileage trend"})[feature]||"Record comparison";chart.append(title);for(const v of chartValues.slice(0,10)){const row=document.createElement("div"),label=document.createElement("span"),track=document.createElement("div"),bar=document.createElement("i");row.className="life-premium-bar-row";label.textContent=v.label+" · "+v.value.toFixed(2);track.className="life-premium-bar-track";bar.style.width=Math.min(100,Math.max(0,v.value/v.max*100))+"%";track.append(bar);row.append(label,track);chart.append(row);}root.append(chart);}if(feature==="finance"&&financeCategoryTotals.length){const chart=document.createElement("div");chart.className="life-premium-bars";const title=document.createElement("strong");title.textContent="Expenses by category";chart.append(title);const max=Math.max(1,...financeCategoryTotals.map(([,value])=>value));for(const [category,value] of financeCategoryTotals.slice(0,12)){const row=document.createElement("div"),label=document.createElement("span"),track=document.createElement("div"),bar=document.createElement("i");row.className="life-premium-bar-row";label.textContent=category+" · "+value.toFixed(2);track.className="life-premium-bar-track";bar.style.width=Math.min(100,value/max*100)+"%";track.append(bar);row.append(label,track);chart.append(row);}root.append(chart);}
 if(feature==="automation"){const note=document.createElement("p");note.className="life-premium-automation-note";note.textContent="Schedules and conditions are stored securely and surfaced as in-app reminders. Automatic execution of external actions and delivery of reports requires a connected service and background scheduler.";root.append(note);}

}
function renderPremiumRecords(records){
 currentPremiumRecords=records||[];premiumRecords.replaceChildren();$("#life-premium-record-count").textContent=records.length+" record"+(records.length===1?"":"s");renderPremiumInsights(currentPremiumFeature,records);
 if(!records.length){const li=document.createElement("li");li.className="life-muted";li.textContent="No records yet. Add your first record above.";premiumRecords.append(li);return;}
 for(const record of records){
  const li=document.createElement("li");li.className="life-premium-record";const title=document.createElement("strong");title.textContent=record.title||"Untitled";
  const values=Object.entries(record).filter(([key,value])=>key!=="id"&&key!=="title"&&key!=="details"&&value!==""&&value!==null&&value!==undefined);
  const meta=document.createElement("span");meta.textContent=values.slice(0,7).map(([key,value])=>(premiumFieldLabels[key]||key)+": "+value).join(" · ");
  const details=document.createElement("p");details.textContent=record.details||record.history||record.claimNotes||record.reminderMessage||"";
  const actions=document.createElement("div");actions.className="life-premium-record-actions";
  const edit=document.createElement("button");edit.type="button";edit.className="life-secondary-button";edit.textContent="Edit";edit.addEventListener("click",()=>{renderPremiumForm(currentPremiumFeature,record);$("#life-premium-save-status").textContent="Editing "+(record.title||"record");premiumForm.scrollIntoView({behavior:"smooth",block:"center"});});
  const remove=document.createElement("button");remove.type="button";remove.className="life-secondary-button";remove.textContent="Delete";remove.addEventListener("click",async()=>{if(!confirm("Delete this record? This cannot be undone."))return;remove.disabled=true;try{await api("premium-records?feature="+encodeURIComponent(currentPremiumFeature)+"&id="+encodeURIComponent(record.id),{method:"DELETE"});const data=await api("premium-records?feature="+encodeURIComponent(currentPremiumFeature));renderPremiumRecords(data.records||[]);}catch(error){$("#life-premium-save-status").textContent=error.message;remove.disabled=false;}});
  actions.append(edit,remove);li.append(title);if(meta.textContent)li.append(meta);if(details.textContent)li.append(details);li.append(actions);premiumRecords.append(li);
 }
}
async function openLifePremiumFeature(feature){
 currentPremiumFeature=feature;const workflowHelp=$("#life-premium-workflow-help");if(workflowHelp)workflowHelp.hidden=feature!=="automation";$("#life-premium-workspace-title").textContent=premiumFeatureNames[feature]||"Premium records";$("#life-premium-workspace-description").textContent=({assets:"Track purchase cost, current value, depreciation, warranty dates and asset history.",insurance:"Compare cover, monitor renewal dates and track claims.",subscriptions:"Understand recurring spend, trials, billing dates and cancellations.",vehicles:"Keep MOT, vehicle tax, mileage and running costs together.",finance:"Track monthly budgets, cashflow entries and savings progress.",automation:"Set up scheduled reminders, conditional alerts and recurring report plans."})[feature]||"Manage your encrypted records.";
 premiumGrid.hidden=true;premiumWorkspace.hidden=false;premiumForm.reset();renderPremiumForm(feature);$("#life-premium-save-status").textContent="Loading records…";
 try{const data=await api("premium-records?feature="+encodeURIComponent(feature));renderPremiumRecords(data.records||[]);$("#life-premium-save-status").textContent="";}catch(error){$("#life-premium-save-status").textContent=error.message;}
}
async function loadLifePremiumEntitlement(){try{const data=await api("premium-entitlement");lifePremiumEnabled=Boolean(data.premium);const membershipLabel=$("#life-membership-label");if(membershipLabel)membershipLabel.textContent=lifePremiumEnabled?"LIFE PREMIUM · INCLUDED WITH PREMIUM":"LIFE ESSENTIALS · FREE";document.querySelectorAll("[data-life-feature]").forEach(tile=>{tile.classList.toggle("is-unlocked",lifePremiumEnabled);const label=tile.querySelector("em");if(label)label.textContent=lifePremiumEnabled?"✓ Included with Premium":"⌑ Premium";});}catch(error){lifePremiumEnabled=false;}}
$("#life-premium-back").addEventListener("click",()=>{premiumWorkspace.hidden=true;premiumGrid.hidden=false;});
function premiumCsv(rows){
 const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))].filter(key=>key!=="id"&&key!=="owner_id");
 const columns=["feature","record_id",...keys],quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
 return [columns.map(quote).join(","),...rows.map(row=>[row.feature,row.id,...keys.map(key=>row[key]??"")].map(quote).join(","))].join("\r\n");
}
async function exportPremiumCsv(){
 const button=$("#life-premium-export-csv"),status=$("#life-premium-save-status");button.disabled=true;status.textContent="Preparing your Premium report…";
 try{
  const features=["assets","insurance","subscriptions","vehicles","finance","automation"];
  const responses=await Promise.all(features.map(feature=>api("premium-records?feature="+feature)));
  const rows=features.flatMap((feature,index)=>(responses[index].records||[]).map(record=>({feature,...record})));
  const stamp=new Date().toISOString().slice(0,10);downloadText("onedock-life-premium-report-"+stamp+".csv",premiumCsv(rows),"text/csv;charset=utf-8");
  status.textContent="Premium CSV report exported ("+rows.length+" records across "+features.length+" workspaces).";
 }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
}
$("#life-premium-export-csv")?.addEventListener("click",exportPremiumCsv);


$("#life-premium-cancel-edit").addEventListener("click",()=>{premiumForm.reset();renderPremiumForm(currentPremiumFeature);$("#life-premium-save-status").textContent="Edit cancelled.";});
premiumForm.addEventListener("submit",async event=>{
 event.preventDefault();if(!currentPremiumFeature)return;const button=premiumForm.querySelector("button[type=submit]");button.disabled=true;$("#life-premium-save-status").textContent="Saving securely…";
 try{const value=Object.fromEntries(new FormData(premiumForm).entries());if(currentPremiumEditId)value.id=currentPremiumEditId;await api("premium-records?feature="+encodeURIComponent(currentPremiumFeature),{method:currentPremiumEditId?"PUT":"POST",body:JSON.stringify(value)});const data=await api("premium-records?feature="+encodeURIComponent(currentPremiumFeature));renderPremiumRecords(data.records||[]);premiumForm.reset();renderPremiumForm(currentPremiumFeature);$("#life-premium-save-status").textContent="Record saved securely.";}
 catch(error){$("#life-premium-save-status").textContent=error.message;}
 finally{button.disabled=false;}
});
document.addEventListener("click",event=>{const tile=event.target.closest("[data-life-feature]");if(tile){if(lifePremiumEnabled)openLifePremiumFeature(tile.getAttribute("data-life-feature"));else openLifeLockout(tile.getAttribute("data-life-locked"));return;}if(event.target.closest("[data-life-lock-close]")){closeLifeLockout();return;}if(event.target===lockout)closeLifeLockout();});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&lockout&&!lockout.hidden)closeLifeLockout();});
$("#life-refresh").addEventListener("click",refresh);
documentFilter.addEventListener("change",renderDocuments);
document.addEventListener("click",event=>{
 const link=event.target.closest('.life-tabs a[href^="#"]');if(!link)return;
 document.querySelectorAll(".life-tabs a").forEach(item=>item.removeAttribute("aria-current"));link.setAttribute("aria-current","page");
});
window.addEventListener("focus",()=>{loadAgenda().catch(error=>message(error.message,true));});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadAgenda().catch(error=>message(error.message,true));});
refresh();
loadLifePremiumEntitlement();
loadLifeSharing();

async function loadLifeSharing(){
 const status=$("#life-share-status"),out=$("#life-shared-with-list"),picker=$("#life-workspace-picker");
 if(!status||!out||!picker)return;
 try{
  const data=await api("shares");out.replaceChildren();
  for(const item of data.sharedWith||[]){const li=document.createElement("li"),copy=document.createElement("span"),revoke=document.createElement("button");copy.textContent=item.email+" · "+item.permission+" access";revoke.type="button";revoke.className="life-secondary-button";revoke.textContent="Revoke";revoke.addEventListener("click",async()=>{if(!confirm("Revoke this person's access to your Life workspace?"))return;try{await api("shares?memberId="+encodeURIComponent(item.member_id),{method:"DELETE"});await loadLifeSharing();}catch(error){status.textContent=error.message;}});li.append(copy,revoke);out.append(li);}
  if(!out.children.length){const li=document.createElement("li");li.className="life-muted";li.textContent="You have not shared your Life workspace yet.";out.append(li);}
  picker.replaceChildren(new Option("My Life workspace",""));
  for(const item of data.sharedBy||[])picker.add(new Option(item.email+" · "+item.permission+" access",item.owner_id));
  picker.value=lifeWorkspaceId;
  const current=$("#life-workspace-current");if(current)current.textContent=lifeWorkspaceId?"You are viewing a shared Life workspace.":"You are viewing your own Life workspace.";
  status.textContent="Sharing permissions loaded.";
 }catch(error){out.replaceChildren();const li=document.createElement("li");li.className="life-muted";li.textContent=error.message;out.append(li);status.textContent="Family sharing is available with Life Premium."; }
}
$("#life-share-form")?.addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type="submit"]'),status=$("#life-share-status");button.disabled=true;
 try{const data=Object.fromEntries(new FormData(form).entries());await api("shares",{method:"POST",body:JSON.stringify(data)});form.reset();status.textContent="Life workspace shared with "+data.email+".";await loadLifeSharing();}
 catch(error){status.textContent=error.message;}finally{button.disabled=false;}
});
$("#life-workspace-picker")?.addEventListener("change",event=>{
 const url=new URL(location.href);if(event.target.value)url.searchParams.set("workspace",event.target.value);else url.searchParams.delete("workspace");url.hash="household";location.href=url.toString();
});


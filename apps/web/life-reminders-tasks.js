const taskForm=document.querySelector("#life-task-form"),taskStatus=document.querySelector("#life-task-status"),reminderStatus=document.querySelector("#life-reminder-status"),taskFilter=document.querySelector("#life-task-filter");
let lifeTasks=[];
const lifeWorkspaceId=new URLSearchParams(location.search).get("workspace")||"";
async function lifeExtraRequest(path,options={}){if(lifeWorkspaceId){const [route,query=""]=path.split("?");const params=new URLSearchParams(query);params.set("workspace",lifeWorkspaceId);path=route+"?"+params.toString();}const response=await fetch("/api/life/"+path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...options.headers}});let data={};try{data=await response.json()}catch{}if(response.status===401){location.replace("/account?next=%2Flife");throw Error("Sign in to use OneDock Life.")}if(!response.ok)throw Error(data.error||"Unable to complete this request.");return data}
const taskValues=form=>Object.fromEntries(new FormData(form).entries());
const setTaskForm=(form,data)=>{for(const [key,value] of Object.entries(data||{})){const field=form.elements.namedItem(key);if(field&&typeof value==="string")field.value=value}};
const statusMessage=(el,message,error=false)=>{el.textContent=message;el.dataset.error=String(error)};
const makeTaskAction=(label,fn)=>{const b=document.createElement("button");b.type="button";b.className="life-record-action";b.textContent=label;b.addEventListener("click",fn);return b};
const showEmpty=(target,message)=>{target.replaceChildren();const li=document.createElement("li");li.className="life-muted";li.textContent=message;target.append(li)};
const prettyDate=value=>value?new Intl.DateTimeFormat(undefined,{dateStyle:"medium"}).format(new Date(value+"T00:00:00")):"No date set";
const parseArray=value=>{try{const parsed=JSON.parse(value||"[]");return Array.isArray(parsed)?parsed:[]}catch{return []}};
async function loadReminders(){const data=await lifeExtraRequest("reminders"),target=document.querySelector("#life-reminder-list"),rows=data.reminders||[];target.replaceChildren();if(!rows.length){showEmpty(target,"Nothing upcoming in the next 60 days.");return}for(const reminder of rows){const li=document.createElement("li");li.className="life-record-item";const detail=document.createElement("div"),title=document.createElement("strong"),meta=document.createElement("span"),date=document.createElement("small");title.textContent=reminder.title;meta.textContent=[reminder.type,reminder.detail].filter(Boolean).join(" · ");date.textContent=(reminder.overdue?"Overdue · ":"")+prettyDate(reminder.date);detail.append(title,meta,date);const actions=document.createElement("div");actions.className="life-record-actions";const destination=reminder.type==="Bill"?"/life/bills":reminder.type==="Renewal"?"/life/renewals":reminder.type==="Task"?"/life/tasks":"/life/dates";actions.append(makeTaskAction("View record",()=>{location.href=destination;}));li.append(detail,actions);target.append(li)}}

function taskHistory(task){try{const value=JSON.parse(task.occurrenceHistory||"[]");return Array.isArray(value)?value:[]}catch{return []}}
function isoDay(date){return date.toISOString().slice(0,10)}
function nextTaskDate(value,frequency){const [y,m,d]=value.split("-").map(Number);if(frequency==="daily")return isoDay(new Date(Date.UTC(y,m-1,d+1)));if(frequency==="weekly"||frequency==="fortnightly")return isoDay(new Date(Date.UTC(y,m-1,d+(frequency==="weekly"?7:14))));if(frequency==="monthly"||frequency==="yearly"){const targetMonth=m-1+(frequency==="yearly"?12:1),last=new Date(Date.UTC(y, targetMonth+1,0)).getUTCDate();return isoDay(new Date(Date.UTC(y,targetMonth,Math.min(d,last))))}return value}
function todayTaskDate(){return isoDay(new Date())}
function recurringMissedCount(task){if(!task.dueDate||!task.recurrence||task.recurrence==="none"||task.status==="done")return 0;let date=task.dueDate,count=0;while(date<todayTaskDate()&&count<100){date=nextTaskDate(date,task.recurrence);count++}return count}
async function completeTaskOccurrence(task){const now=new Date().toISOString(),history=taskHistory(task);if(task.recurrence&&task.recurrence!=="none"&&task.dueDate){let due=task.dueDate;history.push({date:due,status:"completed",completedAt:now});let next=nextTaskDate(due,task.recurrence),guard=0;while(next<=todayTaskDate()&&guard++<100){history.push({date:next,status:"missed",completedAt:""});next=nextTaskDate(next,task.recurrence)}await saveTask({...task,dueDate:next,status:"todo",occurrenceHistory:JSON.stringify(history.slice(-100))},task.id);statusMessage(taskStatus,"Occurrence completed; next scheduled for "+prettyDate(next)+". "+(guard?"Missed occurrences retained in history.":""))}else{await saveTask({...task,status:"done"},task.id);statusMessage(taskStatus,"Task marked complete.")}await loadTasks()}
async function skipMissedOccurrences(task){const history=taskHistory(task);let date=task.dueDate,count=0;while(date<todayTaskDate()&&count<100){history.push({date,status:"missed",completedAt:""});date=nextTaskDate(date,task.recurrence);count++}if(!count)return;await saveTask({...task,dueDate:date,status:"todo",occurrenceHistory:JSON.stringify(history.slice(-100))},task.id);await loadTasks();statusMessage(taskStatus,count+" missed occurrence"+(count===1?"":"s")+" recorded. Next occurrence: "+prettyDate(date)+".")}

function renderTasks(){
 const target=document.querySelector("#life-task-list"),filter=taskFilter.value,priorityOrder={urgent:0,high:1,normal:2,low:3};
 const rows=lifeTasks.filter(task=>filter==="all"||task.status===filter).sort((a,b)=>Number(a.sortOrder||0)-Number(b.sortOrder||0)||priorityOrder[a.priority] - priorityOrder[b.priority]||(a.dueDate||"9999-12-31").localeCompare(b.dueDate||"9999-12-31"));
 target.replaceChildren();if(!rows.length){showEmpty(target,filter==="all"?"No tasks yet. Add your first personal or household task.":"No tasks in this status.");return}
 for(const task of rows){
  const li=document.createElement("li");li.className="life-record-item life-task-card";li.draggable=true;li.dataset.taskId=task.id;
  li.addEventListener("dragstart",event=>{li.classList.add("is-dragging");event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",task.id)});
  li.addEventListener("dragend",()=>{li.classList.remove("is-dragging");target.querySelectorAll(".is-drop-target").forEach(el=>el.classList.remove("is-drop-target"))});
  li.addEventListener("dragover",event=>{event.preventDefault();event.dataTransfer.dropEffect="move";li.classList.add("is-drop-target")});
  li.addEventListener("dragleave",()=>li.classList.remove("is-drop-target"));
  li.addEventListener("drop",async event=>{event.preventDefault();li.classList.remove("is-drop-target");const draggedId=event.dataTransfer.getData("text/plain");if(!draggedId||draggedId===task.id)return;const visible=[...target.querySelectorAll("[data-task-id]")].map(el=>el.dataset.taskId),from=visible.indexOf(draggedId),to=visible.indexOf(task.id);if(from<0||to<0)return;visible.splice(to,0,visible.splice(from,1)[0]);const updates=visible.map((id,index)=>{const item=lifeTasks.find(x=>x.id===id);return item?{...item,sortOrder:String(index)}:null}).filter(Boolean);try{await Promise.all(updates.map(item=>saveTask(item,item.id)));await loadTasks();statusMessage(taskStatus,"Task order saved.");}catch(error){statusMessage(taskStatus,error.message,true);}});
  const detail=document.createElement("div"),title=document.createElement("strong"),meta=document.createElement("span"),desc=document.createElement("small");title.textContent=task.title;
  const subtasks=parseArray(task.subtasks),checklist=parseArray(task.checklist);
  meta.textContent=[task.project?"Project: "+task.project:"No project",task.list==="household"?"Household":"Personal",task.status==="done"?"Completed":task.status==="in-progress"?"In progress":"To do",task.priority+" priority",task.assignedTo,task.recurrence&&task.recurrence!=="none"?"Repeats "+task.recurrence:""].filter(Boolean).join(" · ");
  desc.textContent=(task.dueDate?(recurringMissedCount(task)?"Overdue · ":"Next due: ")+prettyDate(task.dueDate):"No deadline")+(task.description?" · "+task.description:"");detail.append(title,meta,desc);const history=taskHistory(task);if(history.length){const summary=document.createElement("small"),completed=history.filter(x=>x.status==="completed").length,missed=history.filter(x=>x.status==="missed").length;summary.textContent="History: "+completed+" completed · "+missed+" missed";detail.append(summary);history.slice(-5).reverse().forEach(entry=>{const line=document.createElement("small");line.textContent=prettyDate(entry.date)+" · "+(entry.status==="completed"?"Completed":"Missed");detail.append(line)})}
  if(subtasks.length){const sub=document.createElement("small");sub.textContent="Subtasks: "+subtasks.join(" · ");detail.append(sub)}
  if(checklist.length){const list=document.createElement("div");list.className="life-task-checklist";for(const item of checklist){const label=document.createElement("label"),input=document.createElement("input"),span=document.createElement("span");input.type="checkbox";input.checked=Boolean(item.done);input.addEventListener("change",async()=>{const updated=checklist.map(entry=>entry===item?{...entry,done:input.checked}:entry);try{await saveTask({...task,checklist:updated},task.id);await loadTasks()}catch(error){input.checked=!input.checked;statusMessage(taskStatus,error.message,true)}});span.textContent=item.text;label.append(input,span);list.append(label)}detail.append(list)}
  const actions=document.createElement("div");actions.className="life-record-actions";const grip=document.createElement("span");grip.className="life-task-drag-handle";grip.textContent="⠿ Drag to reorder";grip.setAttribute("aria-hidden","true");actions.append(grip);
  if(task.status!=="done")actions.append(makeTaskAction(task.recurrence&&task.recurrence!=="none"?"Complete occurrence":"Complete",async()=>{try{await completeTaskOccurrence(task)}catch(error){statusMessage(taskStatus,error.message,true)}}));if(recurringMissedCount(task)>0)actions.append(makeTaskAction("Record missed",async()=>{try{await skipMissedOccurrences(task)}catch(error){statusMessage(taskStatus,error.message,true)}}));
  actions.append(makeTaskAction("Edit",()=>{setTaskForm(taskForm,task);taskForm.elements.recordId.value=task.id;taskForm.elements.subtasks.value=subtasks.join("\n");taskForm.elements.checklist.value=checklist.map(item=>(item.done?"[x] ":"[ ] ")+item.text).join("\n");taskForm.scrollIntoView({behavior:"smooth",block:"center"})}),makeTaskAction("Remove",async()=>{if(!confirm("Remove this task?"))return;try{await lifeExtraRequest("tasks?id="+encodeURIComponent(task.id),{method:"DELETE"});await loadTasks();statusMessage(taskStatus,"Task removed.")}catch(error){statusMessage(taskStatus,error.message,true)}}));
  li.append(detail,actions);target.append(li);
 }
}
async function loadTasks(){const data=await lifeExtraRequest("tasks");lifeTasks=data.tasks||[];renderTasks()}
async function saveTask(value,id=""){if(id&&!value.occurrenceHistory){const existing=lifeTasks.find(item=>item.id===id);if(existing?.occurrenceHistory)value.occurrenceHistory=existing.occurrenceHistory;}let subtasks;if(Array.isArray(value.subtasks))subtasks=value.subtasks;else{const stored=parseArray(value.subtasks);subtasks=stored.length?stored:String(value.subtasks||"").split("\n").map(item=>item.trim()).filter(Boolean)}const checklist=Array.isArray(value.checklist)?value.checklist:String(value.checklist||"").split("\n").map(line=>{const done=/^\s*\[x\]\s*/i.test(line);return{text:line.replace(/^\s*\[[ x]\]\s*/i,"").trim(),done}}).filter(item=>item.text);return lifeExtraRequest("tasks"+(id?"?id="+encodeURIComponent(id):""),{method:id?"PUT":"POST",body:JSON.stringify({...value,subtasks,checklist})})}
const taskTemplates={
 home:{title:"Home maintenance",project:"Home",priority:"normal",description:"Keep household maintenance on track.",subtasks:"Inspect the area\nGather tools and supplies\nComplete the maintenance\nRecord what was done",checklist:"[ ] Check what needs attention\n[ ] Buy required supplies\n[ ] Finish and review"},
 moving:{title:"Plan a house move",project:"Moving",priority:"high",description:"Organise the steps for a move.",subtasks:"Confirm moving date\nArrange transport\nPack and label boxes\nUpdate address details",checklist:"[ ] Confirm new accommodation\n[ ] Arrange utilities\n[ ] Book moving help\n[ ] Update important accounts"},
 appointment:{title:"Prepare for an appointment",project:"Appointments",priority:"normal",description:"Prepare everything needed before the appointment.",subtasks:"Confirm date and location\nPrepare questions\nGather documents\nPlan travel",checklist:"[ ] Confirm appointment\n[ ] Gather paperwork\n[ ] Arrange transport"},
 weekly:{title:"Weekly routine",project:"Weekly routine",priority:"normal",description:"A repeatable weekly personal or household routine.",subtasks:"Review calendar\nPlan meals and shopping\nTidy key areas\nReview upcoming bills and tasks",checklist:"[ ] Review next week\n[ ] Update shopping list\n[ ] Check important dates"},
 admin:{title:"Personal admin",project:"Admin",priority:"normal",description:"A batch of personal administration to complete.",subtasks:"Collect relevant information\nComplete forms or calls\nSave confirmation details",checklist:"[ ] Gather information\n[ ] Complete admin task\n[ ] Save confirmation"}
};
const templatePicker=document.querySelector("#life-task-template");
if(templatePicker)templatePicker.addEventListener("change",()=>{const template=taskTemplates[templatePicker.value];if(!template)return;setTaskForm(taskForm,{...template,list:"personal",status:"todo",recurrence:"none",reminderDays:"0"});taskForm.elements.subtasks.value=template.subtasks;taskForm.elements.checklist.value=template.checklist;statusMessage(taskStatus,"Template loaded. Adjust the details and save your task.");});

taskForm.addEventListener("submit",async event=>{event.preventDefault();const button=taskForm.querySelector('[type="submit"]'),data=taskValues(taskForm),id=data.recordId;delete data.recordId;button.disabled=true;try{await saveTask(data,id);taskForm.reset();taskForm.elements.recordId.value="";if(templatePicker)templatePicker.value="";await loadTasks();statusMessage(taskStatus,id?"Task updated securely.":"Task saved securely.")}catch(error){statusMessage(taskStatus,error.message,true)}finally{button.disabled=false}});
taskFilter.addEventListener("change",renderTasks);
document.querySelector('[data-life-reset="#life-task-form"]').addEventListener("click",()=>{taskForm.reset();taskForm.elements.recordId.value="";if(templatePicker)templatePicker.value=""});
document.querySelector("#life-reminders-refresh").addEventListener("click",async()=>{try{await loadReminders();statusMessage(reminderStatus,"Reminders refreshed.")}catch(error){statusMessage(reminderStatus,error.message,true)}});
Promise.all([loadReminders(),loadTasks()]).catch(error=>{statusMessage(reminderStatus,error.message,true);statusMessage(taskStatus,error.message,true)});

const notificationForm=document.querySelector("#life-notification-form");
if(notificationForm){
 let notificationSettings={};
 const notificationStatus=document.querySelector("#life-notification-status");
 const notificationApi=async(path,options={})=>{if(lifeWorkspaceId){const [route,query=""]=path.split("?");const params=new URLSearchParams(query);params.set("workspace",lifeWorkspaceId);path=route+"?"+params.toString();}const response=await fetch("/api/life/"+path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Unable to load notification preferences.");return data;};
 const notificationFields={
  emailReminders:"#life-email-reminders",browserReminders:"#life-browser-reminders",
  notifyBills:"#life-notify-bills",notifyRenewals:"#life-notify-renewals",
  notifyTasks:"#life-notify-tasks",notifyDates:"#life-notify-dates"
 };
 const notificationSay=(message,error=false)=>{notificationStatus.textContent=message;notificationStatus.dataset.error=String(error);};
 const readNotificationForm=()=>Object.fromEntries(Object.entries(notificationFields).map(([key,selector])=>[key,document.querySelector(selector).checked]));
 const localQuietNow=(start,end)=>{const now=new Date(),minutes=now.getHours()*60+now.getMinutes(),toMinutes=value=>{const [h,m]=value.split(":").map(Number);return h*60+m;},a=toMinutes(start),b=toMinutes(end);return a===b?false:a<b?minutes>=a&&minutes<b:minutes>=a||minutes<b;};
 async function checkBrowserReminders(){
  const p=notificationSettings;
  if(!p.browserReminders||!("Notification" in window)||Notification.permission!=="granted")return;
  if(localQuietNow(p.quietHoursStart||"22:00",p.quietHoursEnd||"07:00"))return;
  try{
   const data=await notificationApi("reminders?days="+encodeURIComponent(p.reminderLeadDays??1));
   const recentCutoff=new Date();recentCutoff.setDate(recentCutoff.getDate()-7);const rows=(data.reminders||[]).filter(item=>!item.overdue||new Date(item.date+"T00:00:00")>=recentCutoff).filter(item=>item.type==="Bill"?p.notifyBills!==false:item.type==="Renewal"?p.notifyRenewals!==false:item.type==="Task"?p.notifyTasks!==false:p.notifyDates!==false).slice(0,5);
   let sent={};try{sent=JSON.parse(localStorage.getItem("onedock-life-browser-reminders")||"{}");}catch{}
   const cutoff=Date.now()-14*86400000;for(const [key,value] of Object.entries(sent))if(Number(value)<cutoff)delete sent[key];
   for(const item of rows){
    const key=item.id+":"+item.date;if(sent[key])continue;
    const notification=new Notification("OneDock Life · "+item.type,{body:item.title+" — "+(item.overdue?"Overdue":item.date),tag:"life-"+key,icon:"/onedock-icon.svg"});
    notification.onclick=()=>{window.focus();location.href=item.type==="Bill"?"/life/bills":item.type==="Renewal"?"/life/renewals":item.type==="Task"?"/life/tasks":"/life/dates";notification.close();};
    sent[key]=Date.now();
   }
   localStorage.setItem("onedock-life-browser-reminders",JSON.stringify(sent));
  }catch(error){console.warn("OneDock browser reminder check failed.",error);}
 }
 async function loadNotificationPreferences(){
  try{
   const [data,providerData]=await Promise.all([notificationApi("integrations/settings"),notificationApi("integrations/status")]);notificationSettings=data.settings||{};
   const emailReady=providerData.integrations?.email?.configured===true;
   const delivery=document.querySelector("#life-notification-delivery-status");
   if(delivery)delivery.textContent=emailReady?"Email delivery is configured. Daily reminder digests are sent around 08:00 UTC when enabled. Browser alerts appear while OneDock Life is open and permission is granted.":"Email delivery is not configured yet. Browser alerts can still work while OneDock Life is open and permission is granted; background push is not enabled.";
   for(const [key,selector] of Object.entries(notificationFields))document.querySelector(selector).checked=notificationSettings[key]===true;
   document.querySelector("#life-reminder-lead").value=String(notificationSettings.reminderLeadDays??1);
   document.querySelector("#life-quiet-start").value=notificationSettings.quietHoursStart||"22:00";
   document.querySelector("#life-quiet-end").value=notificationSettings.quietHoursEnd||"07:00";
   notificationSay("Preferences loaded.");
   await checkBrowserReminders();
  }catch(error){notificationSay(error.message,true);}
 }
 document.querySelector("#life-browser-reminders").addEventListener("change",event=>{
  if(event.target.checked&&"Notification" in window&&Notification.permission==="default"){
   Notification.requestPermission().then(permission=>{if(permission!=="granted"){event.target.checked=false;notificationSay("Browser notification permission was not granted.",true);}});
  }else if(event.target.checked&&(!("Notification" in window)||Notification.permission!=="granted")){
   event.target.checked=false;notificationSay("This browser does not allow notifications, or permission is blocked.",true);
  }
 });
 notificationForm.addEventListener("submit",async event=>{
  event.preventDefault();const button=notificationForm.querySelector('[type="submit"]');button.disabled=true;
  try{
   if(document.querySelector("#life-browser-reminders").checked&&"Notification" in window&&Notification.permission==="default"){
    const permission=await Notification.requestPermission();if(permission!=="granted")throw new Error("Allow browser notifications in your browser settings, then try again.");
   }
   const value={...notificationSettings,...readNotificationForm(),reminderLeadDays:Number(document.querySelector("#life-reminder-lead").value),quietHoursStart:document.querySelector("#life-quiet-start").value,quietHoursEnd:document.querySelector("#life-quiet-end").value};
   const data=await notificationApi("integrations/settings",{method:"PUT",body:JSON.stringify(value)});
   notificationSettings=data.settings||value;notificationSay("Your notification preferences have been saved.");await checkBrowserReminders();
  }catch(error){notificationSay(error.message,true);}finally{button.disabled=false;}
 });
 setInterval(checkBrowserReminders,15*60*1000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkBrowserReminders();});
 loadNotificationPreferences();
}

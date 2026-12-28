"use strict";
(()=>{
 const root=document.getElementById("student-planner");
 if(!root)return;
 const KEY="onedock.studentPlanner.v1";
 const formWrap=document.getElementById("planner-form-wrap");
 const form=document.getElementById("planner-form");
 const formTitle=document.getElementById("planner-form-title");
 const formError=document.getElementById("planner-form-error");
 const lists={task:document.getElementById("planner-task-list"),exam:document.getElementById("planner-exam-list"),session:document.getElementById("planner-session-list"),goal:document.getElementById("planner-goal-list")};
 let items=load();
 let editingId=null;
 const today=()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),d.getDate())};
 const dateValue=d=>{const x=new Date(d+"T00:00:00");return Number.isNaN(x.getTime())?"":x.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function load(){try{const v=JSON.parse(localStorage.getItem(KEY)||"[]");return Array.isArray(v)?v:[]}catch{return[]}}
 let syncReady=false,syncTimer=null,syncBusy=false;
 const syncNote=document.querySelector(".planner-storage-note");
 function setSyncMessage(message,failed=false){if(syncNote){syncNote.textContent=message;syncNote.style.color=failed?"#922d25":"#526985"}}
 async function syncToAccount(){
  if(syncBusy)return;syncBusy=true;
  try{
   const response=await fetch("/api/account/student-planner",{method:"PUT",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({items})});
   if(!response.ok)throw new Error("Planner sync failed ("+response.status+").");
   setSyncMessage("Synced to your OneDock account. Your planner is available on your other signed-in devices.");
  }catch(error){setSyncMessage("Saved on this device. Account sync will retry when your connection is available.",true)}
  finally{syncBusy=false}
 }
 function save(){localStorage.setItem(KEY,JSON.stringify(items));if(syncReady){clearTimeout(syncTimer);syncTimer=setTimeout(syncToAccount,450)}}
 async function syncFromAccount(){
  try{
   const response=await fetch("/api/account/student-planner",{credentials:"same-origin",cache:"no-store"});
   if(!response.ok)throw new Error("Unable to load account planner.");
   const data=await response.json();
   if(Array.isArray(data.items)&&data.items.length){items=data.items;localStorage.setItem(KEY,JSON.stringify(items))}
   else if(items.length){await syncToAccount()}
   syncReady=true;setSyncMessage("Synced to your OneDock account. Your planner is available on your other signed-in devices.");render();
  }catch(error){syncReady=true;setSyncMessage("Account sync is temporarily unavailable. Your changes are saved on this device and will retry.",true)}
 }
 function daysUntil(date){return Math.ceil((new Date(date+"T00:00:00")-today())/86400000)}
 function empty(label){return '<p class="planner-empty">'+label+"</p>"}
 function actionButtons(item){return '<div class="planner-item-actions"><button type="button" data-edit="'+item.id+'">Edit</button><button type="button" data-delete="'+item.id+'">Delete</button></div>'}
 function renderTasks(){
  const rows=items.filter(x=>x.kind==="task").sort((a,b)=>a.date.localeCompare(b.date));
  lists.task.innerHTML=rows.length?rows.map(x=>'<article class="planner-item '+(x.done?"done":"")+'"><input class="planner-check" type="checkbox" data-done="'+x.id+'" '+(x.done?"checked":"")+' aria-label="Mark '+esc(x.title)+' complete"><div class="planner-item-main"><strong>'+esc(x.title)+'</strong><small>'+esc(x.subject||"Coursework")+' · Due '+dateValue(x.date)+'</small></div>'+actionButtons(x)+'</article>').join(""):empty("No coursework added yet. Add an assignment to get started.");
 }
 function renderExams(){
  const rows=items.filter(x=>x.kind==="exam").sort((a,b)=>a.date.localeCompare(b.date));
  lists.exam.innerHTML=rows.length?rows.map(x=>{const n=daysUntil(x.date);const label=n<0?"Passed":n===0?"Today":n===1?"Tomorrow":n+" days";return '<article class="planner-item"><div class="planner-item-main"><strong>'+esc(x.title)+'</strong><small>'+esc(x.subject||"Exam")+' · '+dateValue(x.date)+'</small></div><span class="planner-countdown '+(n===0?"today":n>0&&n<=7?"soon":"")+'">'+label+'</span>'+actionButtons(x)+'</article>'}).join(""):empty("No exams added yet. Add an exam to start a countdown.");
 }
 function renderSessions(){
  const rows=items.filter(x=>x.kind==="session").sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  lists.session.innerHTML=rows.length?rows.map(x=>'<article class="planner-item '+(x.done?"done":"")+'"><input class="planner-check" type="checkbox" data-done="'+x.id+'" '+(x.done?"checked":"")+' aria-label="Mark '+esc(x.title)+' complete"><div class="planner-item-main"><strong>'+esc(x.title)+'</strong><small>'+dateValue(x.date)+' · '+esc(x.time||"Any time")+' · '+Number(x.duration||60)+' minutes'+(x.subject?" · "+esc(x.subject):"")+'</small></div>'+actionButtons(x)+'</article>').join(""):empty("Your revision timetable is empty. Schedule your first session.");
 }
 function renderGoals(){
  const rows=items.filter(x=>x.kind==="goal");
  lists.goal.innerHTML=rows.length?rows.map(x=>{const done=Number(x.doneCount||0),target=Number(x.target||1),pct=Math.min(100,Math.round(done/target*100));return '<article class="planner-item"><div class="planner-item-main"><strong>'+esc(x.title)+'</strong><small>'+done+' / '+target+' hours this week</small><div class="planner-progress"><span style="width:'+pct+'%"></span></div></div><div class="planner-item-actions"><button type="button" data-goal-minus="'+x.id+'">−</button><button type="button" data-goal-plus="'+x.id+'">+ 1h</button>'+actionButtons(x)+'</div></article>'}).join(""):empty("Set a weekly study goal, such as 5 hours of revision.");
 }
 function renderReminders(){
  const now=today();
  const upcoming=items.filter(x=>["task","exam"].includes(x.kind)&&!x.done&&x.date).map(x=>({...x,days:daysUntil(x.date)})).filter(x=>x.days>=0&&x.days<=7).sort((a,b)=>a.days-b.days);
  document.getElementById("planner-reminders").innerHTML=upcoming.length?upcoming.map(x=>'<article class="planner-item"><div class="planner-item-main"><strong>'+esc(x.title)+'</strong><small>'+(x.days===0?"Due today":x.days===1?"Due tomorrow":"Due in "+x.days+" days")+' · '+dateValue(x.date)+'</small></div><span class="planner-pill">'+(x.kind==="exam"?"Exam":"Deadline")+'</span></article>').join(""):empty("Nothing due in the next 7 days. You're on top of things.");
 }
 function renderStats(){
  const open=items.filter(x=>x.kind==="task"&&!x.done).length;
  const exams=items.filter(x=>x.kind==="exam"&&daysUntil(x.date)>=0).length;
  const weekStart=new Date(today());weekStart.setDate(weekStart.getDate()-((weekStart.getDay()+6)%7));
  const weekEnd=new Date(weekStart);weekEnd.setDate(weekEnd.getDate()+7);
  const mins=items.filter(x=>x.kind==="session"&&new Date(x.date+"T00:00:00")>=weekStart&&new Date(x.date+"T00:00:00")<weekEnd).reduce((sum,x)=>sum+Number(x.duration||0),0);
  const goals=items.filter(x=>x.kind==="goal");const completed=goals.filter(x=>Number(x.doneCount||0)>=Number(x.target||1)).length;
  document.getElementById("planner-open-count").textContent=open;
  document.getElementById("planner-upcoming-count").textContent=exams;
  document.getElementById("planner-hours").textContent=(mins/60).toFixed(mins%60?1:0)+"h";
  document.getElementById("planner-week-progress").textContent=completed+" / "+goals.length;
 }
 function render(){renderTasks();renderExams();renderSessions();renderGoals();renderReminders();renderStats()}
 const labels={task:"Assignment or coursework",exam:"Exam",session:"Revision session",goal:"Weekly study goal"};
 function openForm(kind,item){
  editingId=item?.id||null;form.reset();form.elements.kind.value=kind;form.elements.title.value=item?.title||"";form.elements.subject.value=item?.subject||"";
  form.elements.date.value=item?.date||"";form.elements.time.value=item?.time||"";form.elements.duration.value=item?.duration||60;form.elements.target.value=item?.target||5;form.elements.reminder.value=item?.reminder||"none";form.elements.notes.value=item?.notes||"";
  document.getElementById("planner-time-label").hidden=kind!=="session";
  document.getElementById("planner-duration-label").hidden=kind!=="session";
  document.getElementById("planner-target-label").hidden=kind!=="goal";
  document.getElementById("planner-date-label").hidden=kind==="goal";
  document.getElementById("planner-subject-label").hidden=kind==="goal";
  document.getElementById("planner-reminder-label").hidden=kind==="goal";
  document.getElementById("planner-notes-label").hidden=kind==="goal";
  form.elements.date.required=kind!=="goal";
  formTitle.textContent=(editingId?"Edit ":"Add ")+labels[kind];
  formError.hidden=true;formWrap.hidden=false;form.elements.title.focus();
 }
 function closeForm(){formWrap.hidden=true;editingId=null}
 root.addEventListener("click",e=>{
  const open=e.target.closest("[data-open-form]");if(open){openForm(open.dataset.openForm);return}
  const edit=e.target.closest("[data-edit]");if(edit){const item=items.find(x=>x.id===edit.dataset.edit);if(item)openForm(item.kind,item);return}
  const del=e.target.closest("[data-delete]");if(del){items=items.filter(x=>x.id!==del.dataset.delete);save();render();return}
  const plus=e.target.closest("[data-goal-plus]");if(plus){const x=items.find(x=>x.id===plus.dataset.goalPlus);if(x)x.doneCount=Math.min(Number(x.target),Number(x.doneCount||0)+1);save();render();return}
  const minus=e.target.closest("[data-goal-minus]");if(minus){const x=items.find(x=>x.id===minus.dataset.goalMinus);if(x)x.doneCount=Math.max(0,Number(x.doneCount||0)-1);save();render();return}
 });
 root.addEventListener("change",e=>{const cb=e.target.closest("[data-done]");if(cb){const x=items.find(x=>x.id===cb.dataset.done);if(x)x.done=cb.checked;save();render()}});
 document.getElementById("planner-form-close").addEventListener("click",closeForm);
 document.getElementById("planner-cancel").addEventListener("click",closeForm);
 form.addEventListener("submit",e=>{
  e.preventDefault();const data=new FormData(form);const kind=String(data.get("kind"));const title=String(data.get("title")||"").trim();
  if(!title){formError.textContent="Please enter a title.";formError.hidden=false;return}
  if(kind!=="goal"&&!data.get("date")){formError.textContent="Please choose a date.";formError.hidden=false;return}
  const existing=items.find(x=>x.id===editingId);
  const item={...(existing||{}),id:editingId||("sp_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,8)),kind,title,subject:String(data.get("subject")||"").trim(),date:String(data.get("date")||""),time:String(data.get("time")||""),duration:Number(data.get("duration")||60),target:Number(data.get("target")||5),reminder:String(data.get("reminder")||"none"),notes:String(data.get("notes")||"").trim()};
  if(kind==="goal"&&!existing)item.doneCount=0;
  if(existing&&kind==="goal")item.doneCount=existing.doneCount||0;
  if(existing&&kind!=="goal")item.done=existing.done||false;
  if(existing)items=items.map(x=>x.id===editingId?item:x);else items.push(item);
  save();render();closeForm();
 });
 document.getElementById("planner-notifications").addEventListener("click",async()=>{
  if(!("Notification" in window)){alert("Browser notifications are not supported in this browser.");return}
  const permission=await Notification.requestPermission();
  document.getElementById("planner-notifications").textContent=permission==="granted"?"Browser notifications enabled": "Notifications not enabled";
  if(permission==="granted")notifyUpcoming();
 });
 function notifyUpcoming(){
  if(!("Notification" in window)||Notification.permission!=="granted")return;
  const todayKey=today().toISOString().slice(0,10);
  items.filter(x=>["task","exam"].includes(x.kind)&&!x.done&&x.date).forEach(x=>{
   const n=daysUntil(x.date);const key="onedock.studentPlanner.notified."+x.id+"."+todayKey;
   const due=x.reminder==="1d"?n===1:x.reminder==="3d"?n===3:x.reminder==="1w"?n===7:n===0;
   if(due&&!localStorage.getItem(key)){new Notification("OneDock Student Planner",{body:x.title+" · "+(n===0?"Due today": "Due in "+n+" day(s)")});localStorage.setItem(key,"1")}
  });
 }
 notifyUpcoming();
 render();
 void syncFromAccount();
})();

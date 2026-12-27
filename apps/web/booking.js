const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const status=$("#booking-status");
let state={settings:null,services:[],staff:[],hours:[],appointments:[],stats:{}};
let calendarDate=new Date();
const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const api=async(path,body)=>{
 const response=await fetch(path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(()=>({}));
 if(response.status===401){location.replace("/account?next=%2Fbooking");throw new Error("Sign in to manage OneDock Booking.");}
 if(!response.ok)throw new Error(data.error||"Booking request failed.");
 return data;
};
const message=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
const node=(tag,className,text)=>{const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;};
const localDate=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
const parseDate=value=>new Date(value+"T12:00:00");
const time=value=>new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"}).format(new Date(value));
const dateLabel=value=>new Intl.DateTimeFormat(undefined,{weekday:"short",day:"numeric",month:"short"}).format(new Date(value));
const dateTime=value=>new Intl.DateTimeFormat(undefined,{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(new Date(value));
const money=cents=>new Intl.NumberFormat(undefined,{style:"currency",currency:state.settings?.currency||"GBP"}).format(Number(cents||0)/100);
const slugify=value=>String(value||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40);
function statusPill(value){const pill=node("span","booking-status-pill",String(value||"pending").replace("_"," "));pill.dataset.status=value;return pill;}
function fillSelect(select,items,placeholder,selected=""){
 if(!select)return;select.replaceChildren(new Option(placeholder,""));
 for(const item of items){const option=new Option(item.name,item.id);if(item.id===selected)option.selected=true;select.add(option);}
}
function setTab(tab){
 $$(".booking-nav-item").forEach(button=>button.classList.toggle("is-active",button.dataset.bookingTab===tab));
 $$(".booking-view").forEach(view=>{view.hidden=view.id!=="booking-view-"+tab;});
 if(tab==="calendar")renderCalendar();
 if(tab==="appointments")renderAppointments();
 if(tab==="availability")renderHours();
}
function renderStats(){
 const stats=state.stats||{};
 $("#booking-stat-today").textContent=stats.today??0;
 $("#booking-stat-upcoming").textContent=stats.upcoming??0;
 $("#booking-stat-pending").textContent=stats.pending??0;
 $("#booking-stat-completed").textContent=stats.completed??0;
}
function renderPublicLink(){
 const path=state.publicPath||"";
 const url=path?location.origin+path:"";
 $("#booking-public-url").textContent=url||"Set up your business to create a shareable booking link.";
 $("#booking-copy-link").disabled=!url;
 $("#booking-open-public").hidden=!url;
 $("#booking-sidebar-link").hidden=!url;
 if(url){$("#booking-open-public").href=path;$("#booking-sidebar-link").href=path;}
}
function renderSetup(){
 const checks={business:Boolean(state.settings?.business_name),service:state.services.some(x=>x.active),team:state.staff.some(x=>x.active),hours:state.hours.length>0};
 for(const [key,done] of Object.entries(checks)){$('[data-setup="'+key+'"]')?.classList.toggle("is-done",done);}
}
function renderUpcoming(){
 const list=$("#booking-upcoming-list");list.replaceChildren();
 const upcoming=state.appointments.filter(x=>["pending","confirmed"].includes(x.status)&&new Date(x.starts_at)>=new Date()).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at)).slice(0,5);
 if(!upcoming.length){list.append(node("p","booking-empty","No upcoming appointments. Share your booking page to get started."));return;}
 for(const item of upcoming){
  const row=node("div","booking-upcoming-item"),date=new Date(item.starts_at),clock=node("div","booking-time-block");
  clock.append(node("strong","",time(item.starts_at)),node("small","",dateLabel(item.starts_at)));
  const detail=node("div","booking-upcoming-detail");detail.append(node("strong","",item.customer_name),node("span","",[item.service,item.staff].filter(Boolean).join(" · ")));
  row.append(clock,detail,statusPill(item.status));list.append(row);
 }
}
function renderAppointments(){
 const body=$("#booking-appointments-table");if(!body)return;body.replaceChildren();
 const search=($("#booking-search")?.value||"").trim().toLowerCase(),date=$("#booking-filter-date")?.value||"",filter=$("#booking-filter-status")?.value||"all";
 const rows=state.appointments.filter(item=>{
  const text=[item.customer_name,item.customer_email,item.service,item.staff].join(" ").toLowerCase();
  const day=localDate(new Date(item.starts_at));
  return (!search||text.includes(search))&&(!date||day===date)&&(filter==="all"||item.status===filter);
 }).sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
 if(!rows.length){const tr=node("tr");const td=node("td","booking-empty","No appointments match these filters.");td.colSpan=6;tr.append(td);body.append(tr);return;}
 for(const item of rows){
  const tr=node("tr"),customer=node("td","booking-customer-cell");customer.append(node("strong","",item.customer_name),node("span","",item.customer_email));tr.append(customer);
  tr.append(node("td","",item.service),node("td","",item.staff),node("td","",dateTime(item.starts_at)));
  const pillCell=node("td");pillCell.append(statusPill(item.status));tr.append(pillCell);
  const action=node("td"),select=node("select");select.setAttribute("aria-label","Update status for "+item.customer_name);
  for(const [value,label] of [["pending","Pending"],["confirmed","Confirmed"],["completed","Completed"],["cancelled","Cancelled"],["no_show","No-show"]])select.add(new Option(label,value));
  select.value=item.status;select.addEventListener("change",async()=>{select.disabled=true;try{await api("/api/booking/appointments/status",{id:item.id,status:select.value});message("Appointment status updated.");await load();}catch(error){message(error.message,true);select.value=item.status;}finally{select.disabled=false;}});
  action.append(select);tr.append(action);body.append(tr);
 }
}
function startOfWeek(date){const result=new Date(date.getFullYear(),date.getMonth(),date.getDate());result.setDate(result.getDate()-(result.getDay()+6)%7);return result;}
function renderCalendar(){
 const grid=$("#booking-calendar-grid");if(!grid)return;grid.replaceChildren();
 const start=startOfWeek(calendarDate),end=new Date(start);end.setDate(end.getDate()+6);
 $("#booking-week-label").textContent=new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short"}).format(start)+" – "+new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short",year:"numeric"}).format(end);
 for(let i=0;i<7;i++){
  const date=new Date(start);date.setDate(start.getDate()+i);const key=localDate(date),day=node("section","booking-calendar-day");if(key===localDate(new Date()))day.classList.add("is-today");
  const heading=node("div","booking-calendar-day-heading");heading.append(node("span","",days[date.getDay()].slice(0,3)),node("strong","",String(date.getDate())));day.append(heading);
  const events=state.appointments.filter(item=>localDate(new Date(item.starts_at))===key&&item.status!=="cancelled").sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
  for(const event of events){const card=node("article","booking-calendar-event");card.dataset.status=event.status;card.append(node("strong","",event.customer_name),node("span","",time(event.starts_at)+" · "+event.service));day.append(card);}
  if(!events.length)day.append(node("p","booking-empty","No bookings"));grid.append(day);
 }
}
function renderServices(){
 const list=$("#booking-services-list");list.replaceChildren();const active=state.services.filter(x=>x.active);
 $("#booking-service-count").textContent=state.services.length+" service"+(state.services.length===1?"":"s");
 if(!state.services.length){list.append(node("p","booking-empty","No services added yet."));return;}
 for(const item of state.services){
  const row=node("div","booking-manage-item"),avatar=node("span","booking-manage-avatar","◇"),main=node("div","booking-manage-main");
  main.append(node("strong","",item.name),node("span","",[item.duration_minutes+" min",money(item.price_cents),item.active?"Available online":"Hidden from booking page"].join(" · ")));
  const actions=node("div","booking-manage-actions"),toggle=node("button","",item.active?"Disable":"Enable");toggle.type="button";toggle.addEventListener("click",async()=>{toggle.disabled=true;try{await api("/api/booking/services/toggle",{id:item.id});await load();message("Service updated.");}catch(error){message(error.message,true);toggle.disabled=false;}});
  actions.append(toggle);row.append(avatar,main,actions);list.append(row);
 }
}
function renderTeam(){
 const list=$("#booking-team-list");list.replaceChildren();$("#booking-team-count").textContent=state.staff.length+" team member"+(state.staff.length===1?"":"s");
 if(!state.staff.length){list.append(node("p","booking-empty","No team members added yet."));}
 for(const item of state.staff){
  const row=node("div","booking-manage-item"),avatar=node("span","booking-manage-avatar",item.name.trim().slice(0,1).toUpperCase()),main=node("div","booking-manage-main");
  main.append(node("strong","",item.name),node("span","",[item.email||"No email added",item.active?"Available for bookings":"Not bookable"].join(" · ")));
  const actions=node("div","booking-manage-actions"),toggle=node("button","",item.active?"Disable":"Enable");toggle.type="button";toggle.addEventListener("click",async()=>{toggle.disabled=true;try{await api("/api/booking/staff/toggle",{id:item.id});await load();message("Team member updated.");}catch(error){message(error.message,true);toggle.disabled=false;}});
  actions.append(toggle);row.append(avatar,main,actions);list.append(row);
 }
 fillSelect($("#booking-hours-staff"),state.staff.filter(x=>x.active),"Choose a team member",$("#booking-hours-staff").value);
}
function minuteTime(value){return String(Math.floor(value/60)).padStart(2,"0")+":"+String(value%60).padStart(2,"0");}
function renderHours(){
 const staffId=$("#booking-hours-staff").value,editor=$("#booking-hours-editor");editor.replaceChildren();
 if(!staffId){editor.append(node("p","booking-empty",state.staff.length?"Choose a team member to edit their working hours.":"Add a team member to set availability."));return;}
 for(let day=0;day<7;day++){
  const row=node("div","booking-hours-row");row.dataset.weekday=String(day);const records=state.hours.filter(x=>x.staff_id===staffId&&Number(x.weekday)===day),open=records.length>0,record=records[0];
  row.append(node("strong","",days[day]));
  const startLabel=node("label","","Start"),start=node("input");start.type="time";start.value=minuteTime(Number(record?.start_minute??540));start.disabled=!open;startLabel.append(start);
  const endLabel=node("label","","End"),end=node("input");end.type="time";end.value=minuteTime(Number(record?.end_minute??1020));end.disabled=!open;endLabel.append(end);
  const closedLabel=node("label","","Closed"),closed=node("input");closed.type="checkbox";closed.checked=!open;closed.addEventListener("change",()=>{start.disabled=closed.checked;end.disabled=closed.checked;});closedLabel.append(closed);
  const save=node("button","booking-button booking-button-secondary","Save");save.type="button";save.addEventListener("click",async()=>{const parse=v=>{const [h,m]=v.split(":").map(Number);return h*60+m;};save.disabled=true;try{await api("/api/booking/hours",{staffId,weekday:day,start:parse(start.value),end:parse(end.value),closed:closed.checked});message(days[day]+" availability saved.");await load();}catch(error){message(error.message,true);}finally{save.disabled=false;}});
  row.append(startLabel,endLabel,closedLabel,save);editor.append(row);
 }
}
function renderNewAppointmentOptions(){
 const services=state.services.filter(x=>x.active).map(x=>({id:x.id,name:x.name+" · "+x.duration_minutes+" min · "+money(x.price_cents)}));
 const staff=state.staff.filter(x=>x.active);
 fillSelect($("#booking-new-service"),services,"Choose a service");
 fillSelect($("#booking-new-staff"),staff,"Choose a team member");
}
async function load(){
 try{
  state=await api("/api/booking");
  renderStats();renderPublicLink();renderSetup();renderUpcoming();renderAppointments();renderCalendar();renderServices();renderTeam();renderHours();renderNewAppointmentOptions();
  const form=$("#booking-settings-form");
  if(form&&!form.dataset.loaded){form.elements.business.value=state.settings?.business_name||"";form.elements.slug.value=state.settings?.slug||"";form.elements.timezone.value=state.settings?.timezone||"Europe/London";form.elements.currency.value=state.settings?.currency||"GBP";form.elements.publicEnabled.checked=state.settings?.public_enabled!==false;form.dataset.loaded="true";}
 }catch(error){message(error.message,true);}
}
$$("[data-booking-tab]").forEach(button=>button.addEventListener("click",()=>setTab(button.dataset.bookingTab)));
$("#booking-settings-form").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{const result=await api("/api/booking/setup",{business:form.elements.business.value,slug:form.elements.slug.value||slugify(form.elements.business.value),timezone:form.elements.timezone.value,currency:form.elements.currency.value,publicEnabled:form.elements.publicEnabled.checked});form.elements.slug.value=result.slug;form.dataset.loaded="true";message("Booking settings saved.");await load();}
 catch(error){message(error.message,true);}finally{button.disabled=false;}
});
$("#booking-settings-form").elements.business.addEventListener("input",event=>{const slug=$("#booking-settings-form").elements.slug;if(!state.settings?.slug&&!slug.value)slug.value=slugify(event.target.value);});
$("#booking-service-form").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{await api("/api/booking/services",{name:form.elements.name.value,description:form.elements.description.value,duration:Number(form.elements.duration.value),price:Number(form.elements.price.value)});form.reset();form.elements.duration.value="30";form.elements.price.value="0";await load();message("Service added.");}
 catch(error){message(error.message,true);}finally{button.disabled=false;}
});
$("#booking-staff-form").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{await api("/api/booking/staff",{name:form.elements.name.value,email:form.elements.email.value});form.reset();await load();message("Team member added. Weekday hours have been set to 9am–5pm.");}
 catch(error){message(error.message,true);}finally{button.disabled=false;}
});
$("#booking-hours-staff").addEventListener("change",renderHours);
$("#booking-copy-link").addEventListener("click",async()=>{if(!state.publicPath)return;try{await navigator.clipboard.writeText(location.origin+state.publicPath);message("Booking link copied.");}catch{message("Copy is unavailable in this browser. Open the booking page and copy its address.",true);}});
$("#booking-week-prev").addEventListener("click",()=>{calendarDate.setDate(calendarDate.getDate()-7);renderCalendar();});
$("#booking-week-next").addEventListener("click",()=>{calendarDate.setDate(calendarDate.getDate()+7);renderCalendar();});
$("#booking-week-today").addEventListener("click",()=>{calendarDate=new Date();renderCalendar();});
["#booking-search","#booking-filter-date","#booking-filter-status"].forEach(selector=>$(selector).addEventListener("input",renderAppointments));
$("#booking-filter-clear").addEventListener("click",()=>{$("#booking-search").value="";$("#booking-filter-date").value="";$("#booking-filter-status").value="all";renderAppointments();});
$("#booking-new-date").min=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
$("#booking-new-form").addEventListener("submit",async event=>{
 event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{const startsAt=new Date(form.elements.startsAt.value);if(!Number.isFinite(startsAt.getTime()))throw new Error("Choose a valid appointment date and time.");await api("/api/booking/appointments",{service:form.elements.service.value,staff:form.elements.staff.value,startsAt:startsAt.toISOString(),name:form.elements.name.value,email:form.elements.email.value,phone:form.elements.phone.value,notes:form.elements.notes.value});form.reset();form.elements.startsAt.min=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);await load();message("Appointment added to your calendar.");}
 catch(error){message(error.message,true);}finally{button.disabled=false;}
});
void load();

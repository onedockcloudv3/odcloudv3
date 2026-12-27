const slug=location.pathname.split("/").filter(Boolean)[1]||"";
const $=selector=>document.querySelector(selector);
const status=$("#book-status"),form=$("#book-form");
let booking={},step=0,selectedSlot="";
const api=async(path,body)=>{
 const response=await fetch(path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Booking request failed.");return data;
};
const say=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
const addOption=(select,value,label)=>select.add(new Option(label,value));
const money=cents=>new Intl.NumberFormat(undefined,{style:"currency",currency:booking.currency||"GBP"}).format(Number(cents||0)/100);
const fmtTime=value=>new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit",timeZone:booking.timezone||undefined}).format(new Date(value));
const fmtDate=value=>new Intl.DateTimeFormat(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:booking.timezone||undefined}).format(new Date(value));
function renderProgress(){
 document.querySelectorAll("[data-step-indicator]").forEach(item=>{const index=Number(item.dataset.stepIndicator);item.classList.toggle("is-current",index===step);item.classList.toggle("is-complete",index<step);});
 document.querySelectorAll("[data-book-step]").forEach(item=>item.hidden=Number(item.dataset.bookStep)!==step);
 $("#book-back").hidden=step===0;$("#book-next").hidden=step===2;$("#book-submit").hidden=step!==2;
 $("#book-next").textContent=step===1?"Continue":"Continue";
}
function renderServiceInfo(){
 const item=booking.services.find(x=>x.id===$("#book-service").value),box=$("#book-service-info");
 box.hidden=!item;box.replaceChildren();if(!item)return;
 const title=document.createElement("strong");title.textContent=money(item.price_cents)+" · "+item.duration_minutes+" minutes";
 const description=document.createElement("p");description.textContent=item.description||"";
 box.append(title);if(item.description)box.append(description);
 $("#book-business-caption").textContent=item.name+" · "+money(item.price_cents);
}
async function loadSlots(){
 const date=$("#book-date").value,service=$("#book-service").value,staff=$("#book-staff").value,container=$("#book-slots");
 selectedSlot="";$("#book-slot").value="";container.replaceChildren();
 if(!date||!service||!staff){container.append(Object.assign(document.createElement("p"),{className:"booking-empty",textContent:"Choose a date to see available times."}));return;}
 container.append(Object.assign(document.createElement("p"),{className:"booking-empty",textContent:"Finding available times…"}));
 try{
  const query=new URLSearchParams({slug,service,staff,date}),data=await api("/api/booking/slots?"+query.toString());container.replaceChildren();
  if(!data.slots.length){container.append(Object.assign(document.createElement("p"),{className:"booking-empty",textContent:"No available times on this date. Try another day."}));return;}
  for(const slot of data.slots){const button=document.createElement("button");button.type="button";button.className="booking-slot";button.textContent=fmtTime(slot);button.addEventListener("click",()=>{selectedSlot=slot;$("#book-slot").value=slot;container.querySelectorAll(".booking-slot").forEach(x=>x.classList.toggle("is-selected",x===button));});container.append(button);}
 }catch(error){say(error.message,true);container.replaceChildren(Object.assign(document.createElement("p"),{className:"booking-empty",textContent:error.message}));}
}
function renderSummary(){
 const service=booking.services.find(x=>x.id===$("#book-service").value),staff=booking.staff.find(x=>x.id===$("#book-staff").value),summary=$("#book-summary");
 summary.replaceChildren();const title=document.createElement("strong");title.textContent=service?.name||"Appointment";
 const lines=document.createElement("span");lines.textContent=[staff?.name,selectedSlot?fmtDate(selectedSlot):"",selectedSlot?fmtTime(selectedSlot):"",service?money(service.price_cents):""].filter(Boolean).join(" · ");
 summary.append(title,lines);
}
async function start(){
 if(!slug){say("This booking link is incomplete.",true);return;}
 try{
  booking=await api("/api/booking/public?slug="+encodeURIComponent(slug));
  $("#book-title").textContent="Book with "+booking.business;
  $("#book-intro").textContent="Choose your service and a time that works for you. It only takes a moment.";
  $("#book-business-caption").textContent="Choose a service to get started.";
  $("#book-timezone").textContent="Times are shown in "+booking.timezone+".";
  for(const service of booking.services)addOption($("#book-service"),service.id,service.name+" · "+service.duration_minutes+" min · "+money(service.price_cents));
  for(const person of booking.staff)addOption($("#book-staff"),person.id,person.name);
  const now=new Date(Date.now()-new Date().getTimezoneOffset()*60000);$("#book-date").min=now.toISOString().slice(0,10);$("#book-date").value=now.toISOString().slice(0,10);
  if(!booking.services.length||!booking.staff.length){say("This business has not finished setting up online bookings yet.");return;}
  form.hidden=false;renderProgress();renderServiceInfo();
 }catch(error){say(error.message,true);}
}
$("#book-service").addEventListener("change",()=>{renderServiceInfo();void loadSlots();});
$("#book-staff").addEventListener("change",()=>void loadSlots());
$("#book-date").addEventListener("change",()=>void loadSlots());
$("#book-next").addEventListener("click",async()=>{
 if(step===0){if(!$("#book-service").value||!$("#book-staff").value){say("Choose a service and a team member to continue.",true);return;}step=1;renderProgress();say("");await loadSlots();return;}
 if(step===1){if(!selectedSlot){say("Choose one of the available appointment times.",true);return;}step=2;renderProgress();renderSummary();say("");return;}
});
$("#book-back").addEventListener("click",()=>{step=Math.max(0,step-1);renderProgress();say("");});
form.addEventListener("submit",async event=>{
 event.preventDefault();if(!selectedSlot){say("Choose an available time first.",true);return;}
 const button=$("#book-submit");button.disabled=true;
 try{
  const saved=await api("/api/booking/book",{slug,service:$("#book-service").value,staff:$("#book-staff").value,startsAt:selectedSlot,name:$("#book-name").value,email:$("#book-email").value,phone:$("#book-phone").value,notes:$("#book-notes").value});
  form.hidden=true;$("#book-done").hidden=false;
  $("#book-result").textContent=saved.service+" with "+(booking.staff.find(x=>x.id===$("#book-staff").value)?.name||"your team")+" is booked for "+fmtDate(saved.startsAt)+" at "+fmtTime(saved.startsAt)+". A cancellation option is available below.";
  sessionStorage.setItem("onedock-booking-cancel",JSON.stringify({id:saved.id,token:saved.cancelToken}));
  say("");
 }catch(error){say(error.message,true);}finally{button.disabled=false;}
});
$("#book-cancel").addEventListener("click",async()=>{
 const saved=JSON.parse(sessionStorage.getItem("onedock-booking-cancel")||"null");
 if(!saved){say("This browser does not have the cancellation token for this booking.",true);return;}
 const button=$("#book-cancel");button.disabled=true;
 try{await api("/api/booking/cancel",saved);say("Your appointment has been cancelled.");button.textContent="Booking cancelled";sessionStorage.removeItem("onedock-booking-cancel");}
 catch(error){say(error.message,true);button.disabled=false;}
});
void start();

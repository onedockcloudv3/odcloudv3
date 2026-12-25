const slug=location.pathname.split("/").filter(Boolean)[1]||"";
const status=document.querySelector("#book-status");
const form=document.querySelector("#book-form");
async function api(path,body){
  const response=await fetch(path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Booking request failed.");
  return data;
}
function option(value,label){const item=document.createElement("option");item.value=value;item.textContent=label;return item;}
async function slots(){
  const service=document.querySelector("#book-service").value;
  const staff=document.querySelector("#book-staff").value;
  const date=document.querySelector("#book-date").value;
  const select=document.querySelector("#book-slot");
  select.replaceChildren(option("","Choose a time"));
  if(!service||!staff||!date)return;
  const data=await api(`/api/booking/slots?${new URLSearchParams({slug,service,staff,date})}`);
  for(const slot of data.slots)select.append(option(slot,new Date(slot).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})));
  if(!data.slots.length)select.append(option("","No open times"));
}
async function start(){
  if(!slug){status.textContent="This booking link is incomplete.";return;}
  try{
    const data=await api(`/api/booking/public?slug=${encodeURIComponent(slug)}`);
    document.querySelector("#book-title").textContent=data.business;
    form.hidden=false;
    const services=document.querySelector("#book-service");
    const staff=document.querySelector("#book-staff");
    services.append(option("","Choose a service"));
    staff.append(option("","Choose a person"));
    for(const item of data.services)services.append(option(item.id,`${item.name} · ${item.duration_minutes} min · $${(item.price_cents/100).toFixed(2)}`));
    for(const item of data.staff)staff.append(option(item.id,item.name));
    document.querySelector("#book-date").min=new Date().toISOString().slice(0,10);
  }catch(error){status.textContent=error.message;}
}
for(const id of ["book-service","book-staff","book-date"])document.querySelector("#"+id).onchange=()=>void slots().catch(error=>{status.textContent=error.message;});
form.onsubmit=async event=>{
  event.preventDefault();
  try{
    const saved=await api("/api/booking/book",{slug,service:document.querySelector("#book-service").value,staff:document.querySelector("#book-staff").value,startsAt:document.querySelector("#book-slot").value,name:document.querySelector("#book-name").value,email:document.querySelector("#book-email").value});
    form.hidden=true;
    document.querySelector("#book-done").hidden=false;
    document.querySelector("#book-result").textContent=`${saved.service} is booked for ${new Date(saved.startsAt).toLocaleString()}. Keep this page if you need to cancel.`;
    sessionStorage.setItem("onedock-booking-cancel",JSON.stringify({id:saved.id,token:saved.cancelToken}));
  }catch(error){status.textContent=error.message;}
};
document.querySelector("#book-done").insertAdjacentHTML("beforeend",'<button id="book-cancel" type="button">Cancel this booking</button>');
document.querySelector("#book-cancel").onclick=async()=>{
  const saved=JSON.parse(sessionStorage.getItem("onedock-booking-cancel")||"null");
  if(!saved){status.textContent="This browser does not have the cancellation token.";return;}
  try{await api("/api/booking/cancel",saved);status.textContent="Booking cancelled.";}catch(error){status.textContent=error.message;}
};
void start();

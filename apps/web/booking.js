const status=document.querySelector("#booking-status");
async function api(path,body){
  const response=await fetch(path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Booking request failed.");
  return data;
}
function money(cents){return `$${(Number(cents)/100).toFixed(2)}`;}
function fill(list,items,empty,render){list.replaceChildren();if(!items.length){const li=document.createElement("li");li.textContent=empty;list.append(li);return;}for(const item of items)list.append(render(item));}
async function load(){
  try{
    const data=await api("/api/booking");
    document.querySelector("#booking-setup").hidden=false;
    document.querySelector("#booking-setup-form [name=business]").value=data.settings?.business_name||"";
    document.querySelector("#booking-link").textContent=data.publicPath?`Public page: ${location.origin}${data.publicPath}`:"Save the business name to create the public page.";
    fill(document.querySelector("#services"),data.services,"No services yet.",item=>{const li=document.createElement("li");li.textContent=`${item.name} · ${item.duration_minutes} min · ${money(item.price_cents)}`;return li;});
    fill(document.querySelector("#staff"),data.staff,"No staff yet.",item=>{const li=document.createElement("li");li.textContent=item.name;return li;});
    fill(document.querySelector("#appointments"),data.appointments,"No appointments yet.",item=>{const li=document.createElement("li");li.textContent=`${new Date(item.starts_at).toLocaleString()} · ${item.service} · ${item.staff} · ${item.customer_name} · ${item.status}`;return li;});
  }catch(error){status.textContent=error.message;}
}
document.querySelector("#booking-setup-form").onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{await api("/api/booking/setup",{business:form.business.value});await load();}catch(error){status.textContent=error.message;}};
document.querySelector("#service-form").onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{await api("/api/booking/services",{name:form.name.value,duration:Number(form.duration.value),price:Number(form.price.value)});form.reset();await load();}catch(error){status.textContent=error.message;}};
document.querySelector("#staff-form").onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{await api("/api/booking/staff",{name:form.name.value});form.reset();await load();}catch(error){status.textContent=error.message;}};
void load();

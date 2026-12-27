const slug=location.pathname.split('/').filter(Boolean)[1]||'';
let bookingTimezone='UTC';
const status=document.querySelector('#book-status'),form=document.querySelector('#book-form');
const $=selector=>document.querySelector(selector);
const option=(value,label)=>{const item=document.createElement('option');item.value=value;item.textContent=label;return item;};
const money=cents=>new Intl.NumberFormat(undefined,{style:'currency',currency:'GBP'}).format(Number(cents||0)/100);
async function api(path,body){
  const response=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Booking request failed.');
  return data;
}
function message(text,error=false){status.textContent=text;status.classList.toggle('is-error',error);status.classList.toggle('is-success',!error&&Boolean(text));}
async function slots(){
  const service=$('#book-service').value,staff=$('#book-staff').value,date=$('#book-date').value,select=$('#book-slot');
  select.replaceChildren(option('','Checking availability…'));
  if(!service||!staff||!date){select.replaceChildren(option('','Choose a service, team member and date'));return;}
  try{
    const data=await api('/api/booking/slots?'+new URLSearchParams({slug,service,staff,date}));
    select.replaceChildren(option('','Choose an available time'));
    for(const slot of data.slots)select.append(option(slot,new Date(slot).toLocaleTimeString([],{timeZone:bookingTimezone,hour:'2-digit',minute:'2-digit'})));
    if(!data.slots.length)select.replaceChildren(option('','No available times — choose another date'));
    message(data.slots.length?'Available times loaded.':'No times are available on this date.');
  }catch(error){select.replaceChildren(option('','Availability unavailable'));message(error.message,true);}
}
async function start(){
  if(!slug){message('This booking link is incomplete.',true);return;}
  try{
    const data=await api('/api/booking/public?slug='+encodeURIComponent(slug));
    document.title='Book with '+data.business+' | OneDock';
    $('#book-title').textContent=data.business;
    $('#book-intro').textContent='Choose a service, find a time that works and confirm your appointment with '+data.business+'.';
    form.hidden=false;
    const services=$('#book-service'),staff=$('#book-staff');
    services.replaceChildren(option('','Choose a service'));
    staff.replaceChildren(option('','Choose a team member'));
    let currentCategory='';
    for(const item of data.services){
      const label=item.name+' · '+item.duration_minutes+' min · '+money(item.price_cents);
      services.append(option(item.id,label));
    }
    for(const item of data.staff)staff.append(option(item.id,item.name+(item.role?' · '+item.role:'')));
    $('#book-date').min=new Intl.DateTimeFormat('en-CA',{timeZone:bookingTimezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(!data.services.length||!data.staff.length){form.hidden=true;message('This business has not finished setting up services and team availability yet. Please contact them directly.');}
  }catch(error){message(error.message,true);}
}
for(const id of ['book-service','book-staff','book-date'])$('#'+id).addEventListener('change',()=>void slots());
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!$('#book-slot').value){message('Choose an available appointment time first.',true);return;}
  const button=form.querySelector('button[type=submit]');button.disabled=true;button.textContent='Confirming…';
  try{
    const saved=await api('/api/booking/book',{slug,service:$('#book-service').value,staff:$('#book-staff').value,startsAt:$('#book-slot').value,name:$('#book-name').value,email:$('#book-email').value,phone:$('#book-phone').value,notes:$('#book-notes').value});
    form.hidden=true;$('#book-done').hidden=false;
    $('#book-result').textContent=saved.service+' is booked for '+new Date(saved.startsAt).toLocaleString([],{timeZone:bookingTimezone})+(saved.price?' · '+saved.price:'')+'. A confirmation has been saved. You can cancel this booking from this page.';
    sessionStorage.setItem('onedock-booking-cancel',JSON.stringify({id:saved.id,token:saved.cancelToken}));
    message('Your appointment is confirmed.');
  }catch(error){message(error.message,true);}
  finally{button.disabled=false;button.textContent='Confirm appointment →';}
});
$('#book-cancel').addEventListener('click',async()=>{
  let saved;try{saved=JSON.parse(sessionStorage.getItem('onedock-booking-cancel')||'null');}catch{}
  if(!saved){message('This browser does not have the cancellation token for this appointment.',true);return;}
  const button=$('#book-cancel');button.disabled=true;
  try{await api('/api/booking/cancel',saved);message('Your booking has been cancelled.');button.textContent='Booking cancelled';}
  catch(error){message(error.message,true);button.disabled=false;}
});
void start();

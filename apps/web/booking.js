const $=selector=>document.querySelector(selector);
const status=$('#booking-status');
let state={settings:null,services:[],staff:[],hours:[],appointments:[],customers:[],stats:{}};
let publicUrl='';
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const timeText=value=>new Date(value).toLocaleString([],{timeZone:state.settings?.timezone||undefined,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const money=cents=>new Intl.NumberFormat(undefined,{style:'currency',currency:'GBP'}).format(Number(cents||0)/100);
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;};
async function api(path,body,method){
  const response=await fetch(path,{method:method||(body?'POST':'GET'),headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Booking request failed.');
  return data;
}
function message(text,error=false){status.textContent=text;status.classList.toggle('is-error',error);status.classList.toggle('is-success',!error&&Boolean(text));}
function showTab(tab){document.querySelectorAll('[data-tab]').forEach(button=>button.classList.toggle('is-active',button.dataset.tab===tab));document.querySelectorAll('[data-panel]').forEach(panel=>panel.hidden=panel.dataset.panel!==tab);}
function addButton(label,action,cls='booking-small-button'){const button=el('button',cls,label);button.type='button';button.addEventListener('click',action);return button;}
function empty(text){return el('p','booking-empty',text);}
function appointmentCard(item){
  const card=el('article','booking-appointment-card'),date=el('div','booking-appointment-date');
  date.append(el('strong','',new Date(item.starts_at).toLocaleDateString([],{timeZone:state.settings?.timezone||undefined,day:'2-digit'})),el('span','',new Date(item.starts_at).toLocaleDateString([],{timeZone:state.settings?.timezone||undefined,month:'short'})));
  const detail=el('div','booking-appointment-detail');detail.append(el('strong','',item.customer_name),el('span','',item.service+' · '+item.staff),el('small','',timeText(item.starts_at)+' · '+item.customer_email));
  const badge=el('span','booking-status-pill status-'+item.status,item.status.replace('_',' '));card.append(date,detail,badge);return card;
}
function renderOverview(){
  const target=$('#overview-appointments');target.replaceChildren();
  const upcoming=state.appointments.filter(a=>a.status==='confirmed'&&new Date(a.starts_at)>=new Date()).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at)).slice(0,6);
  if(!upcoming.length)target.append(empty('No upcoming appointments yet. Share your booking page to get started.'));
  else upcoming.forEach(item=>target.append(appointmentCard(item)));
  $('#stat-today').textContent=state.stats.today??0;$('#stat-upcoming').textContent=state.stats.upcoming??0;$('#stat-completed').textContent=state.stats.completed??0;
  $('#booking-public-url').textContent=publicUrl;
  $('#booking-page-state').textContent=state.settings?'Live':'Not set up';
  $('#booking-copy-link').hidden=!publicUrl;
}
function renderAppointments(){
  const target=$('#appointments-list');target.replaceChildren();
  const filter=$('#appointment-filter').value;
  const items=state.appointments.filter(a=>filter==='all'||a.status===filter);
  if(!items.length){target.append(empty('No appointments match this filter.'));return;}
  const table=el('table','booking-table'),thead=el('thead'),head=el('tr');
  ['Date & time','Customer','Service','Team member','Status','Actions'].forEach(t=>head.append(el('th','',t)));thead.append(head);table.append(thead);
  const tbody=el('tbody');
  for(const item of items){
    const row=el('tr');row.append(el('td','booking-date-cell',timeText(item.starts_at)));
    const customer=el('td');customer.append(el('strong','',item.customer_name),el('small','',item.customer_email));row.append(customer);
    row.append(el('td','',item.service),el('td','',item.staff));
    const badge=el('span','booking-status-pill status-'+item.status,item.status.replace('_',' '));const statusCell=el('td');statusCell.append(badge);row.append(statusCell);
    const actions=el('td','booking-actions');
    if(item.status==='confirmed'){
      actions.append(addButton('Complete',()=>updateStatus(item.id,'completed')));
      actions.append(addButton('No-show',()=>updateStatus(item.id,'no_show')));
      actions.append(addButton('Cancel',()=>updateStatus(item.id,'cancelled'),'booking-small-button is-danger'));
    }else actions.append(el('span','booking-muted','—'));
    row.append(actions);tbody.append(row);
  }
  table.append(tbody);target.append(table);
}
function renderServices(){
  const target=$('#services-list');target.replaceChildren();
  if(!state.services.length){target.append(empty('Your service list is empty. Add your first service to start taking bookings.'));return;}
  state.services.forEach(item=>{
    const row=el('div','booking-entity-row'),main=el('div');main.append(el('strong','',item.name),el('span','',item.category+' · '+item.duration_minutes+' min · '+money(item.price_cents)));
    if(item.description)main.append(el('small','',item.description));
    const action=addButton(item.active?'Deactivate':'Activate',()=>toggleService(item.id,!item.active));
    row.append(main,action);target.append(row);
  });
}
function renderStaff(){
  const target=$('#staff-list');target.replaceChildren();
  if(!state.staff.length){target.append(empty('Add a team member to set up availability.'));}
  state.staff.forEach(item=>{
    const row=el('div','booking-entity-row'),main=el('div');main.append(el('strong','',item.name),el('span','',item.role+(item.email?' · '+item.email:'')));
    row.append(main,addButton(item.active?'Deactivate':'Activate',()=>toggleStaff(item.id,!item.active)));target.append(row);
  });
  const select=$('#hours-staff');const previous=select.value;select.replaceChildren();
  state.staff.filter(s=>s.active).forEach(person=>{const option=el('option','',person.name);option.value=person.id;select.append(option);});
  if(state.staff.some(s=>s.id===previous&&s.active))select.value=previous;
  renderHours();
}
function timeValue(minutes){return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');}
function toMinute(value){const [h,m]=value.split(':').map(Number);return h*60+m;}
function renderHours(){
  const target=$('#hours-days');target.replaceChildren();
  const staffId=$('#hours-staff').value;
  for(let day=0;day<7;day++){
    const ranges=state.hours.filter(h=>h.staff_id===staffId&&Number(h.weekday)===day);
    const enabled=ranges.length>0,first=ranges[0];
    const row=el('div','booking-hours-row');const check=el('input');check.type='checkbox';check.checked=enabled;check.setAttribute('aria-label',days[day]+' available');
    const label=el('label','booking-day-label',days[day]);label.prepend(check);
    const start=el('input');start.type='time';start.value=first?timeValue(Number(first.start_minute)):'09:00';start.disabled=!enabled;
    const end=el('input');end.type='time';end.value=first?timeValue(Number(first.end_minute)):'17:00';end.disabled=!enabled;
    check.addEventListener('change',()=>{start.disabled=end.disabled=!check.checked;});
    row.append(label,start,el('span','booking-hours-to','to'),end);target.append(row);
  }
}
function renderCustomers(){
  const target=$('#customers-list');target.replaceChildren();
  if(!state.customers.length){target.append(empty('Customers will appear here after their first booking.'));return;}
  const table=el('table','booking-table'),thead=el('thead'),head=el('tr');
  ['Customer','Email','Phone','Bookings','Last booking'].forEach(t=>head.append(el('th','',t)));thead.append(head);table.append(thead);
  const tbody=el('tbody');
  state.customers.forEach(item=>{const row=el('tr');row.append(el('td','',item.name),el('td','',item.email),el('td','',item.phone||'—'),el('td','',String(item.bookings)),el('td','',item.last_booking?timeText(item.last_booking):'—'));tbody.append(row);});
  table.append(tbody);target.append(table);
}
function fillSettings(){
  const form=$('#booking-settings-form');if(!state.settings)return;
  form.elements.business.value=state.settings.business_name;form.elements.slug.value=state.settings.slug;form.elements.timezone.value=state.settings.timezone||'UTC';
  $('#settings-public-url').textContent=publicUrl;
}
async function load(){
  try{
    state=await api('/api/booking');
    if(!state.settings){$('#booking-onboarding').hidden=false;$('#booking-workspace').hidden=true;return;}
    $('#booking-onboarding').hidden=true;$('#booking-workspace').hidden=false;
    publicUrl=location.origin+state.publicPath;
    renderOverview();renderAppointments();renderServices();renderStaff();renderCustomers();fillSettings();
    message('');
  }catch(error){message(error.message,true);}
}
async function updateStatus(id,statusValue){try{await api('/api/booking/appointments/'+id,{status:statusValue},'PATCH');message('Appointment updated.');await load();}catch(error){message(error.message,true);}}
async function toggleService(id,active){try{await api('/api/booking/services/'+id,{active},'PATCH');await load();}catch(error){message(error.message,true);}}
async function toggleStaff(id,active){try{await api('/api/booking/staff/'+id,{active},'PATCH');await load();}catch(error){message(error.message,true);}}
async function copyLink(){if(!publicUrl)return;try{await navigator.clipboard.writeText(publicUrl);message('Booking link copied.');}catch{message(publicUrl);}}
$('#booking-setup-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{const result=await api('/api/booking/setup',{business:form.elements.business.value,slug:form.elements.slug.value||form.elements.business.value,timezone:form.elements.timezone.value});message('Your booking page is ready.');await load();}catch(error){message(error.message,true);}});
$('#booking-settings-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{await api('/api/booking/setup',{business:form.elements.business.value,slug:form.elements.slug.value,timezone:form.elements.timezone.value});message('Booking page settings saved.');await load();}catch(error){message(error.message,true);}});
$('#service-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{await api('/api/booking/services',{name:form.elements.name.value,category:form.elements.category.value,description:form.elements.description.value,duration:Number(form.elements.duration.value),price:Number(form.elements.price.value)});form.reset();form.elements.category.value='General';form.elements.duration.value=30;form.elements.price.value=0;message('Service added.');await load();}catch(error){message(error.message,true);}});
$('#staff-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{await api('/api/booking/staff',{name:form.elements.name.value,email:form.elements.email.value,role:form.elements.role.value});form.reset();form.elements.role.value='Staff';message('Team member added.');await load();}catch(error){message(error.message,true);}});
$('#hours-form').addEventListener('submit',async event=>{event.preventDefault();const staffId=$('#hours-staff').value;if(!staffId){message('Add a team member first.',true);return;}const rows=[...$('#hours-days').children],hours=[];for(let day=0;day<rows.length;day++){const [check,start,,end]=rows[day].children;if(!check.querySelector('input').checked)continue;const startMinute=toMinute(start.value),endMinute=toMinute(end.value);if(endMinute<=startMinute){message('Finish time must be after start time.',true);return;}hours.push({day,start:startMinute,end:endMinute});}try{await api('/api/booking/hours',{staff:staffId,hours});message('Working hours saved.');await load();}catch(error){message(error.message,true);}});
document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>showTab(button.dataset.tab)));
document.querySelectorAll('[data-go-tab]').forEach(button=>button.addEventListener('click',()=>showTab(button.dataset.goTab)));
$('#appointment-filter').addEventListener('change',renderAppointments);
$('#hours-staff').addEventListener('change',renderHours);
$('#booking-copy-link').addEventListener('click',copyLink);$('#booking-copy-link-secondary').addEventListener('click',copyLink);
void load();

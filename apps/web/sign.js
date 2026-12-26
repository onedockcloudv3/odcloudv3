const $=(selector,root=document)=>root.querySelector(selector);
const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
const state={view:"overview",usage:null,drafts:[],audit:[],template:"",review:null,driveFolder:null,sending:false,loading:true,loadError:"",envelopes:[],templates:[],templatesLoading:false,templateError:""};
const templates=[
 {id:"nda",name:"Non-disclosure agreement",description:"Confidentiality and information sharing",category:"Business",icon:"▤"},
 {id:"service",name:"Service agreement",description:"Scope, fees and delivery terms",category:"Business",icon:"▧"},
 {id:"employment",name:"Employment contract",description:"Offer and employment terms",category:"People",icon:"▥"},
 {id:"rental",name:"Rental agreement",description:"Tenancy and property terms",category:"Property",icon:"⌂"},
 {id:"consulting",name:"Consultancy agreement",description:"Professional services and deliverables",category:"Business",icon:"◇"},
 {id:"consent",name:"Consent form",description:"Permission and acknowledgement",category:"General",icon:"✓"}
];
const escapeHTML=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
function setView(view){state.view=view;$(".sign-tabs button").forEach(b=>b.classList.toggle("active",b.dataset.view===view));renderView();if(view==="templates")loadTemplates();}
function renderView(){
 const root=$("#sign-content");if(!root)return;
 const heading={overview:["Every signature, in one place.","Create and manage agreements with a clear, controlled signing process."],requests:["Signature requests","Track drafts, outstanding signatures and completed agreements."],templates:["Document templates","Start faster with reusable agreements and standard wording."],activity:["Audit trail","Review the events associated with your signing workspace."]}[state.view];
 let body="";
 if(state.view==="overview") body=overviewMarkup();
 if(state.view==="requests") body=requestsMarkup();
 if(state.view==="templates") body=templatesMarkup();
 if(state.view==="activity") body=auditMarkup();
 root.innerHTML='<div class="sign-view-heading"><div><h2>'+heading[0]+'</h2><p>'+heading[1]+'</p></div>'+(state.view==="templates"?'<button class="sign-primary" id="template-create">＋ Create template</button>':state.view==="requests"?'<button class="sign-primary" id="view-new-request">＋ New request</button>':'')+'</div>'+body;
 bindViewActions();
}
function overviewMarkup(){return '<div class="sign-overview-grid"><article class="sign-overview-card sign-overview-card-primary"><span class="sign-overview-icon">✍</span><div><strong>Start a new signing workflow</strong><p>Upload a PDF, add recipients, choose the signing order and review the request.</p><button class="sign-primary" id="overview-create">Create request →</button></div></article><article class="sign-overview-card"><span class="sign-overview-icon">▧</span><div><strong>Use a template</strong><p>Reuse a standard agreement and reduce repetitive setup.</p><button class="sign-secondary" data-view="templates">Explore templates</button></div></article></div><div class="sign-section-head"><div><h2>Recent requests</h2><p>Your latest signing activity.</p></div><button class="sign-secondary" data-view="requests">View all →</button></div>'+requestRows(state.envelopes.slice(0,5))+'<div class="sign-section-head"><div><h2>Workflow capabilities</h2><p>Tools for personal and business signing.</p></div></div>'+capabilityMarkup();}
function requestRows(items){if(state.loading)return '<div class="sign-empty"><strong>Loading your signature requests…</strong></div>';if(state.loadError)return '<div class="sign-empty"><strong>Could not load signature requests</strong><p>'+escapeHTML(state.loadError)+'</p><button class="sign-secondary" id="retry-sign-load">Try again</button></div>';if(!items.length)return '<div class="sign-empty"><div class="sign-empty-icon">✍</div><strong>No signature requests yet</strong><p>Create a request and it will remain available here across devices.</p><button class="sign-primary" id="list-create">Create a request</button></div>';return '<div class="sign-table-wrap"><table class="sign-table"><thead><tr><th>Document</th><th>Recipients</th><th>Progress</th><th>Updated</th><th>Status</th><th></th></tr></thead><tbody>'+items.map(d=>{const count=Number(d.recipient_count??d.recipients?.length??0),signed=Number(d.signed_count??0),status=String(d.status||"draft");return '<tr><td><strong>'+escapeHTML(d.title||d.name)+'</strong><small>'+escapeHTML(d.document_name||d.fileName||"PDF not uploaded")+'</small></td><td>'+count+'</td><td>'+signed+' / '+count+' signed</td><td>'+escapeHTML(new Date(d.updated_at||d.created_at||Date.now()).toLocaleString())+'</td><td><span class="sign-status sign-status-'+escapeHTML(status)+'">'+escapeHTML(status.replaceAll("_"," ")) +'</span></td><td><button class="sign-secondary" type="button" data-envelope="'+escapeHTML(d.id)+'">Details</button></td></tr>'}).join("")+'</tbody></table></div>';}
function requestsMarkup(){return '<div class="sign-filter-row"><label class="sign-search">⌕ <input id="request-search" placeholder="Search requests" aria-label="Search requests"></label><span class="sign-muted">Showing '+state.envelopes.length+' account request(s)</span></div><div id="filtered-requests">'+requestRows(state.envelopes)+'</div>';}
function templatesMarkup(){
 const saved=state.templates.map(t=>'<article class="sign-template sign-template-saved"><span>▤</span><strong>'+escapeHTML(t.name)+'</strong><small>'+escapeHTML(t.description||"Saved to your account")+'</small><em>'+escapeHTML(t.signing_mode)+" signing"+'</em><div class="sign-template-actions"><button class="sign-secondary" type="button" data-use-saved-template="'+escapeHTML(t.id)+'">Use</button><button class="sign-secondary" type="button" data-edit-template="'+escapeHTML(t.id)+'">Edit</button><button class="sign-secondary" type="button" data-delete-template="'+escapeHTML(t.id)+'">Delete</button></div></article>').join("");
 return (state.templatesLoading?'<p class="sign-muted">Loading saved templates…</p>':state.templateError?'<p class="sign-error" role="alert">'+escapeHTML(state.templateError)+'</p>':saved||'<p class="sign-muted">You have not saved any templates yet. Start with one of the presets below or create your own.</p>')+'<h3 class="sign-template-subheading">Starter templates</h3><div class="sign-template-grid sign-template-grid-expanded">'+templates.map(t=>'<article class="sign-template"><span>'+t.icon+'</span><strong>'+t.name+'</strong><small>'+t.description+'</small><em>'+t.category+'</em><div class="sign-template-actions"><button class="sign-secondary" type="button" data-template="'+t.id+'">Use template</button></div></article>').join("")+'</div>';
}
function auditMarkup(){if(state.loading)return '<div class="sign-empty"><strong>Loading your audit trail…</strong></div>';if(state.loadError)return '<div class="sign-empty"><strong>Could not load audit trail</strong><p>'+escapeHTML(state.loadError)+'</p><button class="sign-secondary" id="retry-sign-load">Try again</button></div>';return state.audit.length?'<div class="sign-audit-list">'+state.audit.map(a=>'<article><span class="sign-audit-dot"></span><div><strong>'+escapeHTML(a.event)+'</strong><p>'+escapeHTML(a.detail)+'</p><small>'+escapeHTML(a.at)+'</small></div></article>').join("")+'</div>':'<div class="sign-empty"><div class="sign-empty-icon">◷</div><strong>No audit events yet</strong><p>Once signing is enabled, important actions will be recorded in a tamper-evident audit trail.</p></div>';}
function capabilityMarkup(){return '<div class="sign-capability-grid">'+[
["▣","Bulk signing","Send one document to multiple recipients."],["⇢","Signing order","Choose parallel or sequential signing."],["✍","Witness signatures","Add a witness to the signing process."],["♙","Identity verification","Apply stronger signer checks where needed."],["◷","Document expiry","Set a deadline for outstanding requests."],["↻","Automatic reminders","Remind recipients before the deadline."],["▤","Completion certificate","Provide a record of the completed workflow."],["☁","OneDock Drive","Select and save documents in Drive."],["▧","Templates","Reuse approved documents and fields."],["♧","Team management","Manage roles, access and shared templates."]
].map(x=>'<article><span>'+x[0]+'</span><strong>'+x[1]+'</strong><p>'+x[2]+'</p></article>').join("")+'</div>';}
function bindViewActions(){
 $$("[data-view]",$("#sign-content")).forEach(b=>b.addEventListener("click",()=>setView(b.dataset.view)));
 $("#overview-create")?.addEventListener("click",openRequest);$("#list-create")?.addEventListener("click",openRequest);$("#view-new-request")?.addEventListener("click",openRequest);
 $("#template-create")?.addEventListener("click",()=>openTemplateEditor());
 $("[data-template]",$("#sign-content")).forEach(b=>b.addEventListener("click",()=>{const t=templates.find(x=>x.id===b.dataset.template);if(!t)return;state.template=t.id;openRequest();$("#document-name").value=t.name;$("#recipient-message").value=t.id==="nda"?"Please review and sign the attached confidentiality agreement.":t.id==="rental"?"Please review and sign the attached rental agreement.":"";}));
 $("[data-use-saved-template]",$("#sign-content")).forEach(b=>b.addEventListener("click",()=>{const t=state.templates.find(x=>x.id===b.dataset.useSavedTemplate);if(!t)return;openRequest();$("#document-name").value=t.name;$("#recipient-message").value=t.message||"";$("#signing-order").value=t.signing_mode||"parallel";}));
 $("[data-edit-template]",$("#sign-content")).forEach(b=>b.addEventListener("click",()=>{const t=state.templates.find(x=>x.id===b.dataset.editTemplate);if(t)openTemplateEditor(t);}));
 $("[data-delete-template]",$("#sign-content")).forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Delete this saved template? Existing signing requests will not be affected."))return;const response=await fetch("/api/sign/templates/"+encodeURIComponent(b.dataset.deleteTemplate),{method:"DELETE",credentials:"same-origin"});const data=await response.json();if(!response.ok){showNotice(data.error||"Could not delete template.");return;}await loadTemplates();renderView();showNotice("Template deleted.");}));
 $("#retry-sign-load")?.addEventListener("click",loadWorkspaceData);
 $("[data-envelope]",$("#sign-content")).forEach(button=>button.addEventListener("click",()=>openEnvelopeDetail(button.dataset.envelope)));
 $("#request-search")?.addEventListener("input",e=>{const q=e.target.value.toLowerCase();const items=state.envelopes.filter(d=>(d.title+" "+(d.document_name||"")+" "+d.status).toLowerCase().includes(q));$("#filtered-requests").innerHTML=requestRows(items);$("#list-create")?.addEventListener("click",openRequest);$("[data-envelope]",$("#filtered-requests")).forEach(button=>button.addEventListener("click",()=>openEnvelopeDetail(button.dataset.envelope)));});
}
async function loadTemplates(){
 state.templatesLoading=true;state.templateError="";if(state.view==="templates")renderView();
 try{const response=await fetch("/api/sign/templates",{credentials:"same-origin",cache:"no-store"}),data=await response.json();if(!response.ok)throw Error(data.error||"Could not load saved templates.");state.templates=Array.isArray(data.templates)?data.templates:[];}
 catch(error){state.templateError=error.message;state.templates=[];}
 finally{state.templatesLoading=false;if(state.view==="templates")renderView();}
}
function openTemplateEditor(template=null){
 const dialog=$("#sign-template-dialog");if(!dialog)return;
 $("#sign-template-id").value=template?.id||"";$("#sign-template-name").value=template?.name||"";$("#sign-template-description").value=template?.description||"";$("#sign-template-message").value=template?.message||"";$("#sign-template-mode").value=template?.signing_mode||"parallel";$("#sign-template-heading").textContent=template?"Edit template":"Create template";
 if(!dialog.open)dialog.showModal();
}
$("#sign-template-close")?.addEventListener("click",()=>$("#sign-template-dialog").close());
$("#sign-template-cancel")?.addEventListener("click",()=>$("#sign-template-dialog").close());
$("#sign-template-form")?.addEventListener("submit",async event=>{
 event.preventDefault();const id=$("#sign-template-id").value,name=$("#sign-template-name").value.trim(),description=$("#sign-template-description").value.trim(),message=$("#sign-template-message").value.trim(),signingMode=$("#sign-template-mode").value;
 const button=$("#sign-template-save");button.disabled=true;
 try{const response=await fetch("/api/sign/templates"+(id?"/"+encodeURIComponent(id):""),{method:id?"PATCH":"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,description,message,signingMode})}),data=await response.json();if(!response.ok)throw Error(data.error||"Could not save template.");$("#sign-template-dialog").close();await loadTemplates();setView("templates");showNotice(id?"Template updated.":"Template saved to your account.");}
 catch(error){showNotice(error.message);}
 finally{button.disabled=false;}
});
async function loadSignUsage(){
 try{
  const response=await fetch("/api/sign/usage",{credentials:"same-origin",cache:"no-store"}),data=await response.json();
  if(!response.ok)throw Error(data.error||"Could not load plan usage.");
  state.usage=data;
  const title=$("#sign-plan-title"),copy=$("#sign-plan-copy"),upgrade=$("#sign-upgrade-link");
  if(title&&copy&&upgrade){
   title.textContent=data.plan==="premium"?"OneDock Sign Premium":"OneDock Sign Free";
   copy.textContent=data.plan==="premium"?"Unlimited signature requests included.":data.remaining>0?"You have 1 free signature request this month.":"Your free signature request has been used this month. Upgrade for unlimited requests.";
   upgrade.hidden=data.plan==="premium";
  }
 }catch(error){const copy=$("#sign-plan-copy");if(copy)copy.textContent=error.message;}
}
async function loadWorkspaceData(){
 void loadSignUsage();
 state.loading=true;state.loadError="";renderView();
 try{const response=await fetch("/api/sign/envelopes",{credentials:"same-origin",cache:"no-store"});const data=await response.json();if(!response.ok)throw Error(data?.error||"Could not load your signing workspace.");state.envelopes=Array.isArray(data?.envelopes)?data.envelopes.filter(item=>item&&typeof item==="object"):[];
  const auditResults=await Promise.all(state.envelopes.slice(0,50).map(async envelope=>{try{const r=await fetch("/api/sign/envelopes/"+encodeURIComponent(envelope.id)+"/audit",{credentials:"same-origin",cache:"no-store"});const d=await r.json();return r.ok?(d.events||[]).map(event=>({...event,documentTitle:envelope.title,verified:d.verified===true})):[];}catch{return [];}}));
  state.audit=auditResults.flat().sort((a,b)=>new Date(b.occurred_at)-new Date(a.occurred_at)).map(event=>({event:event.event_type,detail:event.documentTitle+" · "+(event.verified?"Audit chain verified":"Audit chain not verified"),at:new Date(event.occurred_at).toLocaleString()}));
  const counts=state.envelopes.reduce((a,e)=>{if(e.status==="completed")a.completed++;else if(["sent","viewed","partially_signed"].includes(e.status))a.waiting++;return a;},{completed:0,waiting:0});
  $("#metric-action").textContent=String(state.envelopes.filter(e=>e.status==="draft").length);$("#metric-waiting").textContent=String(counts.waiting);$("#metric-completed").textContent=String(counts.completed);$("#metric-expiring").textContent=String(state.envelopes.filter(e=>e.expires_at&&new Date(e.expires_at)>new Date()&&new Date(e.expires_at)-Date.now()<7*86400000&&!["completed","cancelled","expired"].includes(e.status)).length);
 }catch(error){state.loadError=error.message;state.envelopes=[];state.audit=[];}finally{state.loading=false;renderView();}
}
async function editSavedDraft(envelope,recipients){
 const dialog=$("#sign-dialog");if(!dialog)return;$("#sign-form").reset();$("#document-name").value=envelope.title||"";$("#recipient-name").value=recipients[0]?.name||"";$("#recipient-email").value=recipients[0]?.email||"";$("#additional-recipients").value=recipients.slice(1).map(r=>r.email).join(", ");$("#signing-order").value=envelope.signing_mode||"parallel";$("#request-expiry").value=envelope.expires_at?new Date(envelope.expires_at).toISOString().slice(0,10):"";$("#recipient-message").value=envelope.message||"";
 state.review={name:envelope.title,fileName:envelope.document_name||"document.pdf",file:null,uploaded:!!envelope.document_name,envelopeId:envelope.id,recipientName:recipients[0]?.name||"",recipients:recipients.map(r=>r.email),order:envelope.signing_mode||"parallel",expiry:envelope.expires_at?new Date(envelope.expires_at).toISOString().slice(0,10):"",witness:false,identity:false,reminders:true,message:envelope.message||""};
 $("#document-file").required=!state.review.uploaded;$("#document-file").onchange=()=>{const file=$("#document-file").files?.[0];if(file){state.review.file=file;state.review.fileName=file.name;state.review.uploaded=false;state.review.documentReplacementPending=true;}};
 $("#send-request").onclick=()=>$("#review-request").click();if(!dialog.open)dialog.showModal();
}
async function openEnvelopeDetail(id){
 const dialog=$("#sign-detail-dialog"),host=$("#sign-detail-content");if(!dialog||!host)return;
 host.innerHTML='<p class="sign-muted">Loading request details…</p>';$("#sign-detail-cancel").hidden=true;$("#sign-detail-download").hidden=true;$("#sign-detail-export").hidden=true;$("#sign-detail-certificate").hidden=true;if(!dialog.open)dialog.showModal();
 try{
  const response=await fetch("/api/sign/envelopes/"+encodeURIComponent(id),{credentials:"same-origin",cache:"no-store"}),data=await response.json();if(!response.ok)throw Error(data.error||"Could not load this request.");
  const e=data.envelope,recipients=data.recipients||[];
  host.innerHTML='<dl class="sign-review-list"><div><dt>Document</dt><dd>'+escapeHTML(e.title)+'<small>'+escapeHTML(e.document_name||"No PDF uploaded")+'</small></dd></div><div><dt>Status</dt><dd>'+escapeHTML(e.status.replaceAll("_"," "))+'</dd></div><div><dt>Signing mode</dt><dd>'+escapeHTML(e.signing_mode)+'</dd></div><div><dt>Created</dt><dd>'+escapeHTML(new Date(e.created_at).toLocaleString())+'</dd></div><div><dt>Expiry</dt><dd>'+escapeHTML(e.expires_at?new Date(e.expires_at).toLocaleString():"No expiry")+'</dd></div></dl><h3>Recipients</h3><div class="sign-audit-list">'+recipients.map(r=>'<article><span class="sign-audit-dot"></span><div><strong>'+escapeHTML(r.name)+'</strong><p>'+escapeHTML(r.email)+' · '+escapeHTML(r.role)+' · '+escapeHTML(r.status)+'</p><small>Signing order '+escapeHTML(r.signing_order)+'</small></div></article>').join("")+'</div>';
  $("#sign-detail-cancel").hidden=["completed","cancelled","expired"].includes(e.status);
  $("#sign-detail-edit").hidden=e.status!=="draft";$("#sign-detail-delete").hidden=e.status!=="draft";
  $("#sign-detail-edit").onclick=()=>{dialog.close();editSavedDraft(e,recipients);};
  $("#sign-detail-delete").onclick=async()=>{if(!confirm("Permanently delete this saved draft and its uploaded PDF?"))return;const removed=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/draft",{method:"DELETE",credentials:"same-origin"});const body=await removed.json();if(!removed.ok){showNotice(body.error||"Could not delete draft.");return;}dialog.close();await loadWorkspaceData();showNotice("Saved draft deleted.");};
  $("#sign-detail-cancel").onclick=async()=>{if(!confirm("Cancel this signing request? Outstanding invitation links and recipient sessions will stop working."))return;const result=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/cancel",{method:"POST",credentials:"same-origin"});const body=await result.json();if(!result.ok){showNotice(body.error||"Could not cancel request.");return;}dialog.close();await loadWorkspaceData();showNotice("Signing request cancelled.");};
  $("#sign-detail-download").hidden=e.status!=="completed";$("#sign-detail-download").onclick=()=>window.location.assign("/api/sign/envelopes/"+encodeURIComponent(id)+"/signed-document");$("#sign-detail-export").hidden=false;$("#sign-detail-export").onclick=()=>window.location.assign("/api/sign/envelopes/"+encodeURIComponent(id)+"/audit/export");$("#sign-detail-certificate").hidden=e.status!=="completed";$("#sign-detail-certificate").onclick=()=>window.location.assign("/api/sign/envelopes/"+encodeURIComponent(id)+"/certificate");
 }catch(error){host.innerHTML='<p role="alert">'+escapeHTML(error.message)+'</p>';}
}
function showNotice(message){const box=$("#sign-notice-live");if(box){box.textContent=message;box.hidden=false;}else window.alert(message);}
function openRequest(){const d=$("#sign-dialog");if(d&&!d.open)d.showModal();}
$("#new-request")?.addEventListener("click",openRequest);$("#empty-create")?.addEventListener("click",openRequest);$("#drive-import")?.addEventListener("click",openDrivePicker);
$("#drive-picker-close")?.addEventListener("click",()=>$("#drive-picker")?.close());
$("#drive-search")?.addEventListener("input",()=>loadDrivePicker());
async function openDrivePicker(){state.driveFolder=null;const d=$("#drive-picker");if(d&&!d.open)d.showModal();await loadDrivePicker();}
async function loadDrivePicker(){
 const host=$("#drive-picker-content");if(!host)return;host.textContent="Loading your Drive…";
 try{
  const params=new URLSearchParams();if(state.driveFolder)params.set("folder",state.driveFolder);const q=$("#drive-search")?.value.trim();if(q)params.set("q",q);
  const [fr,filesr]=await Promise.all([fetch("/api/sign/drive-folders"+(state.driveFolder?"?folder="+encodeURIComponent(state.driveFolder):""),{credentials:"same-origin"}),fetch("/api/sign/drive-files?"+params,{credentials:"same-origin"})]);
  const folders=await fr.json(),files=await filesr.json();if(!fr.ok)throw Error(folders.error||"Could not open Drive.");if(!filesr.ok)throw Error(files.error||"Could not load Drive files.");
  const crumbs='<div class="sign-drive-breadcrumbs"><button type="button" data-root>My Drive</button>'+((folders.breadcrumbs||[]).map(x=>'<span>›</span><button type="button" data-folder="'+escapeHTML(x.id)+'">'+escapeHTML(x.name)+'</button>').join(""))+'</div>';
  const dirs=(folders.folders||[]).map(x=>'<button class="sign-drive-row" type="button" data-folder="'+escapeHTML(x.id)+'">📁 <strong>'+escapeHTML(x.name)+'</strong><small>Folder</small></button>').join("");
  const docs=(files.files||[]).map(x=>'<button class="sign-drive-row" type="button" data-file="'+escapeHTML(x.id)+'" data-name="'+escapeHTML(x.name)+'">📄 <strong>'+escapeHTML(x.name)+'</strong><small>'+escapeHTML(x.folder_name)+' · '+Math.ceil(Number(x.bytes)/1024)+' KB</small></button>').join("");
  host.innerHTML=crumbs+'<div class="sign-drive-list">'+(dirs+docs||'<p>No PDF documents found here.</p>')+'</div>';
  host.querySelector("[data-root]")?.addEventListener("click",()=>{state.driveFolder=null;loadDrivePicker();});
  host.querySelectorAll("[data-folder]").forEach(b=>b.addEventListener("click",()=>{state.driveFolder=b.dataset.folder;loadDrivePicker();}));
  host.querySelectorAll("[data-file]").forEach(b=>b.addEventListener("click",()=>importDrivePdf(b.dataset.file,b.dataset.name,b)));
 }catch(e){host.textContent=e.message;}
}
async function importDrivePdf(id,name,button){
 const status=$("#drive-picker-status");button.disabled=true;if(status)status.textContent="Importing "+name+"…";
 try{
  const response=await fetch("/api/account/drive/read-pdf?id="+encodeURIComponent(id),{credentials:"same-origin"});if(!response.ok)throw Error("Could not import this PDF from Drive.");
  const blob=await response.blob();if(blob.size<8||blob.size>25*1024*1024)throw Error("PDF must be between 8 bytes and 25 MB.");
  const file=new File([blob],name,{type:"application/pdf"}),transfer=new DataTransfer();transfer.items.add(file);$("#document-file").files=transfer.files;
  const field=$("#document-name");if(field&&!field.value.trim())field.value=name.replace(/\.pdf$/i,"");
  if(status)status.textContent="Imported "+name;$("#drive-picker").close();if(!$("#sign-dialog").open)openRequest();
 }catch(e){if(status)status.textContent=e.message;button.disabled=false;}
}
$$(".sign-tabs button").forEach(b=>b.addEventListener("click",()=>setView(b.dataset.view)));
$("#sign-form")?.addEventListener("submit",e=>e.preventDefault());
$("#review-request")?.addEventListener("click",()=>{
 if(state.review?.envelopeId){
  const r=state.review,first=$("#recipient-email").value.trim(),extra=$("#additional-recipients").value.split(/[;,\n]/).map(x=>x.trim()).filter(Boolean);
  if(!$("#document-name").value.trim()||(!r.file&&!r.uploaded)||!first){$("#sign-form").reportValidity();return;}
  if([first,...extra].some(x=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))){$("#additional-recipients").setCustomValidity("Enter valid email addresses separated by commas.");$("#additional-recipients").reportValidity();$("#additional-recipients").setCustomValidity("");return;}
  r.name=$("#document-name").value.trim();r.recipientName=$("#recipient-name").value.trim();r.recipients=[first,...extra];r.order=$("#signing-order").value;r.expiry=$("#request-expiry").value;r.message=$("#recipient-message").value.trim();
  $("#sign-review-content").innerHTML="<p>Save changes to <strong>"+escapeHTML(r.name)+"</strong> and "+r.recipients.length+" recipient(s). No invitations will be sent until you choose Send.</p>";$("#sign-review-dialog").showModal();return;
 }
 const file=$("#document-file").files?.[0],name=$("#document-name").value.trim(),recipient=$("#recipient-email").value.trim();
 if(!name||!file||!recipient){$("#sign-form").reportValidity();return;}
 const extra=$("#additional-recipients").value.split(/[;,\n]/).map(x=>x.trim()).filter(Boolean);
 const recipients=[recipient,...extra];if(recipients.some(x=>!/^\S+@\S+\.\S+$/.test(x))){$("#additional-recipients").setCustomValidity("Enter valid email addresses separated by commas.");$("#additional-recipients").reportValidity();$("#additional-recipients").setCustomValidity("");return;}
 const expiry=$("#request-expiry").value;
 state.review={name,fileName:file.name,fileSize:file.size,file,recipientName:$("#recipient-name").value.trim(),recipients,order:$("#signing-order").value,expiry,witness:$("#witness-required").checked,identity:$("#identity-check").checked,reminders:$("#reminders-enabled").checked,message:$("#recipient-message").value.trim()};
 $("#sign-review-content").innerHTML='<dl class="sign-review-list"><div><dt>Document</dt><dd>'+escapeHTML(name)+'<small>'+escapeHTML(file.name)+' · '+Math.ceil(file.size/1024)+' KB</small></dd></div><div><dt>Recipients</dt><dd>'+recipients.map(escapeHTML).join("<br>")+'</dd></div><div><dt>Signing order</dt><dd>'+ (state.review.order==="sequential"?"Sequential":"Any order")+'</dd></div><div><dt>Expiry</dt><dd>'+escapeHTML(expiry||"No expiry selected")+'</dd></div><div><dt>Options</dt><dd>'+[state.review.witness?"Witness required":null,state.review.identity?"Identity verification":null,state.review.reminders?"Automatic reminders":null].filter(Boolean).join(" · ")+'</dd></div></dl>';
 $("#sign-review-dialog").showModal();
});
$("#close-review")?.addEventListener("click",()=>$("#sign-review-dialog").close());
$("#back-to-edit")?.addEventListener("click",()=>$("#sign-review-dialog").close());
$("#review-send")?.addEventListener("click",sendSigningRequest);
$("#send-request")?.addEventListener("click",()=>$("#review-request")?.click());
async function uploadDraftDocument(envelopeId,review){
 if(!review.file)throw Error("Choose a replacement PDF before saving this draft.");
 const file=review.file;
 const response=await fetch("/api/sign/envelopes/"+encodeURIComponent(envelopeId)+"/document",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/pdf","X-OneDock-Document-Name":encodeURIComponent(file.name)},body:file});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||"Could not upload the replacement PDF.");
 if(!data.document||typeof data.document.name!=="string"||!/^[a-f0-9]{64}$/i.test(String(data.document.sha256||""))||Number(data.document.bytes)!==file.size)throw Error("The server did not confirm the replacement PDF metadata. Your existing draft document has been retained.");
 review.fileName=data.document.name;review.documentSha256=data.document.sha256;review.documentBytes=Number(data.document.bytes);review.documentPages=Number(data.document.pages)||0;review.uploaded=true;review.documentReplacementPending=false;review.file=null;
 return data.document;
}
async function sendSigningRequest(){
 if(!state.review||state.sending)return;
 const button=$("#review-send");state.sending=true;if(button)button.disabled=true;
 const notify=message=>{const live=$("#sign-notice-live");if(live){live.textContent=message;live.hidden=false;}else showNotice(message);};
 try{
  const r=state.review;
  const recipients=r.recipients.map((email,i)=>({email,name:i===0?r.recipientName:(email.split("@")[0].replace(/[._-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase())||"Recipient"),role:"signer",order:i+1}));
  notify("Creating your secure signing request…");
  let id=r.envelopeId;
  if(!id){
   const created=await fetch("/api/sign/envelopes",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:r.name,message:r.message,signingMode:r.order,expiresAt:r.expiry?new Date(r.expiry+"T23:59:59Z").toISOString():null,recipients})});
   const data=await created.json();if(!created.ok)throw Error(data.error||"Could not create the signing request.");
   id=data.envelope.id;r.envelopeId=id;
  }else{
   const updated=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/draft",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:r.name,message:r.message,signingMode:r.order,expiresAt:r.expiry?new Date(r.expiry+"T23:59:59Z").toISOString():null,recipients})});
   const updateData=await updated.json();if(!updated.ok)throw Error(updateData.error||"Could not update the draft before sending.");
  }
  if(r.file&&!r.uploaded){notify("Uploading your PDF securely…");await uploadDraftDocument(id,r);}else if(!r.uploaded){throw Error("Choose a PDF before sending this signing request.");}
  if(!r.prepared){
   notify("Preparing the signing workflow…");
   const prepared=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/prepare",{method:"POST",credentials:"same-origin"});
   const preparedData=await prepared.json();if(!prepared.ok)throw Error(preparedData.error||"Could not prepare the signing request.");
   r.prepared=true;
  }
  notify("Sending invitation emails…");
  const sent=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/send",{method:"POST",credentials:"same-origin"});
  const sentData=await sent.json();if(!sent.ok)throw Error(sentData.error||"Could not send invitation emails.");
  if(sentData.failed)throw Error(sentData.sent+" invitation(s) sent; "+sentData.failed+" failed. Check the request audit trail.");
  $("#sign-review-dialog").close();$("#sign-dialog").close();state.review=null;await loadWorkspaceData();setView("requests");
  notify("Signing request sent. "+sentData.sent+" invitation email(s) accepted by OneDock’s email provider.");
 }catch(error){notify(error.message);}
 finally{state.sending=false;if(button)button.disabled=false;}
}
$("#save-draft-preview")?.addEventListener("click",saveDraftPreview);
$("#sign-dialog")?.addEventListener("close",()=>{if($("#sign-form"))$("#sign-form").reset();});
$("#sign-review-dialog")?.addEventListener("close",()=>{});
async function saveDraftPreview(){
 if(!state.review||state.sending)return;const button=$("#save-draft-preview");state.sending=true;if(button)button.disabled=true;
 const notify=message=>{const live=$("#sign-notice-live");if(live){live.textContent=message;live.hidden=false;}else showNotice(message);};
 try{const r=state.review,recipients=r.recipients.map((email,i)=>({email,name:i===0?r.recipientName:(email.split("@")[0].replace(/[._-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase())||"Recipient"),role:"signer",order:i+1}));let id=r.envelopeId;
  if(!id){const created=await fetch("/api/sign/envelopes",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:r.name,message:r.message,signingMode:r.order,expiresAt:r.expiry?new Date(r.expiry+"T23:59:59Z").toISOString():null,recipients})});const data=await created.json();if(!created.ok)throw Error(data.error||"Could not create the draft.");id=data.envelope.id;r.envelopeId=id;}
  else{const updated=await fetch("/api/sign/envelopes/"+encodeURIComponent(id)+"/draft",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:r.name,message:r.message,signingMode:r.order,expiresAt:r.expiry?new Date(r.expiry+"T23:59:59Z").toISOString():null,recipients})});const data=await updated.json();if(!updated.ok)throw Error(data.error||"Could not update the draft.");}
  if(r.file&&!r.uploaded){notify("Replacing the saved PDF securely…");await uploadDraftDocument(id,r);}else if(!r.uploaded){throw Error("Choose a PDF before saving this draft.");}
  $("#sign-review-dialog").close();$("#sign-dialog").close();state.review=null;await loadWorkspaceData();setView("requests");notify("Draft saved to your OneDock account.");
 }catch(error){notify(error.message);}finally{state.sending=false;if(button)button.disabled=false;}
}

$("#sign-close")?.addEventListener("click",()=>$("#sign-dialog")?.close());
$("#sign-cancel")?.addEventListener("click",()=>$("#sign-dialog")?.close());
$("#sign-detail-close")?.addEventListener("click",()=>$("#sign-detail-dialog")?.close());
$("#sign-dialog")?.addEventListener("cancel",()=>{});
$("#sign-form")?.addEventListener("change",()=>{});
$(".sign-tabs button").forEach(button=>button.addEventListener("click",()=>setView(button.dataset.view)));
renderView();
const requestedEnvelope=new URLSearchParams(location.search).get("envelope");
loadWorkspaceData().then(()=>{if(requestedEnvelope){history.replaceState(null,"",location.pathname);openEnvelopeDetail(requestedEnvelope);}});
loadTemplates();

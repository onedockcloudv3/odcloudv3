(()=>{
"use strict";
const root=document.querySelector("#recipient-state");
let pdfUrl="";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const req=async(url,options={})=>{
 const res=await fetch(url,{credentials:"same-origin",cache:"no-store",...options});
 const type=res.headers.get("content-type")||"";
 if(!res.ok){const data=type.includes("json")?await res.json().catch(()=>({})):{};throw Error(data.error||"OneDock Sign could not complete this request.");}
 return type.includes("json")?res.json():res.blob();
};
function showError(message){
 root.setAttribute("aria-busy","false");
 root.innerHTML='<div class="sign-empty sign-recipient-error"><div class="sign-recipient-status-icon" aria-hidden="true">!</div><strong>Invitation unavailable</strong><p>'+esc(message)+'</p><a class="sign-secondary" href="/help">Visit OneDock Help</a></div>';
}
function canvasController(canvas){
 const ctx=canvas.getContext("2d");let drawing=false,inked=false;
 ctx.lineWidth=3.2;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#172033";
 const point=ev=>{const r=canvas.getBoundingClientRect();return{x:(ev.clientX-r.left)*canvas.width/r.width,y:(ev.clientY-r.top)*canvas.height/r.height};};
 canvas.addEventListener("pointerdown",ev=>{drawing=true;canvas.setPointerCapture(ev.pointerId);const p=point(ev);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+.1,p.y+.1);ctx.stroke();inked=true;});
 canvas.addEventListener("pointermove",ev=>{if(!drawing)return;const p=point(ev);ctx.lineTo(p.x,p.y);ctx.stroke();});
 for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,()=>{drawing=false;});
 return {hasInk:()=>inked,clear:()=>{ctx.clearRect(0,0,canvas.width,canvas.height);inked=false;},data:()=>canvas.toDataURL("image/png")};
}
function downloadBlob(blob,name){
 const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function render(){
 const session=await req("/api/sign/recipient/session"),r=session.recipient,e=session.envelope,sender=session.sender||{};
 if(!r||!e)throw Error("This invitation is incomplete or has expired.");
 if(pdfUrl)URL.revokeObjectURL(pdfUrl);
 const pdf=await req("/api/sign/recipient/document");pdfUrl=URL.createObjectURL(pdf);
 const canSign=["signer","witness","approver"].includes(r.role)&&!["signed","declined","skipped"].includes(r.status)&&e.status!=="completed";
 const roleText=r.role==="witness"?"You are signing as an independent witness. Please review the document and confirm that you witnessed the signing as requested.":r.role==="approver"?"You are the approver for this document. Review it before confirming your approval.":r.role==="cc"?"You have been copied for review. No signature is required from you.":"You are the named signer for this document.";
 const statusLabel=({sent:"Awaiting review",viewed:"Viewed",partially_signed:"Signing in progress",completed:"Completed"})[e.status]||e.status;
 root.setAttribute("aria-busy","false");
 root.innerHTML=
 '<div class="sign-recipient-meta">'+
  '<article class="sign-overview-card sign-recipient-doc-meta"><div class="sign-overview-icon" aria-hidden="true">▤</div><div><span class="sign-eyebrow">DOCUMENT TO SIGN</span><h2>'+esc(e.title)+'</h2><p>'+esc(roleText)+'</p><div class="sign-recipient-tags"><span>'+esc(statusLabel)+'</span><span>'+esc(e.signingMode)+' signing order</span><span>'+esc(r.role)+'</span></div></div></article>'+
  '<aside class="sign-overview-card sign-recipient-sender"><div><span class="sign-eyebrow">SENT BY</span><strong>'+esc(sender.name||"OneDock Sign sender")+'</strong><p>'+esc(sender.email||"")+'</p>'+(e.message?'<div class="sign-recipient-message"><span>Message from sender</span><p>'+esc(e.message)+'</p></div>':'')+'</div></aside>'+
 '</div>'+
 '<section class="sign-recipient-viewer-section"><div class="sign-section-head"><div><h2>Review the document</h2><p>Use the PDF viewer controls to move between pages and zoom in.</p></div><a class="sign-secondary" href="'+esc(pdfUrl)+'" target="_blank" rel="noopener noreferrer">Open in new tab</a></div><div class="sign-recipient-pdf-wrap"><iframe class="sign-recipient-pdf" title="Document preview: '+esc(e.title)+'" src="'+esc(pdfUrl)+'#toolbar=1&navpanes=0&view=FitH"></iframe></div></section>'+
 (r.status==="signed"?
  '<section class="sign-recipient-complete"><div class="sign-recipient-status-icon" aria-hidden="true">✓</div><div><h2>Your signing step is complete</h2><p>Your signature has been recorded. '+(e.status==="completed"?"All required recipients have signed. The completed document is ready.":"The request is waiting for the remaining recipients to sign.")+'</p>'+(e.status==="completed"?'<button class="sign-primary" id="recipient-download" type="button">Download completed signed PDF</button>':'<span class="sign-recipient-pending">Waiting for the remaining signatures</span>')+'</div></section>':
  e.status==="completed"?
   '<section class="sign-recipient-complete"><div class="sign-recipient-status-icon" aria-hidden="true">✓</div><div><h2>Signing request completed</h2><p>This document has been fully signed by all required recipients.</p><button class="sign-primary" id="recipient-download" type="button">Download completed signed PDF</button></div></section>':
  canSign?
   '<section class="sign-recipient-sign-card"><div class="sign-section-head"><div><h2>Complete your signing step</h2><p>'+esc(roleText)+'</p></div><span class="sign-recipient-step">Step '+esc(r.signingOrder)+'</span></div>'+
    '<form id="recipient-sign-form" class="sign-recipient-form">'+
     '<div class="sign-recipient-identity"><label for="recipient-typed-name">Your full name</label><input id="recipient-typed-name" name="typedName" autocomplete="name" required maxlength="120" value="'+esc(r.name)+'"><small>Enter your name exactly as shown in the invitation.</small></div>'+
     '<fieldset class="sign-recipient-method"><legend>Signature style</legend><div class="sign-recipient-method-tabs"><label><input type="radio" name="signatureMethod" value="typed" checked><span>Type signature</span></label><label><input type="radio" name="signatureMethod" value="drawn"><span>Draw signature</span></label></div><div id="typed-signature-preview" class="sign-typed-preview" aria-live="polite">'+esc(r.name)+'</div><div id="drawn-signature-panel" class="sign-drawn-panel" hidden><canvas id="recipient-signature-pad" width="640" height="180" aria-label="Draw your signature using your mouse, finger or stylus"></canvas><div class="sign-drawn-actions"><small>Draw inside the box using your finger, mouse or stylus.</small><button type="button" class="sign-secondary" id="clear-signature">Clear signature</button></div></div></fieldset>'+
     '<label class="sign-check sign-recipient-consent"><input id="recipient-consent" type="checkbox" required><span>I confirm that I have reviewed the document, understand that I am applying an electronic signature, and intend to be bound by the act of signing.</span></label>'+
     '<div class="sign-recipient-submit"><button class="sign-primary" id="recipient-submit" type="submit">Confirm and sign document</button><p id="recipient-sign-status" role="status" aria-live="polite"></p></div>'+
    '</form></section>':
   '<section class="sign-empty"><strong>This invitation is for review only</strong><p>No signature is required from this recipient. You can review the document above.</p></section>');
 const downloadButton=document.querySelector("#recipient-download");
 downloadButton?.addEventListener("click",async()=>{downloadButton.disabled=true;downloadButton.textContent="Preparing PDF…";try{const blob=await req("/api/sign/recipient/download");downloadBlob(blob,"OneDock-Signed-Document.pdf");downloadButton.textContent="Downloaded";}catch(error){downloadButton.disabled=false;downloadButton.textContent="Download completed signed PDF";const p=document.createElement("p");p.className="sign-recipient-error-text";p.textContent=error.message;downloadButton.after(p);}});
 const form=document.querySelector("#recipient-sign-form");
 if(form){
  const typed=document.querySelector("#recipient-typed-name"),typedPreview=document.querySelector("#typed-signature-preview"),drawnPanel=document.querySelector("#drawn-signature-panel"),pad=canvasController(document.querySelector("#recipient-signature-pad"));
  const method=()=>form.querySelector('input[name="signatureMethod"]:checked').value;
  typed.addEventListener("input",()=>{typedPreview.textContent=typed.value||r.name;});
  form.querySelectorAll('input[name="signatureMethod"]').forEach(input=>input.addEventListener("change",()=>{const drawn=method()==="drawn";drawnPanel.hidden=!drawn;typedPreview.hidden=drawn;}));
  document.querySelector("#clear-signature").addEventListener("click",pad.clear);
  form.addEventListener("submit",async ev=>{
   ev.preventDefault();const button=document.querySelector("#recipient-submit"),status=document.querySelector("#recipient-sign-status"),selected=method();
   if(!document.querySelector("#recipient-consent").checked){status.textContent="Please confirm your consent before signing.";return;}
   if(selected==="drawn"&&!pad.hasInk()){status.textContent="Please draw your signature before continuing.";return;}
   button.disabled=true;status.textContent="Recording your signature and creating the audit record…";
   try{
    await req("/api/sign/recipient/sign",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({typedName:typed.value,method:selected,signatureDataUrl:selected==="drawn"?pad.data():undefined,consent:true})});
    await render();
   }catch(error){status.textContent=error.message;button.disabled=false;}
  });
 }
}
async function start(){
 try{
  const token=new URLSearchParams(location.hash.slice(1)).get("token");
  if(token){await req("/api/sign/recipient/authenticate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});history.replaceState(null,"",location.pathname);}
  await render();
 }catch(error){showError(error.message);}
}
window.addEventListener("pagehide",()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);});
start();
})();
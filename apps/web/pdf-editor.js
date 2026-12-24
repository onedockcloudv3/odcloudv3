import {uploadBinary, uploadResumable} from "./upload-transfer.js?v=transfer";
import {degrees, PDFDocument, StandardFonts, rgb} from "/pdf-lib.mjs";
import {AnnotationMode, getDocument, GlobalWorkerOptions} from "/pdf-renderer.mjs";

GlobalWorkerOptions.workerSrc = "/pdf-worker.mjs";

const byId = id => document.getElementById(id);
const canvas = byId("canvas");
const fileInput = byId("file");
const openButton = byId("open");
const saveButton = byId("save");
const pageSelect = byId("page-number");
const status = byId("status");
let pdf, preview, viewport, filename;
let selectedPage = 0;
let pendingText = null;
let dirty = false;
const undoStack=[],redoStack=[];

function clearPlacement() {
  pendingText = null;
  delete canvas.dataset.placing;
  byId("cancel").hidden = true;
}

function updateControls() {
  byId("workspace").hidden = !pdf;
  saveButton.disabled = !pdf;
  if (!pdf) return;
  const count = pdf.getPageCount();
  const pages = Array.from({length: count}, (_, index) => new Option(`Page ${index + 1} of ${count}`, index));
  pageSelect.replaceChildren(...pages);
  pageSelect.value = String(selectedPage);
  byId("delete").disabled = count === 1;
  byId("earlier").disabled = selectedPage === 0;
  byId("later").disabled = selectedPage === count - 1;
}

async function run(action) {
  if (openButton.disabled) return;
  openButton.disabled = true;
  saveButton.disabled = true;
  byId("tools").disabled = true;
  clearPlacement();
  try {
    await action();
  } catch (error) {
    status.textContent = error.message || "Could not complete the PDF operation.";
  } finally {
    openButton.disabled = false;
    byId("tools").disabled = false;
    updateControls();
  }
}

async function renderPage(source = preview, index = selectedPage) {
  const page = await source.getPage(index + 1);
  const unit = page.getViewport({scale: 1});
  const scale = Math.min(1.75, 1900 / Math.max(unit.width, unit.height));
  const nextViewport = page.getViewport({scale});
  const nextCanvas = document.createElement("canvas");
  nextCanvas.width = Math.ceil(nextViewport.width);
  nextCanvas.height = Math.ceil(nextViewport.height);
  await page.render({canvas: nextCanvas, viewport: nextViewport, annotationMode: AnnotationMode.ENABLE}).promise;
  canvas.width = nextCanvas.width;
  canvas.height = nextCanvas.height;
  canvas.getContext("2d").drawImage(nextCanvas, 0, 0);
  canvas.setAttribute("aria-label", `PDF page ${index + 1} of ${source.numPages}`);
  viewport = nextViewport;
}

async function showDocument(document, bytes, index) {
  const loading = getDocument({data: bytes.slice(), isEvalSupported: false, useWasm: false, useSystemFonts: true});
  let next;
  try {
    next = await loading.promise;
    await renderPage(next, index);
  } catch (error) {
    await loading.destroy().catch(() => {});
    throw error;
  }
  if (preview) void preview.destroy().catch(() => {});
  pdf = document;
  preview = next;
  selectedPage = index;
}

async function edit(change, message) {
  const previous = await pdf.save();
  const draft = await PDFDocument.load(previous, {updateMetadata: false});
  const index = await change(draft);
  await showDocument(draft, await draft.save(), index);
  undoStack.push({bytes:previous,index:selectedPage}); if(undoStack.length>8)undoStack.shift(); redoStack.length=0;
  dirty = true; processedPDF=null;
  status.textContent = message;
}

openButton.onclick = () => {
  if (!dirty || confirm("Discard the current PDF edits?")) fileInput.click();
};
fileInput.onchange = () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  void run(async () => {
    if (file.size > 50 * 1024 * 1024) throw Error("Choose a PDF under 50 MiB.");
    status.textContent = "Opening PDF…";
    const bytes = new Uint8Array(await file.arrayBuffer());
    const document = await PDFDocument.load(bytes, {updateMetadata: false}).catch(() => {
      throw Error("This file could not be opened. Choose a valid, unencrypted PDF.");
    });
    await showDocument(document, bytes, 0);
    filename = file.name.replace(/\.pdf$/i, "");
    byId("filename").textContent = file.name;
    dirty = false; undoStack.length=redoStack.length=0; processedPDF=null;
    status.textContent = "PDF opened.";
  });
};

pageSelect.onchange = () => void run(async () => {
  const index = Number(pageSelect.value);
  await renderPage(preview, index);
  selectedPage = index;
  status.textContent = `Page ${index + 1} selected.`;
});

byId("rotate").onclick = () => void run(() => edit(draft => {
  const page = draft.getPage(selectedPage);
  page.setRotation(degrees((page.getRotation().angle + 90) % 360));
  return selectedPage;
}, "Page rotated."));

function movePage(offset) {
  void run(() => edit(draft => {
    const page = draft.getPage(selectedPage);
    const target = selectedPage + offset;
    draft.removePage(selectedPage);
    draft.insertPage(target, page);
    return target;
  }, "Page moved."));
}
byId("earlier").onclick = () => movePage(-1);
byId("later").onclick = () => movePage(1);
byId("delete").onclick = () => {
  if (!confirm(`Delete page ${selectedPage + 1} from the edited copy?`)) return;
  void run(() => edit(draft => {
    draft.removePage(selectedPage);
    return Math.min(selectedPage, draft.getPageCount() - 1);
  }, "Page deleted."));
};

byId("place").onclick = () => {
  const text = byId("text").value.trim();
  const size = byId("size").valueAsNumber;
  if (!text || !(size >= 6 && size <= 72)) {
    status.textContent = "Enter text and choose a size from 6 to 72 points.";
    return;
  }
  pendingText = {text, size};
  canvas.dataset.placing = "";
  canvas.tabIndex = 0;
  canvas.focus();
  byId("cancel").hidden = false;
  status.textContent = "Click a position on the page, or press Enter to place the text near the top left.";
};

byId("cancel").onclick = () => {
  clearPlacement();
  status.textContent = "Text placement cancelled.";
};
function placeText(viewX, viewY) {
  const {text, size} = pendingText;
  const [x, y] = viewport.convertToPdfPoint(viewX, viewY);
  void run(() => edit(draft => {
    const page = draft.getPage(selectedPage);
    try {
      page.drawText(text, {x, y, size, font: draft.embedStandardFont(StandardFonts.Helvetica), rotate: page.getRotation()});
    } catch {
      throw Error("The PDF font does not support one or more characters in this text.");
    }
    return selectedPage;
  }, "Text added."));
}
canvas.onclick = event => {
  if (!pendingText) return;
  const bounds = canvas.getBoundingClientRect();
  placeText(
    (event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height,
  );
};
canvas.onkeydown = event => {
  if (event.key === "Escape" && pendingText) byId("cancel").click();
  if (event.key === "Enter" && pendingText) {
    event.preventDefault();
    placeText(24, 24 + pendingText.size * viewport.scale);
  }
};

saveButton.onclick = () => void run(async () => {
  const url = URL.createObjectURL(new Blob([await pdf.save()], {type: "application/pdf"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename || "document"}-edited.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  status.textContent = "PDF copy prepared for download.";
});
window.addEventListener("beforeunload", event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});


 // Local PDF utilities: never upload source documents to third-party services.
const utility = document.createElement("section");
utility.className = "pdf-file-bar pdf-tool-group";

utility.innerHTML = '<strong>PDF Tools</strong><button type="button" id="pdf-merge">Merge PDFs</button><input type="file" id="pdf-merge-files" accept=".pdf,application/pdf" multiple hidden><label>Pages <input id="pdf-range" placeholder="1-3,5" size="12"></label><button type="button" id="pdf-split">Extract pages</button><button type="button" id="pdf-compress">Compress PDF</button><button type="button" id="pdf-redact">Redact area</button><label>Image quality <select id="pdf-quality"><option value="0.8">High</option><option value="0.6" selected>Balanced</option><option value="0.35">Small</option></select></label>';
byId("workspace").before(utility);
let processedPDF=null;
function downloadPDF(bytes,suffix){
 processedPDF={bytes,name:(filename||"document")+"-"+suffix+".pdf"};
 const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
 const a=document.createElement("a");a.href=url;a.download=(filename||"document")+"-"+suffix+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
byId("pdf-merge").onclick=()=>byId("pdf-merge-files").click();
byId("pdf-merge-files").onchange=()=>{const files=Array.from(byId("pdf-merge-files").files);byId("pdf-merge-files").value="";if(files.length<2){status.textContent="Choose at least two PDFs in the desired order.";return;}void run(async()=>{
 if(files.reduce((n,f)=>n+f.size,0)>100*1024*1024)throw Error("Combined input limit is 100 MiB.");
 const out=await PDFDocument.create();
 for(const file of files){const source=await PDFDocument.load(await file.arrayBuffer());for(const page of await out.copyPages(source,source.getPageIndices()))out.addPage(page);}
 downloadPDF(await out.save(),"merged");status.textContent="Merged "+files.length+" PDFs.";
});};
byId("pdf-split").onclick=()=>void run(async()=>{
 if(!pdf)throw Error("Open a PDF first.");
 const indices=[];const count=pdf.getPageCount();
 for(const part of byId("pdf-range").value.split(",")){const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!match)throw Error("Enter page ranges such as 1-3,5.");const start=Number(match[1]),end=Number(match[2]||match[1]);if(start<1||end<start||end>count)throw Error("Page range outside document.");for(let i=start;i<=end;i++)if(!indices.includes(i-1))indices.push(i-1);}
 const out=await PDFDocument.create();for(const page of await out.copyPages(pdf,indices))out.addPage(page);downloadPDF(await out.save(),"extracted");status.textContent="Extracted "+indices.length+" pages.";
});
async function rasterCopy({redaction=null,quality=.8,scale=1.5}={}){
 if(!preview)throw Error("Open a PDF first.");
 const out=await PDFDocument.create();
 for(let i=0;i<preview.numPages;i++){
 status.textContent="Processing page "+(i+1)+" of "+preview.numPages+"…";
 const page=await preview.getPage(i+1),unit=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(scale,2200/Math.max(unit.width,unit.height))});
 const surface=document.createElement("canvas");surface.width=Math.ceil(view.width);surface.height=Math.ceil(view.height);
 await page.render({canvas:surface,viewport:view,annotationMode:AnnotationMode.ENABLE}).promise;
 if(redaction&&i===redaction.page){const ctx=surface.getContext("2d");ctx.fillStyle="#000";ctx.fillRect(Math.floor(redaction.x*surface.width),Math.floor(redaction.y*surface.height),Math.ceil(redaction.w*surface.width)+2,Math.ceil(redaction.h*surface.height)+2);}
 const blob=await new Promise(resolve=>surface.toBlob(resolve,redaction?"image/png":"image/jpeg",quality));if(!blob)throw Error("Image conversion failed.");
 const bytes=await blob.arrayBuffer(),image=redaction?await out.embedPng(bytes):await out.embedJpg(bytes);
 out.addPage([unit.width,unit.height]).drawImage(image,{x:0,y:0,width:unit.width,height:unit.height});surface.width=surface.height=0;page.cleanup();
 }
 return out.save();
}
byId("pdf-compress").onclick=()=>void run(async()=>{
 if(!pdf)throw Error("Open a PDF first.");
 const original=await pdf.save();const compact=await pdf.save({useObjectStreams:true});
 if(confirm("Stronger image compression removes searchable text, forms and links. Continue with image compression?")){
 const result=await rasterCopy({quality:Number(byId("pdf-quality").value),scale:1.25});
 if(result.length>=original.length){downloadPDF(compact,"optimized");status.textContent="Image compression was not smaller; downloaded optimized PDF instead.";}else{downloadPDF(result,"compressed");status.textContent="Compressed to "+Math.round(result.length/1024)+" KiB (image-only PDF).";}
 }else{downloadPDF(compact,"optimized");status.textContent="Optimized PDF downloaded.";}
});
let redactStart=null,redactMode=false;
byId("pdf-redact").onclick=()=>{if(!pdf){status.textContent="Open a PDF first.";return;}clearPlacement();redactMode=true;canvas.style.cursor="crosshair";status.textContent="Drag a rectangle over sensitive content on this page. A new image-only PDF will be created.";};
function normalizedPoint(e){const b=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))};}
canvas.addEventListener("pointerdown",e=>{if(!redactMode)return;e.preventDefault();redactStart=normalizedPoint(e);canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener("pointercancel",()=>{redactStart=null;redactMode=false;canvas.style.cursor="";});
canvas.addEventListener("pointerup",e=>{if(!redactMode||!redactStart)return;const end=normalizedPoint(e),start=redactStart;redactStart=null;redactMode=false;canvas.style.cursor="";const area={page:selectedPage,x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(start.x-end.x),h:Math.abs(start.y-end.y)};if(area.w<.005||area.h<.005){status.textContent="Select a larger area.";return;}if(!confirm("Permanently redact this rectangle in a new image-only PDF? Review the result before sharing."))return;void run(async()=>{downloadPDF(await rasterCopy({redaction:area,scale:2}),"redacted");status.textContent="Redacted copy downloaded. Check every page before sharing.";});});

const driveSave=document.createElement("button");driveSave.type="button";driveSave.textContent="Save to Drive";utility.append(driveSave);
const driveOpen=document.createElement("a");driveOpen.href="/drive";driveOpen.textContent="Choose from Drive";utility.append(driveOpen);
const sourceId=new URLSearchParams(location.search).get("source");
const sourceFolder=new URLSearchParams(location.search).get("folder");
if(sourceId)void run(async()=>{
 status.textContent="Opening from Drive…";
 const response=await fetch("/api/account/drive/read-pdf?"+new URLSearchParams({id:sourceId}),{credentials:"same-origin",redirect:"error"});
 if(!response.ok)throw Error("Unable to open this Drive file.");
 const blob=await response.blob();if(blob.size>50*1024*1024)throw Error("PDF exceeds 50 MiB.");
 const bytes=new Uint8Array(await blob.arrayBuffer());const doc=await PDFDocument.load(bytes,{updateMetadata:false});
 await showDocument(doc,bytes,0);filename=(new URLSearchParams(location.search).get("name")||"drive-document").replace(/\.pdf$/i,"");byId("filename").textContent=filename+".pdf";status.textContent="Opened from Drive.";
});
driveSave.onclick=()=>void run(async()=>{
 if(!pdf&&!processedPDF)throw Error("Open or process a PDF first.");
 const useProcessed=processedPDF&&(!pdf||confirm("Save the last processed PDF? Cancel to save the current editor document."));
 const item=useProcessed?processedPDF:{bytes:await pdf.save(),name:(filename||"document")+"-edited.pdf"};
 const file=new File([item.bytes],item.name,{type:"application/pdf"}),id=crypto.randomUUID(),query=new URLSearchParams({upload:id});
 if(sourceFolder)query.set("folder",sourceFolder);
 const progress=(loaded,total)=>{status.textContent="Saving to Drive… "+(total?Math.round(loaded/total*100):0)+"%";};
 if(file.size>8*1024*1024)await uploadResumable(file,id,sourceFolder||null,progress);
 else await uploadBinary("/api/account/drive/upload?"+query,file,{"Content-Type":"application/octet-stream","X-Zunko-File-Name":encodeURIComponent(file.name)},{progress});
 status.textContent="Saved "+file.name+" to Drive.";
});

const advanced=document.createElement("section");
advanced.className="pdf-file-bar pdf-tool-group";
advanced.innerHTML='<strong>Advanced editing</strong><button id="edit-existing" type="button">Edit existing text (visual)</button><button id="pdf-undo" type="button">Undo</button><button id="pdf-redo" type="button">Redo</button><button id="pdf-form" type="button">Fill form</button><button id="pdf-image" type="button">Insert image</button><input id="pdf-image-file" type="file" accept="image/png,image/jpeg" hidden><button id="pdf-find" type="button">Find text</button><button id="pdf-export-text" type="button">Export text</button>';
utility.after(advanced);
async function historyStep(from,to){
 if(!pdf||!from.length)throw Error("No more editing history.");
 const item=from[from.length-1],current={bytes:await pdf.save(),index:selectedPage};
 const doc=await PDFDocument.load(item.bytes);await showDocument(doc,item.bytes,Math.min(item.index,doc.getPageCount()-1));from.pop();to.push(current);dirty=true;processedPDF=null;status.textContent="History restored.";
}
byId("pdf-undo").onclick=()=>void run(()=>historyStep(undoStack,redoStack));
byId("pdf-redo").onclick=()=>void run(()=>historyStep(redoStack,undoStack));
const editor=document.createElement("dialog");
editor.innerHTML='<form method="dialog"><h2>Edit text block</h2><p>Visual replacement on a white background. Original text remains in the PDF; do not use for confidential redaction.</p><label>Replacement <textarea id="replace-text" rows="3"></textarea></label><label>Font <select id="replace-font"><option value="Helvetica">Sans serif</option><option value="Times-Roman">Serif</option><option value="Courier">Monospace</option><option value="Helvetica-Bold">Bold sans serif</option></select></label><label>Size <input id="replace-size" type="number" min="4" max="144"></label><label>Colour <input id="replace-color" type="color" value="#000000"></label><label>Horizontal offset (pt) <input id="replace-x" type="number" value="0"></label><label>Vertical offset (pt) <input id="replace-y" type="number" value="0"></label><div><button value="cancel">Cancel</button><button value="apply">Apply replacement</button></div></form>';
document.body.append(editor);
let textMode=false,chosen=null;
byId("edit-existing").onclick=()=>{if(!pdf){status.textContent="Open a PDF first.";return;}clearPlacement();textMode=true;canvas.style.cursor="text";status.textContent="Click an existing horizontal text block to edit it.";};
canvas.addEventListener("click",async e=>{
 if(!textMode||!preview)return;textMode=false;canvas.style.cursor="";
 try{
 const point=normalizedPoint(e),page=await preview.getPage(selectedPage+1),content=await page.getTextContent();
 const [x,y]=viewport.convertToPdfPoint(point.x*canvas.width,point.y*canvas.height);
 if(pdf.getPage(selectedPage).getRotation().angle%360!==0)throw Error("Visual text editing currently supports unrotated pages.");
 const item=content.items.filter(t=>t.str&&t.transform&&Math.abs(t.transform[1])<.01&&Math.abs(t.transform[2])<.01).find(t=>{const [,,,,a,b]=t.transform;return x>=a-2&&x<=a+t.width+2&&y>=b-t.height*.3&&y<=b+t.height;});
 if(!item)throw Error("No editable text found at this position. Scanned pages require OCR.");
 chosen={item,page:selectedPage};byId("replace-text").value=item.str;byId("replace-size").value=Math.max(4,Math.min(144,Math.abs(item.transform[3])));byId("replace-x").value=byId("replace-y").value=0;editor.showModal();
 }catch(err){status.textContent=err.message;}
});
editor.addEventListener("close",()=>{
 if(editor.returnValue!=="apply"||!chosen)return;
 const {item,page:index}=chosen;chosen=null;
 const replacement=byId("replace-text").value,size=Number(byId("replace-size").value),font=byId("replace-font").value,hex=byId("replace-color").value;
 const dx=Number(byId("replace-x").value),dy=Number(byId("replace-y").value);
 void run(()=>edit(async draft=>{
 if(!(size>=4&&size<=144)||!Number.isFinite(dx)||!Number.isFinite(dy))throw Error("Invalid text settings.");
 const page=draft.getPage(index),[,,,,x,y]=item.transform,h=Math.max(item.height,Math.abs(item.transform[3]));
 page.drawRectangle({x:x-.5,y:y-h*.25,width:item.width+1,height:h*1.25,color:rgb(1,1,1)});
 if(replacement)page.drawText(replacement,{x:x+dx,y:y+dy,size,font:await draft.embedFont(font),color:rgb(...hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255))});
 return index;
 },"Visual text replacement applied. Original text is still recoverable."));
});
byId("pdf-form").onclick=()=>void run(async()=>{
 if(!pdf)throw Error("Open a PDF first.");
 const fields=pdf.getForm().getFields();if(!fields.length)throw Error("No interactive form fields found.");
 const dialog=document.createElement("dialog"),form=document.createElement("form");form.method="dialog";
 const entries=[];
 for(const field of fields){const label=document.createElement("label");label.textContent=field.getName();label.style.display="block";let input;
 if(typeof field.getText==="function"){input=document.createElement("input");input.value=field.getText()||"";}
 else if(typeof field.isChecked==="function"){input=document.createElement("input");input.type="checkbox";input.checked=field.isChecked();}
 else if(typeof field.getOptions==="function"){input=document.createElement("select");for(const option of field.getOptions())input.add(new Option(option,option));input.value=field.getSelected()?.[0]||"";}
 else continue;label.append(input);form.append(label);entries.push({name:field.getName(),input});}
 if(!entries.length)throw Error("No supported text, checkbox or choice fields.");
 for(const value of ["cancel","apply"]){const b=document.createElement("button");b.value=value;b.textContent=value==="apply"?"Save form":"Cancel";form.append(b);}
 dialog.append(form);document.body.append(dialog);dialog.showModal();
 dialog.addEventListener("close",()=>{if(dialog.returnValue==="apply")void run(()=>edit(draft=>{for(const {name,input} of entries){const field=draft.getForm().getField(name);if(input.type==="checkbox"){if(input.checked)field.check();else field.uncheck();}else if(typeof field.setText==="function")field.setText(input.value);else field.select(input.value);}return selectedPage;},"Form updated."));dialog.remove();});
});
byId("pdf-image").onclick=()=>{if(pdf)byId("pdf-image-file").click();else status.textContent="Open a PDF first.";};
byId("pdf-image-file").onchange=()=>{const file=byId("pdf-image-file").files[0];byId("pdf-image-file").value="";if(!file)return;void run(()=>edit(async draft=>{if(file.size>15*1024*1024)throw Error("Image exceeds 15 MiB.");const bytes=await file.arrayBuffer(),image=file.type==="image/png"?await draft.embedPng(bytes):await draft.embedJpg(bytes),page=draft.getPage(selectedPage),scale=Math.min(1,page.getWidth()*.5/image.width,page.getHeight()*.5/image.height);page.drawImage(image,{x:24,y:24,width:image.width*scale,height:image.height*scale});return selectedPage;},"Image inserted at bottom left."));};
byId("pdf-find").onclick=()=>{const query=prompt("Find text in PDF");if(!query)return;void run(async()=>{if(!preview)throw Error("Open a PDF first.");for(let i=0;i<preview.numPages;i++){const p=await preview.getPage(i+1),c=await p.getTextContent();if(c.items.map(t=>t.str||"").join(" ").toLowerCase().includes(query.toLowerCase())){await renderPage(preview,i);selectedPage=i;status.textContent="Text found on page "+(i+1);return;}}status.textContent="No matching text found.";});};
byId("pdf-export-text").onclick=()=>void run(async()=>{if(!preview)throw Error("Open a PDF first.");const pages=[];for(let i=1;i<=preview.numPages;i++){const p=await preview.getPage(i),c=await p.getTextContent();pages.push(c.items.map(t=>(t.str||"")+(t.hasEOL?"\n":" ")).join(""));}const url=URL.createObjectURL(new Blob([pages.join("\n\n")],{type:"text/plain"}));const a=document.createElement("a");a.href=url;a.download=(filename||"document")+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent="Extracted text downloaded for Writer import.";});

const extraTools=document.createElement("section");extraTools.className="pdf-file-bar pdf-tool-group";
extraTools.innerHTML='<strong>Markup and signing</strong><button id="mark-highlight" type="button">Highlight text</button><button id="mark-underline" type="button">Underline text</button><button id="sign-visible" type="button">Add visible signature</button><button id="replace-all" type="button">Find &amp; replace visually</button><button id="flatten-replace" type="button">Replace text permanently (flatten)</button>';
advanced.after(extraTools);
let markupMode=null;
for(const mode of ["highlight","underline"])byId("mark-"+mode).onclick=()=>{if(!pdf){status.textContent="Open a PDF first.";return;}clearPlacement();textMode=false;redactMode=false;markupMode=mode;canvas.style.cursor="text";status.textContent="Click the text block to "+mode+".";};
async function horizontalTextAt(event){
 const p=normalizedPoint(event),[x,y]=viewport.convertToPdfPoint(p.x*canvas.width,p.y*canvas.height),page=await preview.getPage(selectedPage+1),content=await page.getTextContent();
 if(pdf.getPage(selectedPage).getRotation().angle%360!==0)throw Error("This operation supports unrotated pages.");
 const item=content.items.find(t=>t.str&&t.transform&&Math.abs(t.transform[1])<.01&&Math.abs(t.transform[2])<.01&&x>=t.transform[4]-2&&x<=t.transform[4]+t.width+2&&y>=t.transform[5]-t.height*.3&&y<=t.transform[5]+t.height);
 if(!item)throw Error("No text block selected.");return item;
}
canvas.addEventListener("click",event=>{
 if(!markupMode)return;const mode=markupMode;markupMode=null;canvas.style.cursor="";
 void run(async()=>{const item=await horizontalTextAt(event);await edit(draft=>{const page=draft.getPage(selectedPage),[,,,,x,y]=item.transform;if(mode==="highlight")page.drawRectangle({x,y:y-item.height*.15,width:item.width,height:item.height,color:rgb(1,.88,0),opacity:.28});else page.drawLine({start:{x,y:y-1.5},end:{x:x+item.width,y:y-1.5},thickness:1,color:rgb(.1,.35,.8)});return selectedPage;},"Text "+(mode==="highlight"?"highlighted.":"underlined."));});
});
byId("sign-visible").onclick=()=>{if(!pdf){status.textContent="Open a PDF first.";return;}const name=prompt("Type your name for a visible signature (not a cryptographic digital signature).");if(!name?.trim())return;void run(()=>edit(async draft=>{const page=draft.getPage(selectedPage),font=await draft.embedFont(StandardFonts.TimesRomanItalic);page.drawText(name.trim().slice(0,100),{x:30,y:40,size:20,font,color:rgb(.08,.16,.35)});return selectedPage;},"Visible signature added at bottom left. No digital certificate applied."));};
byId("replace-all").onclick=()=>{
 if(!pdf){status.textContent="Open a PDF first.";return;}
 const query=prompt("Find exact text within horizontal text blocks");if(!query)return;const replacement=prompt("Replace with (visual only; original remains recoverable)");if(replacement===null)return;
 void run(async()=>{const matches=[];for(let i=0;i<preview.numPages;i++){if(pdf.getPage(i).getRotation().angle%360!==0)continue;const page=await preview.getPage(i+1),content=await page.getTextContent();for(const item of content.items){if(item.str?.includes(query)&&item.transform&&Math.abs(item.transform[1])<.01&&Math.abs(item.transform[2])<.01)matches.push({i,item});}}
 if(!matches.length)throw Error("No matching horizontal text blocks.");
 if(!confirm("Visually replace "+matches.length+" text blocks? Original text remains recoverable."))return;
 await edit(async draft=>{const font=await draft.embedFont(StandardFonts.Helvetica);for(const {i,item} of matches){const page=draft.getPage(i),[,,,,x,y]=item.transform,h=Math.max(item.height,Math.abs(item.transform[3])),value=item.str.split(query).join(replacement);page.drawRectangle({x:x-.5,y:y-h*.25,width:item.width+1,height:h*1.25,color:rgb(1,1,1)});if(value)page.drawText(value,{x,y,size:Math.max(4,Math.abs(item.transform[3])),font,color:rgb(0,0,0)});}return selectedPage;},"Visually replaced "+matches.length+" text blocks.");});
};
byId("flatten-replace").onclick=()=>void run(async()=>{
 if(!pdf)throw Error("Open a PDF first.");
 if(!confirm("Create a new image-only PDF of the current edited appearance? All original text objects, forms and links will be removed. This is not editable text preservation."))return;
 const bytes=await rasterCopy({quality:.95,scale:2});downloadPDF(bytes,"flattened");status.textContent="Flattened copy downloaded. Review before sharing; text is no longer searchable.";
});

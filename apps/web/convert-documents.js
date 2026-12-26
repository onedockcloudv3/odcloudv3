import {documentOptions,pageSelection,MAX_FILE,MAX_PIXELS,isImageFormat,outputName,formats} from "./convert-core.js";
import {pack,unpackPart} from "./office-zip.js";
import {decodeImage} from "./convert-codecs.js";
const browser=typeof WorkerGlobalScope!=="undefined", pdf=()=>browser?import("/pdf-lib.mjs"):import("pdf-lib"), dom=()=>browser?import("/convert-docs/dom.js"):import("linkedom/worker");
const xmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const blob=(data,type)=>new Blob([data],{type});
const textDecoder=new TextDecoder("utf-8",{fatal:true});
function bounded(s){if(s.length>500000)throw Error("Document text exceeds the local conversion limit.");return s;}
function tags(root,name){return [...root.querySelectorAll("*")].filter(e=>e.tagName.split(":").pop()===name);}
async function parseXml(s){if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error("XML entities are not supported.");const {DOMParser}=await dom();return new DOMParser().parseFromString(s,"text/xml");}
function rtfText(s){
 if(!/^\{\\rtf[0-9]/.test(s))throw Error("Invalid RTF.");
 const stack=[false];let out="",skipNext=false;
 for(const m of s.matchAll(/\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|[{}]|[^{}\\]+/gi)){
  const t=m[0];if(t==="{"){stack.push(stack.at(-1));continue;}if(t==="}"){if(stack.length>1)stack.pop();continue;}
  if(m[1]){const k=m[1].toLowerCase();if(["fonttbl","colortbl","stylesheet","info","pict","object","header","footer","filetbl","datastore","themedata","listtable","listoverridetable","fldinst"].includes(k)){stack[stack.length-1]=true;continue;}if(k==="bin")throw Error("Binary RTF objects are not supported.");if(stack.at(-1))continue;
   if(k==="par"||k==="line")out+="\n";if(k==="tab")out+="\t";if(k==="u"){out+=String.fromCharCode(Number(m[2])&65535);skipNext=true;}continue;}
  if(m[4]==="*"){stack[stack.length-1]=true;continue;}if(stack.at(-1))continue;
  let v=m[3]?new TextDecoder("windows-1252").decode(Uint8Array.of(parseInt(m[3],16))):m[4]?("{}\\".includes(m[4])?m[4]:m[4]==="~"?" ":""):t.replace(/[\r\n]/g,"");
  if(skipNext&&v){v=v.slice(1);skipNext=false;}out+=v;
 }
 return bounded(out.trim());
}
// Explicit safe inline Markdown subset; raw markup is escaped and URLs remain text.
function markdownHtml(raw){
 const inline=s=>xmlEscape(s).replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/\*([^*]+)\*/g,"<em>$1</em>").replace(/`([^`]+)`/g,"<code>$1</code>");
 return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Converted document</title><body>'+raw.split(/\r?\n/).map(line=>{const h=line.match(/^(#{1,6})\s+(.+)$/);if(h)return "<h"+h[1].length+">"+inline(h[2])+"</h"+h[1].length+">";return line?"<p>"+inline(line)+"</p>":"";}).join("")+"</body></html>";
}
async function htmlMarkdown(raw){
 const {DOMParser}=await dom(),d=new DOMParser().parseFromString(raw,"text/html");
 for(const el of d.querySelectorAll("script,style,iframe,object,embed,template,noscript,head"))el.remove();
 const walk=n=>{if(n.nodeType===3)return n.textContent.replace(/[\\*_`#\[\]]/g,"\\$&");if(![1,9].includes(n.nodeType))return "";const v=[...n.childNodes].map(walk).join(""),tag=n.nodeName.toUpperCase();if(/^H[1-6]$/.test(tag))return "#".repeat(Number(tag[1]))+" "+v+"\n\n";if(["STRONG","B"].includes(tag))return "**"+v+"**";if(["EM","I"].includes(tag))return "*"+v+"*";if(tag==="LI")return "- "+v+"\n";if(tag==="BR")return "\n";return v+(/^(P|DIV|SECTION|ARTICLE|UL|OL|PRE|TR)$/.test(tag)?"\n\n":"");};
 return bounded(walk(d.documentElement||d).trim());
}
export async function readDocument(file,source){
 if(["txt","md","html","rtf"].includes(source)){
  const raw=bounded(textDecoder.decode(await file.arrayBuffer()));
  if(source==="rtf")return [rtfText(raw)];
  if(source==="html"){const {DOMParser}=await dom();const d=new DOMParser().parseFromString(raw,"text/html");for(const el of d.querySelectorAll("script,style,iframe,object,embed,template,noscript,head"))el.remove();const walk=n=>n.nodeType===3?n.textContent:n.nodeType===1||n.nodeType===9?[...n.childNodes].map(walk).join("")+(/^(P|DIV|H[1-6]|LI|BR|TR|SECTION|ARTICLE|PRE)$/i.test(n.nodeName)?"\n":/^(TD|TH)$/i.test(n.nodeName)?"\t":""):"";return [bounded(walk(d.documentElement||d).trim())];}
  if(source==="md")return [raw.replace(/^\s{0,3}#{1,6}\s+/gm,"").replace(/!?\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/(\*\*|__)(.*?)\1/g,"$2").replace(/^```.*$/gm,"")];
  return [raw];
 }
 const bytes=await file.arrayBuffer();
 if(source==="docx"){const d=await parseXml(await unpackPart(bytes,"word/document.xml"));return [bounded(tags(d,"p").map(p=>tags(p,"t").map(t=>t.textContent).join("")).join("\n"))];}
 if(source==="odt"){if(await unpackPart(bytes,"mimetype")!=="application/vnd.oasis.opendocument.text")throw Error("Not an ODT document.");const d=await parseXml(await unpackPart(bytes,"content.xml"));return [bounded([...d.querySelectorAll("*")].filter(e=>["text:p","text:h"].includes(e.tagName)).map(e=>e.textContent).join("\n"))];}
 if(source==="pptx"){
  const d=await parseXml(await unpackPart(bytes,"ppt/presentation.xml")),r=await parseXml(await unpackPart(bytes,"ppt/_rels/presentation.xml.rels")), rel=new Map(tags(r,"Relationship").filter(e=>e.getAttribute("Type")?.endsWith("/slide")&&e.getAttribute("TargetMode")!=="External").map(e=>[e.getAttribute("Id"),e.getAttribute("Target")]));
  const ids=tags(d,"sldId");if(!ids.length||ids.length>100)throw Error("Presentation must contain 1–100 slides.");const out=[];
  for(const id of ids){const path=rel.get(id.getAttribute("r:id"));if(!path||!/^\/?(?:ppt\/)?slides\/slide\d+\.xml$/.test(path))throw Error("Unsupported slide relationship.");const slide=await parseXml(await unpackPart(bytes,"ppt/"+path.replace(/^\/?(?:ppt\/)?/,"")));out.push(bounded(tags(slide,"p").map(p=>tags(p,"t").map(t=>t.textContent).join("")).join("\n")));}bounded(out.join("\n"));return out;
 }
 throw Error("Unsupported document.");
}
const prefix='<?xml version="1.0" encoding="UTF-8"?>';
export function makeEditable(text,target){
 const lines=bounded(text).split(/\r?\n/),esc=xmlEscape;
 if(target==="txt"||target==="md")return blob(text,formats[target]);
 if(target==="html")return blob('<!doctype html><html lang="en"><meta charset="utf-8"><title>Converted document</title><body>'+lines.map(l=>"<p>"+esc(l)+"</p>").join("")+"</body></html>",formats.html);
 if(target==="rtf"){const rtf=v=>Array.from(v).map(c=>[...c].length===1&&c.length===1&&c.charCodeAt(0)<128?c.replace(/[{}\\]/g,"\\$&"):c.split("").map(x=>"\\u"+((x.charCodeAt(0)<<16)>>16)+"?").join("")).join("");return blob("{\\rtf1\\ansi\\uc1 "+lines.map(rtf).join("\\par\n")+"}",formats.rtf);}
 if(target==="docx")return blob(pack({"[Content_Types].xml":prefix+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',"_rels/.rels":prefix+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',"word/document.xml":prefix+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(l=>'<w:p><w:r><w:t xml:space="preserve">'+esc(l)+'</w:t></w:r></w:p>').join("")+'<w:sectPr/></w:body></w:document>'}),formats.docx);
 if(target==="odt")return blob(pack({"mimetype":formats.odt,"content.xml":prefix+'<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:text>'+lines.map(l=>"<text:p>"+esc(l)+"</text:p>").join("")+"</office:text></office:body></office:document-content>","META-INF/manifest.xml":prefix+'<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="'+formats.odt+'"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>'}),formats.odt);
 throw Error("Unsupported editable output.");
}
async function textPdf(sections){
 const {PDFDocument,StandardFonts}=await pdf(),d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica);
 for(const section of sections){let page=d.addPage([595,842]),y=790;
  for(const line of section.split(/\r?\n/)){let current="";const draw=()=>{if(y<48){if(d.getPageCount()>=100)throw Error("Output exceeds 100 pages.");page=d.addPage([595,842]);y=790;}page.drawText(current,{x:44,y,size:11,font});y-=15;current="";};
   for(const c of line.replace(/\t/g,"    ")){try{font.encodeText(c);}catch{throw Error("This PDF text engine cannot preserve some characters. Choose DOCX or HTML instead.");}if(font.widthOfTextAtSize(current+c,11)>507)draw();current+=c;}draw();
  }
 }return d.save();
}
async function loadPdf(file){const {PDFDocument}=await pdf();const d=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});pageSelection("",d.getPageCount());return d;}
export async function mergePdfs(files){
 if(files.length<2||files.length>10||files.some(f=>f.size>MAX_FILE)||files.reduce((n,f)=>n+f.size,0)>100*1024*1024)throw Error("Select 2–10 PDFs within the size limits.");
 const {PDFDocument}=await pdf(),out=await PDFDocument.create();for(const file of files){const d=await loadPdf(file);if(out.getPageCount()+d.getPageCount()>100)throw Error("Combined PDF exceeds 100 pages.");for(const p of await out.copyPages(d,d.getPageIndices()))out.addPage(p);}return blob(await out.save(),formats.pdf);
}
async function renderer(file){
 const lib=await import("/pdf-renderer.mjs");lib.GlobalWorkerOptions.workerSrc="/pdf-worker.mjs";
 const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,disableFontFace:true,useSystemFonts:false,standardFontDataUrl:"/convert-docs/fonts/",cMapUrl:"/convert-docs/cmaps/",cMapPacked:true,wasmUrl:"/convert-docs/wasm/",useWorkerFetch:true});return {doc:await task.promise,task};
}
async function renderPage(page,dpi){
 const viewport=page.getViewport({scale:dpi/72}),w=Math.ceil(viewport.width),h=Math.ceil(viewport.height);if(w*h>MAX_PIXELS||w>8192||h>8192)throw Error("Page is too large at this DPI. Reduce resolution.");
 const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext("2d");await page.render({canvas,canvasContext:ctx,viewport,annotationMode:0}).promise;return canvas;
}
async function ocrWorker(){
 const t=await import("/convert-docs/tesseract.js");return (t.default||t).createWorker("eng",1,{workerPath:"/convert-docs/ocr-worker.js",corePath:"/convert-docs/ocr-core.wasm.js",langPath:"/convert-docs/lang",workerBlobURL:false,cacheMethod:"none",gzip:true});
}
export async function convertDocument(file,source,target,options={},progress=()=>{}){
 const o=documentOptions(options),{PDFDocument,StandardFonts,degrees,rgb}=await pdf();
 if(isImageFormat(source)&&target==="pdf"){
  const img=await decodeImage(file,source);try{const canvas=new OffscreenCanvas(img.width,img.height);canvas.getContext("2d").drawImage(img,0,0);const d=await PDFDocument.create(),embedded=await d.embedPng(await (await canvas.convertToBlob({type:"image/png"})).arrayBuffer());const scale=Math.min(595/img.width,842/img.height,1),p=d.addPage([img.width*scale,img.height*scale]);p.drawImage(embedded,{x:0,y:0,width:img.width*scale,height:img.height*scale});return {blob:blob(await d.save(),formats.pdf)};}finally{img.close();}
 }
 if(source==="md"&&target==="html")return {blob:blob(markdownHtml(bounded(textDecoder.decode(await file.arrayBuffer()))),formats.html)};
 if(source==="html"&&target==="md")return {blob:blob(await htmlMarkdown(bounded(textDecoder.decode(await file.arrayBuffer()))),formats.md)};
 if(source!=="pdf"){const sections=await readDocument(file,source);return {blob:target==="pdf"?blob(await textPdf(sections),formats.pdf):makeEditable(sections.join("\n\n"),target)};}
 const input=await loadPdf(file),indices=pageSelection(o.pages,input.getPageCount());
 if(target==="pdf-split"){const entries={};let total=0;for(const i of indices){const d=await PDFDocument.create();d.addPage((await d.copyPages(input,[i]))[0]);const bytes=await d.save();total+=bytes.length;if(total>MAX_FILE)throw Error("Split output exceeds 50 MiB.");entries["page-"+(i+1)+".pdf"]=bytes;progress(15+80*Object.keys(entries).length/indices.length);}return {blob:blob(pack(entries),"application/zip"),filename:outputName(file.name,"pdf-split")};}
 if(target==="pdf"&&o.compression!=="raster"){
  const d=await PDFDocument.create(),font=o.watermark?await d.embedFont(StandardFonts.Helvetica):null;for(const p of await d.copyPages(input,indices)){d.addPage(p);p.setRotation(degrees((p.getRotation().angle+o.rotation)%360));if(font)p.drawText(o.watermark,{x:20,y:Math.max(20,p.getHeight()/2),size:Math.min(30,(p.getWidth()-40)/Math.max(1,font.widthOfTextAtSize(o.watermark,1))),font,color:rgb(.5,.5,.5),opacity:.35});}return {blob:blob(await d.save({useObjectStreams:true}),formats.pdf)};
 }
 const {doc,task}=await renderer(file);let ocr=null;try{
  const entries={},lines=[],out=target==="pdf"?await PDFDocument.create():null;let total=0;
  if(o.ocr&&indices.length>20&&["txt","docx"].includes(target))throw Error("OCR supports up to 20 selected pages.");
  for(const [n,i] of indices.entries()){const page=await doc.getPage(i+1);try{
   if(target==="txt"||target==="docx"){const content=await page.getTextContent();let t=content.items.map(x=>x.str===undefined?"":x.str+(x.hasEOL?"\n":" ")).join("").trim();if(!t&&o.ocr){ocr??=await ocrWorker();const canvas=await renderPage(page,144);const png=await canvas.convertToBlob({type:"image/png"});t=(await ocr.recognize(new Uint8Array(await png.arrayBuffer()))).data.text;}lines.push(t);}
   else{const canvas=await renderPage(page,o.dpi),image=await canvas.convertToBlob({type:target==="png"?"image/png":"image/jpeg",quality:.75}),bytes=new Uint8Array(await image.arrayBuffer());total+=bytes.length;if(total>MAX_FILE)throw Error("Output exceeds 50 MiB. Reduce DPI or select fewer pages.");if(out){const embedded=await out.embedJpg(bytes),v=page.getViewport({scale:1}),p=out.addPage([v.width,v.height]);p.drawImage(embedded,{x:0,y:0,width:v.width,height:v.height});p.setRotation(degrees(o.rotation));if(o.watermark){const f=await out.embedFont(StandardFonts.Helvetica);p.drawText(o.watermark,{x:20,y:v.height/2,size:20,font:f,opacity:.4});}}else entries["page-"+(i+1)+"."+target]=bytes;}
   }finally{page.cleanup();}progress(15+80*(n+1)/indices.length);
  }
  if(out)return {blob:blob(await out.save(),formats.pdf)};
  if(target==="txt"||target==="docx"){const t=lines.join("\n\n");if(!t.trim())throw Error("No selectable text found. Enable OCR for scanned pages.");return {blob:makeEditable(t,target)};}
  return {blob:blob(pack(entries),"application/zip"),filename:outputName(file.name,"pdf-split")};
 }finally{await ocr?.terminate();await task.destroy();}
}

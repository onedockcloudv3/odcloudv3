import {archiveOutputs,isArchiveSource,formats,MAX_FILE,MAX_BATCH,outputName,detectFormat} from "./convert-core.js";
export const MAX_ENTRIES=500,MAX_EXPANDED=MAX_FILE,ARCHIVE_PAGE_SIZE=12;
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const inWorker=typeof WorkerGlobalScope!=="undefined";
const MAX_PASSWORD=128;
export function archiveOptions(o={}){
 const level=Number(o.level??6),password=String(o.password??""),outputPassword=String(o.outputPassword??"");
 if(![0,1,6,9].includes(level)||password.length>MAX_PASSWORD||outputPassword.length>MAX_PASSWORD)throw Error("Invalid archive compression or password settings.");
 return {level,password,outputPassword};
}
export function safePath(raw){
 if(typeof raw!=="string"||!raw||raw.length>1024||/[\\\u0000-\u001f\u007f:<>"|?*]/.test(raw)||raw.startsWith("/"))throw Error("Unsafe archive path.");
 const name=raw.replace(/^\.\//,"").replace(/\/$/,""),parts=name.split("/");
 if(!name||parts.some(s=>!s||s==="."||s===".."||/[. ]$/.test(s)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)||["__proto__","prototype","constructor"].includes(s.toLowerCase())))throw Error("Unsafe archive path.");
 if(enc.encode(name).length>240)throw Error("Archive path exceeds 240 UTF-8 bytes.");
 return name;
}
function validateEntries(entries){
 if(entries.length>MAX_ENTRIES)throw Error("Archive exceeds 500 entries.");
 let total=0;const names=new Set();
 for(const x of entries){x.name=safePath(x.name);const key=x.name.normalize("NFC").toLowerCase();if(names.has(key))throw Error("Duplicate archive paths are not supported.");names.add(key);
 if(!Number.isSafeInteger(x.size)||x.size<0||x.size>MAX_EXPANDED)throw Error("Invalid or oversized archive entry.");
 total+=x.size;if(total>MAX_EXPANDED)throw Error("Expanded archive exceeds 50 MiB.");
 }
 // Detect a regular file also used as a directory (case-insensitive).
 for(const x of entries){const parts=x.name.normalize("NFC").toLowerCase().split("/");for(let i=1;i<parts.length;i++)if(names.has(parts.slice(0,i).join("/")))throw Error("Conflicting archive paths.");}
 return entries;
}
function selected(entries,selection){
 if(selection===undefined||selection===null)return entries;
 if(!Array.isArray(selection)||selection.length>MAX_ENTRIES||selection.some(n=>typeof n!=="string"))throw Error("Invalid archive selection.");
 const set=new Set(selection),out=entries.filter(e=>set.has(e.name));if(!out.length||out.length!==set.size)throw Error("Select at least one valid archive entry.");return out;
}
async function boundedStream(stream,limit=MAX_EXPANDED){
 const reader=stream.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error("Expanded archive exceeds its allowed size.");chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 return new Blob(chunks);
}
async function gzipDecode(file){return boundedStream(file.stream().pipeThrough(new DecompressionStream("gzip")));}
async function gzipEncode(blob,level){
 let pako;if(inWorker){await import("/convert-codecs/pako.js");pako=globalThis.pako;}else pako=(await import("pako")).default;
 return new Blob([pako.gzip(new Uint8Array(await blob.arrayBuffer()),{level})],{type:formats.gz});
}
function cstr(b){const end=b.indexOf(0);return dec.decode(end<0?b:b.slice(0,end));}
function octal(b){const s=cstr(b).trim();if(!/^[0-7]*$/.test(s))throw Error("Invalid TAR size field.");const n=Number.parseInt(s||"0",8);if(!Number.isSafeInteger(n))throw Error("TAR size exceeds limits.");return n;}
function tarChecksum(h){let n=0;for(let i=0;i<512;i++)n+=i>=148&&i<156?32:h[i];return n;}
function paxFields(b){const out=new Map();let p=0;while(p<b.length){const end=b.indexOf(32,p);if(end<0||end-p>8)throw Error("Invalid PAX header.");const digits=dec.decode(b.slice(p,end));if(!/^\d+$/.test(digits))throw Error("Invalid PAX header.");const n=Number(digits);if(n<=end-p+2||p+n>b.length||b[p+n-1]!==10)throw Error("Invalid PAX record.");const line=dec.decode(b.slice(end+1,p+n-1)),at=line.indexOf("=");if(at<1)throw Error("Invalid PAX field.");const key=line.slice(0,at);if(/sparse|linkpath/i.test(key))throw Error("TAR links and sparse files are not supported.");out.set(key,line.slice(at+1));p+=n;}return out;}
export async function readTar(file){
 const bytes=new Uint8Array(await file.arrayBuffer()),entries=[];let p=0,count=0,pending=null,longName=null,ended=false;
 while(p+512<=bytes.length){const h=bytes.subarray(p,p+512);p+=512;if(h.every(x=>x===0)){ended=true;break;}
  if(++count>MAX_ENTRIES*2)throw Error("Too many TAR headers.");if(octal(h.subarray(148,156))!==tarChecksum(h))throw Error("TAR checksum mismatch.");
  const declared=octal(h.subarray(124,136)),type=h[156]===0?"0":String.fromCharCode(h[156]);let size=declared;
  if(pending?.has("size")&&!["x","g","L"].includes(type)){const raw=pending.get("size");if(!/^\d+$/.test(raw))throw Error("Invalid PAX size.");size=Number(raw);}
  if(!Number.isSafeInteger(size)||size<0||size>MAX_EXPANDED||p+Math.ceil(size/512)*512>bytes.length)throw Error("Truncated or oversized TAR entry.");
  const chunk=bytes.subarray(p,p+size);p+=Math.ceil(size/512)*512;
  if(type==="x"){if(size>8192)throw Error("Oversized PAX header.");pending=paxFields(chunk);continue;}
  if(type==="g"){if(size>8192)throw Error("Oversized PAX header.");const global=paxFields(chunk);if(global.has("path")||global.has("size"))throw Error("Unsupported global PAX path or size.");continue;}
  if(type==="L"){if(size>1024)throw Error("Oversized TAR path.");longName=cstr(chunk);continue;}
  const prefix=h[262]===0?cstr(h.subarray(345,500)):"",base=cstr(h.subarray(0,100)),raw=pending?.get("path")||longName||(prefix?prefix+"/"+base:base);pending=null;longName=null;
  if(type==="5"){if(raw!=="."&&raw!=="./")safePath(raw);continue;}if(type!=="0"&&type!=="7")throw Error("TAR links and special files are not supported.");
  const name=safePath(raw);entries.push({name,size,read:async()=>new Blob([chunk])});if(entries.length>MAX_ENTRIES)throw Error("Archive exceeds 500 entries.");
 }
 if(!ended||pending||longName||bytes.subarray(p).some(x=>x!==0))throw Error("Invalid TAR ending.");
 return validateEntries(entries);
}
function put(h,offset,length,value){const b=enc.encode(value);if(b.length>length)throw Error("TAR header field is too long.");h.set(b,offset);}
function tarHeader(name,size){
 const h=new Uint8Array(512);let base=name,prefix="";
 if(enc.encode(name).length>100){const parts=name.split("/");for(let i=parts.length-1;i>0;i--){const a=parts.slice(0,i).join("/"),b=parts.slice(i).join("/");if(enc.encode(a).length<=155&&enc.encode(b).length<=100){prefix=a;base=b;break;}}if(!prefix)throw Error("TAR path cannot fit in USTAR. Choose ZIP or shorten the filename.");}
 put(h,0,100,base);put(h,100,8,"0000644");put(h,108,8,"0000000");put(h,116,8,"0000000");put(h,124,12,size.toString(8).padStart(11,"0"));put(h,136,12,"00000000000");h[156]=48;put(h,257,6,"ustar");put(h,263,2,"00");put(h,345,155,prefix);put(h,148,8,tarChecksum(h).toString(8).padStart(6,"0")+"\0 ");return h;
}
async function writeTar(entries){const parts=[];let size=1024;for(const x of entries){const blob=await x.read();if(blob.size!==x.size)throw Error("Archive entry length mismatch.");const pad=(512-blob.size%512)%512;size+=512+blob.size+pad;if(size>MAX_FILE)throw Error("TAR output exceeds 50 MiB.");parts.push(tarHeader(x.name,blob.size),blob,new Uint8Array(pad));}parts.push(new Uint8Array(1024));return new Blob(parts,{type:formats.tar});}
let zipModule;
async function zipLib(){
 if(!zipModule){zipModule=inWorker?await import("/convert-archive-assets/zip.js"):await import("@zip.js/zip.js");zipModule.configure({useWebWorkers:false,useCompressionStream:false,...(inWorker?{wasmURI:"/convert-archive-assets/zip.wasm"}:{})});}return zipModule;
}
async function openZip(file,options){
 const z=await zipLib(),reader=new z.ZipReader(new z.BlobReader(file)),entries=[];let count=0;
 try{
 for await(const e of reader.getEntriesGenerator()){
  if(++count>MAX_ENTRIES)throw Error("Archive exceeds 500 entries.");
  const mode=e.unixMode??(e.externalFileAttributes>>>16),type=mode&0o170000;
  if(e.symlink||type&&![0o100000,0o040000].includes(type))throw Error("ZIP links and special files are not supported.");
  if(e.directory){if(e.filename!=="."&&e.filename!=="./")safePath(e.filename);continue;}
  entries.push({name:e.filename,size:e.uncompressedSize,encrypted:!!e.encrypted,read:async()=>{
   if(e.encrypted&&!options.password)throw Error("Enter the archive password.");let total=0;const chunks=[];
   const stream=new WritableStream({write(chunk){total+=chunk.byteLength;if(total>e.uncompressedSize||total>MAX_EXPANDED)throw Error("ZIP expansion exceeds declared size.");chunks.push(new Uint8Array(chunk));}});
   try{await e.getData(stream,{password:options.password||undefined,checkSignature:true,useWebWorkers:false});}catch{throw Error("ZIP extraction failed: incorrect password, invalid data or size limit.");}
   if(total!==e.uncompressedSize)throw Error("ZIP entry length mismatch.");return new Blob(chunks);
  }});
 }
 return {entries:validateEntries(entries),close:()=>reader.close()};
 }catch(e){await reader.close();throw e;}
}
async function writeZip(entries,o){
 const z=await zipLib(),writer=new z.ZipWriter(new z.BlobWriter(formats.zip),{useWebWorkers:false});try{
 for(const e of entries){const b=await e.read();if(b.size!==e.size)throw Error("Archive entry length mismatch.");await writer.add(e.name,new z.BlobReader(b),{level:o.level,password:o.outputPassword||undefined,encryptionStrength:3,zipCrypto:false,useWebWorkers:false,useCompressionStream:false});}
 return await writer.close();
 }catch(e){try{await writer.close();}catch{}throw e;}
}
async function libArchive(){
 const m=inWorker?await import("/convert-archive-assets/libarchive.js"):await import("libarchive.js/dist/libarchive-node.mjs");
 if(inWorker)m.Archive.init({workerUrl:"/convert-archive-assets/worker-bundle.js"});
 return m;
}
async function openSeven(file,o){
 const {Archive}=await libArchive(),reader=await Archive.open(file);
 try{
  // Read the raw worker list, not the upstream object/tree builder. Archive names
  // are untrusted and must never become JavaScript object property paths.
  if(o.password)await reader.usePassword(o.password);
  const raw=await reader.client.listFiles();if(!Array.isArray(raw)||raw.length>MAX_ENTRIES)throw Error("Archive exceeds 500 entries.");
  const entries=[];
  for(const e of raw){if(e.type==="DIR"){if(e.path!=="."&&e.path!=="./")safePath(e.path);continue;}if(e.type!=="FILE")throw Error("Archive links or special files are not supported.");
   const original=e.path;entries.push({name:original,size:e.size,read:async()=>{const result=await reader.client.extractSingleFile(original);if(!result||result.type!=="FILE"||result.path!==original||result.fileData?.byteLength!==e.size)throw Error("Archive extraction failed or entry length mismatch.");return new Blob([result.fileData]);}});
  }
  if(!entries.length)throw Error("Archive contains no readable files or needs a password.");
  return {entries:validateEntries(entries),close:()=>reader.close()};
 }catch(e){await reader.close();throw e;}
}
async function writeSeven(entries,o){
 const module=inWorker?await import("/convert-archive-assets/7zz.js"):await import("7z-wasm");
 const engine=await module.default({noInitialRun:true,print:()=>{},printErr:()=>{},...(inWorker?{locateFile:()=>"/convert-archive-assets/7zz.wasm"}:{})});
 engine.FS.mkdir("/input");
 for(const e of entries){const b=await e.read();if(b.size!==e.size)throw Error("Archive entry length mismatch.");const name="/input/"+e.name;const path=name.slice(0,name.lastIndexOf("/"));engine.FS.mkdirTree(path);engine.FS.writeFile(name,new Uint8Array(await b.arrayBuffer()));}
 engine.FS.chdir("/input");
 engine.callMain(["a","-t7z","-mx="+o.level,"-mmt=1","-ms=off","-md=8m","-spd","/out.7z",...entries.map(e=>"./"+e.name)]);
 let bytes;try{bytes=engine.FS.readFile("/out.7z");}catch{throw Error("7Z creation failed.");}
 if(!bytes.length||bytes.length>MAX_FILE||detectFormat(bytes.slice(0,512),"archive.7z")!=="7z")throw Error("7Z creation failed or output exceeds 50 MiB.");
 return new Blob([bytes],{type:formats["7z"]});
}
async function openArchive(file,source,o){
 if(!file||!file.size||file.size>MAX_FILE||!isArchiveSource(source)||detectFormat(await file.slice(0,512).arrayBuffer(),file.name)!==source)throw Error("Invalid or oversized archive.");
 if(source==="zip")return openZip(file,o);
 if(source==="rar"||source==="7z")return openSeven(file,o);
 if(source==="tar")return {entries:await readTar(file),close:async()=>{}};
 const decoded=await gzipDecode(file);if(source==="tgz")return {entries:await readTar(decoded),close:async()=>{}};
 const raw=file.name.replace(/\.gz$/i,"")||"extracted";return {entries:validateEntries([{name:safePath(raw),size:decoded.size,read:async()=>decoded}]),close:async()=>{}};
}
export async function listArchive(file,source,options={}){
 const a=await openArchive(file,source,archiveOptions(options));try{return a.entries.map(e=>({name:e.name,size:e.size,encrypted:!!e.encrypted}));}finally{await a.close();}
}
async function buildArchive(entries,target,o){
 if(!entries.length)throw Error("Select at least one file.");
 if(o.outputPassword&&target!=="zip")throw Error("Password-protected output is available only for ZIP.");
 if(target==="zip")return writeZip(entries,o);
 if(target==="tar")return writeTar(entries);
 if(target==="tgz")return gzipEncode(await writeTar(entries),o.level);
 if(target==="gz"){if(entries.length!==1)throw Error("GZIP stores one file. Use TAR.GZ for multiple files.");const b=await entries[0].read();return gzipEncode(b,o.level);}
 if(target==="7z")return writeSeven(entries,o);
 throw Error("Unsupported archive output.");
}
export async function convertArchive(file,source,target,options={},selection=null,progress=()=>{}){
 const o=archiveOptions(options);if(!archiveOutputs.includes(target)&&target!=="extract")throw Error("Unsupported archive output.");
 progress(20,"Reading archive");const a=await openArchive(file,source,o);
 try{const entries=selected(a.entries,selection);progress(40,"Extracting files");let blob,filename;
  if(target==="extract"&&entries.length===1){blob=await entries[0].read();filename=entries[0].name.split("/").pop();}
  else if(target==="extract"){blob=await writeZip(entries,{...o,outputPassword:""});filename=file.name.replace(/(?:\.tar\.gz|\.[^.]+)$/i,"")+"-extracted.zip";}
  else{blob=await buildArchive(entries,target,o);filename=target==="gz"?entries[0].name.split("/").pop()+".gz":outputName(file.name,target);}
  if(blob.size>MAX_FILE)throw Error("Output exceeds 50 MiB.");return {blob:new Blob([blob],{type:target==="extract"?(entries.length===1?"application/octet-stream":formats.zip):formats[target]}),filename,archive:{count:entries.length,size:entries.reduce((n,e)=>n+e.size,0)}};
 }finally{await a.close();}
}
export async function createArchive(files,target,options={},progress=()=>{}){
 if(!Array.isArray(files)||!files.length||files.length>MAX_BATCH||files.some(f=>!f||f.size>MAX_FILE))throw Error("Choose 1–10 files, within 50 MiB total.");
 const o=archiveOptions(options),entries=validateEntries(files.map(f=>({name:f.name,size:f.size,read:async()=>f})));progress(30,"Creating archive");
 const blob=await buildArchive(entries,target,o);if(blob.size>MAX_FILE)throw Error("Output exceeds 50 MiB.");
 return {blob,filename:target==="gz"?entries[0].name+".gz":outputName("zunko-archive",target)};
}

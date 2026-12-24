import {inputLimit,localLimits,canAccessSource,VIDEO_PREMIUM_MESSAGE} from "./convert-plans.js";
import {detectFormat,canConvert,formats,MAX_FILE,dimensions,normalizeImageOptions} from "./convert-core.js";
import {decodeImage,encodeImage,thumbnail} from "./convert-codecs.js";
import {convertDocument,mergePdfs} from "./convert-documents.js";
import {convertAudio} from "./convert-audio.js";
import {convertVideo} from "./convert-video.js";
import {convertArchive,createArchive,listArchive} from "./convert-archive.js";
import {isImageFormat,isAudioSource,isVideoSource,isVideoTarget,isArchiveSource,audioOutputs} from "./convert-core.js";
import {pack} from "./office-zip.js";
const send=(type,data={})=>postMessage({type,...data});
self.onmessage=async ({data})=>{
 try{
  if(data.action==="archive-list"){send("archive-list",{entries:await listArchive(data.file,data.source,data.archiveOptions)});return;}
  if(data.action==="archive-create"){const result=await createArchive(data.files,data.target,data.archiveOptions,(value,stage)=>send("progress",{value,stage}));send("done",result);return;}
  if(data.action==="merge"){const blob=await mergePdfs(data.files);if(blob.size>MAX_FILE)throw Error("Merged PDF exceeds 50 MiB.");send("done",{blob});return;}
  if(data.action==="zip"){
   const entries=Object.entries(data.entries||{});const limits=localLimits(data.premium===true);if(entries.length>limits.batch||entries.reduce((n,[,b])=>n+b.byteLength,0)>limits.total)throw Error("ZIP size limit exceeded.");
   send("progress",{value:25});const blob=pack(Object.fromEntries(entries.map(([n,b])=>[n,new Uint8Array(b)])));send("done",{blob:new Blob([blob],{type:"application/zip"})});return;
  }
  const {file,source,target}=data;
  if(!file||file.size===0||file.size>inputLimit(source,data.premium===true)||!canConvert(source,target))throw Error("Unsupported conversion or file size.");
  if(detectFormat(await file.slice(0,512).arrayBuffer(),file.name)!==source)throw Error("File contents do not match the detected format.");
  let verifiedVideo=false;
  const authorizeVideo=async()=>{
   if(verifiedVideo)return;
   if(data.premium!==true)throw Error(VIDEO_PREMIUM_MESSAGE);
   let status;try{const response=await fetch("/api/account/convert/status",{cache:"no-store",credentials:"same-origin"});if(response.ok)status=await response.json();}catch{}
   if(status?.signedIn!==true||status.premium!==true||status.enabled!==true)throw Error(VIDEO_PREMIUM_MESSAGE+" Sign in with an eligible membership.");
   verifiedVideo=true;
  };
  if(isVideoSource(source)&&!canAccessSource(source,data.premium===true))throw Error(VIDEO_PREMIUM_MESSAGE);
  // Video containers exported to audio require verified Premium access before loading FFmpeg.
  if(isVideoSource(source)&&audioOutputs.includes(target))await authorizeVideo();
  if(isVideoSource(source)&&isVideoTarget(target)&&target!==source&&!["png","jpg","gif"].includes(target))await authorizeVideo();
  if(isVideoSource(source)&&Number(data.videoOptions?.speed??1)!==1)await authorizeVideo();
  send("progress",{value:15});
  if(source==="txt"&&target==="gz"){
   new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
   if(typeof CompressionStream!=="function")throw Error("Text compression is not supported by this browser.");
   const blob=await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
   send("done",{blob:new Blob([blob],{type:formats[target]})});return;
  }
  if(isArchiveSource(source)){const result=await convertArchive(file,source,target,data.archiveOptions,data.archiveSelection,(value,stage)=>send("progress",{value,stage}));send("done",result);return;}
  if(isVideoSource(source)&&isVideoTarget(target)){const result=await convertVideo(file,source,target,data.videoOptions,(value,stage)=>send("progress",{value,stage}));send("done",result);return;}
  if(isAudioSource(source)){const result=await convertAudio(file,source,target,data.audioOptions,(value,stage)=>send("progress",{value,stage}),undefined,authorizeVideo);send("done",result);return;}
  if(!isImageFormat(source)||target==="pdf"){const result=await convertDocument(file,source,target,data.documentOptions,value=>send("progress",{value:Math.round(value)}));if(result.blob.size>MAX_FILE)throw Error("Output exceeds 50 MiB.");send("done",result);return;}
  if(typeof createImageBitmap!=="function"||typeof OffscreenCanvas!=="function")throw Error("Image conversion needs a browser with worker canvas support. Try a recent Chrome, Edge or Firefox.");
  const options=normalizeImageOptions(data.options),bitmap=await decodeImage(file,source);
  try{
   const {width,height}=dimensions(bitmap.width,bitmap.height,options,target);
   send("progress",{value:45});
   const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext("2d");
   if(!ctx)throw Error("Canvas unavailable.");
   if(target==="jpg"||target==="bmp"||options.flatten){ctx.fillStyle=options.background;ctx.fillRect(0,0,width,height);}
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(bitmap,0,0,width,height);send("progress",{value:70});
   const blob=await encodeImage(canvas,target,options.quality);
   if(blob.size>MAX_FILE)throw Error("Output exceeds the 50 MiB limit.");
   // Compare the actual encoded output, not the pre-encoding canvas.
   let after=null;try{const decoded=await decodeImage(blob,target);try{after=await thumbnail(decoded,decoded.width,decoded.height);}finally{decoded.close();}}catch{}
   const before=await thumbnail(bitmap,bitmap.width,bitmap.height);
   send("done",{blob,width,height,inputWidth:bitmap.width,inputHeight:bitmap.height,before,after});
  }finally{bitmap.close();}
 }catch(error){send("error",{message:error instanceof Error?error.message:"Conversion failed."});}
};


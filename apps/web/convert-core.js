// Local-only conversion registry. Never advertise unimplemented pairs.
export const MAX_FILE=50*1024*1024, MAX_BATCH=10, MAX_TOTAL=100*1024*1024, MAX_PIXELS=16000000;
export const formats=Object.freeze({png:"image/png",jpg:"image/jpeg",webp:"image/webp",bmp:"image/bmp",gif:"image/gif",heic:"image/heic",tiff:"image/tiff",avif:"image/avif",ico:"image/x-icon",txt:"text/plain",gz:"application/gzip",zip:"application/zip",tar:"application/x-tar",tgz:"application/gzip","7z":"application/x-7z-compressed",rar:"application/vnd.rar",extract:"application/octet-stream",pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",odt:"application/vnd.oasis.opendocument.text",rtf:"application/rtf",html:"text/html",md:"text/markdown","pdf-split":"application/zip",mp3:"audio/mpeg",wav:"audio/wav",flac:"audio/flac",aac:"audio/aac",ogg:"audio/ogg",m4a:"audio/mp4",opus:"audio/ogg",mp4:"video/mp4",mov:"video/quicktime",webm:"video/webm",mkv:"video/x-matroska",avi:"video/x-msvideo",mpeg:"video/mpeg", "3gp":"video/3gpp"});
export const imageOutputs=Object.freeze(["jpg","png","webp","avif","tiff","bmp","ico"]);
export const imageInputs=["png","jpg","webp","bmp","gif","heic","tiff","avif","ico"];
export const isImageFormat=f=>imageInputs.includes(f);
export const audioOutputs=Object.freeze(["mp3","wav","flac","aac","ogg","m4a","opus"]);
export const videoAudioInputs=Object.freeze(["mp4","mov","webm","mkv","avi","mpeg","3gp"]);
export const isVideoSource=f=>videoAudioInputs.includes(f);
export const videoOutputs=Object.freeze(["mp4","mov","mkv","webm","avi","mpeg","gif","png","jpg"]);
export const isVideoTarget=f=>videoOutputs.includes(f);
export const isAudioSource=f=>audioOutputs.includes(f)||isVideoSource(f);
export const archiveOutputs=Object.freeze(["zip","tar","tgz","gz","7z"]);
export const archiveInputs=Object.freeze([...archiveOutputs,"rar"]);
export const isArchiveSource=f=>archiveInputs.includes(f);
const documents=["txt","md","html","docx","odt","rtf"];
export const pairs=Object.freeze(Object.fromEntries([...imageInputs.map(f=>[f,Object.freeze([...imageOutputs].sort((a,b)=>Number(a===f)-Number(b===f)).concat("pdf"))]),...documents.map(f=>[f,Object.freeze([...documents.filter(t=>t!==f),"pdf",...(f==="txt"?["gz"]:[])])]),["pdf",Object.freeze(["pdf","jpg","png","pdf-split","txt","docx"])],["pptx",Object.freeze(["pdf","txt"])],...audioOutputs.map(f=>[f,Object.freeze([...audioOutputs].sort((a,b)=>Number(a===f)-Number(b===f)))]),...videoAudioInputs.map(f=>[f,Object.freeze([...videoOutputs].sort((a,b)=>Number(a===f)-Number(b===f)).concat(audioOutputs))]),...archiveInputs.map(f=>[f,Object.freeze(["extract",...[...archiveOutputs].sort((a,b)=>Number(a===f)-Number(b===f))])])]));
export const targets=source=>pairs[source]??[];
export function detectFormat(bytes,name=""){
 const b=new Uint8Array(bytes), eq=(...n)=>n.every((v,i)=>b[i]===v), ascii=(start,end)=>String.fromCharCode(...b.slice(start,end)),ext=name.split(".").pop().toLowerCase();
 if(eq(31,139,8))return /\.(?:tar\.gz|tgz)$/i.test(name)?"tgz":"gz";
 if(eq(55,122,188,175,39,28))return "7z";
 if(eq(82,97,114,33,26,7)&&(b[6]===0||b[6]===1))return "rar";
 if(b.length>=512&&(ascii(257,262)==="ustar"||ext==="tar"&&b.slice(0,512).every(x=>x===0)))return "tar";
 if(eq(82,73,70,70)&&ascii(8,12)==="WAVE")return "wav";
 if(eq(82,73,70,70)&&ascii(8,12)==="AVI ")return "avi";
 if(eq(102,76,97,67))return "flac";
 if(eq(79,103,103,83))return ascii(0,Math.min(b.length,512)).includes("OpusHead")?"opus":"ogg";
 if(eq(73,68,51))return ext==="aac"?"aac":"mp3";
 if(eq(65,68,73,70)||(b.length>=4&&b[0]===255&&(b[1]&0xf6)===0xf0))return "aac";
 if(b.length>=4&&b[0]===255&&(b[1]&0xe0)===0xe0&&(b[1]&0x18)!==8&&(b[1]&6)!==0&&(b[2]&0xf0)!==0xf0&&(b[2]&0x0c)!==0x0c)return "mp3";
 if(eq(26,69,223,163)){const h=ascii(0,Math.min(b.length,512));if(h.includes("webm"))return "webm";if(h.includes("matroska"))return "mkv";return null;}
 if(eq(0,0,1,186)||eq(0,0,1,179))return "mpeg";
 if(eq(137,80,78,71,13,10,26,10))return "png";
 if(eq(255,216,255))return "jpg";
 if(eq(82,73,70,70)&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80)return "webp";
 if(eq(66,77))return "bmp";
 if(eq(71,73,70,56)&&(b[4]===55||b[4]===57)&&b[5]===97)return "gif";
 if(eq(73,73,42,0)||eq(77,77,0,42))return "tiff";
 if(eq(0,0,1,0))return "ico";
 if(b.length>=16&&String.fromCharCode(...b.slice(4,8))==="ftyp"){
  const length=new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0),brands=[String.fromCharCode(...b.slice(8,12))];
  for(let i=16;i+4<=Math.min(length,b.length);i+=4)brands.push(String.fromCharCode(...b.slice(i,i+4)));
  if(brands.some(x=>["avif","avis"].includes(x)))return "avif";
  if(brands.some(x=>["heic","heix","hevc","hevx","heim","heis","hevm","hevs","mif1","msf1"].includes(x)))return "heic";
  if(brands.some(x=>["M4A ","M4B ","M4P "].includes(x))||["m4a","m4b"].includes(ext))return "m4a";
  if(brands.includes("qt  ")||ext==="mov")return "mov";
  if(brands.some(x=>/^3g[pe2]/i.test(x)))return "3gp";
  if(brands.some(x=>/^(isom|iso[2-9]|mp4[12]|avc1|dash|MSNV|M4V )$/.test(x)))return "mp4";
 }
 if(ext==="mov"&&b.length>=8&&["moov","mdat","wide","free"].includes(ascii(4,8)))return "mov";
 if(eq(37,80,68,70,45))return "pdf";
 if(eq(80,75,3,4)||eq(80,75,5,6)){if(["docx","pptx","odt"].includes(ext))return ext;return "zip";}
 if(eq(123,92,114,116,102))return "rtf";
 if(["txt","md","markdown","html","htm"].includes(ext)&&!b.includes(0)){try{new TextDecoder("utf-8",{fatal:true}).decode(b,{stream:true});return ext==="markdown"?"md":ext==="htm"?"html":ext;}catch{}}
 return null;
}
export function outputName(name,target){if(!Object.hasOwn(formats,target))throw Error("Unsupported format");return (name.replace(/(?:\.tar\.gz|\.[^.]+)$/i,"").replace(/[\\/\u0000-\u001f\u007f]/g,"_").slice(0,160)||"converted")+"."+(target==="pdf-split"||target==="extract"?"zip":target==="tgz"?"tar.gz":target);}
export function zipName(name,used){const clean=name.replace(/[^a-zA-Z0-9._-]/g,"_").replace(/^\.+/,"_")||"converted";let candidate=clean,i=2;while(used.has(candidate.toLowerCase())){const at=clean.lastIndexOf(".");candidate=at>0?clean.slice(0,at)+"-"+i+++clean.slice(at):clean+"-"+i++;}used.add(candidate.toLowerCase());return candidate;}
export function canConvert(source,target){return targets(source).includes(target);}

export const defaultImageOptions=Object.freeze({quality:85,width:0,height:0,aspect:true,background:"#ffffff",flatten:false});
export function normalizeImageOptions(o={}){
 const dim=v=>{if(v===undefined||v===""||v===0||v==="0")return 0;const n=Number(v);if(!Number.isInteger(n)||n<1||n>8192)throw Error("Dimensions must be between 1 and 8192 pixels.");return n;};
 const quality=Number(o.quality??85);if(!Number.isFinite(quality)||quality<1||quality>100)throw Error("Quality must be between 1 and 100.");
 const background=o.background??"#ffffff";if(!/^#[0-9a-f]{6}$/i.test(background))throw Error("Invalid background colour.");
 return {quality,width:dim(o.width),height:dim(o.height),aspect:o.aspect!==false,background,flatten:o.flatten===true};
}
export function dimensions(w,h,options={},target="png"){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>MAX_PIXELS)throw Error("Image exceeds the 16 megapixel limit or dimensions are invalid.");
 const o=normalizeImageOptions(options);let width=o.width||w,height=o.height||h;
 if(o.aspect){const scale=Math.min(o.width?o.width/w:Infinity,o.height?o.height/h:Infinity);if(Number.isFinite(scale)){width=Math.max(1,Math.round(w*scale));height=Math.max(1,Math.round(h*scale));}}
 if(!o.aspect&&(!o.width||!o.height)){if(o.width)height=Math.max(1,Math.round(h*o.width/w));else if(o.height)width=Math.max(1,Math.round(w*o.height/h));}
 if(target==="ico"&&(width>256||height>256)){const scale=256/Math.max(width,height);width=Math.max(1,Math.round(width*scale));height=Math.max(1,Math.round(height*scale));}
 if(width*height>MAX_PIXELS||width>8192||height>8192)throw Error("Output exceeds the 16 megapixel or 8192-pixel edge limit.");
 return {width,height};
}


export function pageSelection(value,count){
 if(!Number.isInteger(count)||count<1||count>100)throw Error("PDF must contain 1–100 pages.");
 if(!String(value??"").trim())return Array.from({length:count},(_,i)=>i);
 const out=new Set();
 for(const part of String(value).split(",")){const m=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)throw Error("Use page ranges like 1,3-5.");const a=Number(m[1]),b=Number(m[2]||m[1]);if(a<1||b<a||b>count)throw Error("Page range is outside the document.");for(let i=a;i<=b;i++)out.add(i-1);}
 return [...out];
}
export function documentOptions(o={}){
 const rotation=Number(o.rotation??0),dpi=Number(o.dpi??144),compression=o.compression??"lossless";
 if(![0,90,180,270].includes(rotation)||![72,96,144,200].includes(dpi)||!["lossless","raster"].includes(compression))throw Error("Invalid document settings.");
 return {pages:String(o.pages??"").slice(0,250),rotation,dpi,compression,watermark:String(o.watermark??"").slice(0,100),ocr:o.ocr===true};
}

// A bounded, curated shortcut menu. The source/target selectors still expose every supported pair.
export const shortcutGroups=Object.freeze({
 popular:["jpg:png","png:jpg","heic:jpg","pdf:docx","wav:mp3","mp4:mp3"],
 images:["jpg:png","png:jpg","heic:jpg","webp:png","png:pdf","jpg:webp"],
 documents:["pdf:docx","docx:pdf","pdf:jpg","pdf:pdf-split","txt:pdf","md:html"],
 audio:["wav:mp3","mp3:wav","flac:mp3","m4a:mp3","ogg:mp3","mp3:opus"],
 video:["mp4:mp4","mov:mp4","mkv:mp4","mp4:webm","mp4:gif","mp4:png"],
 archives:["zip:extract","rar:zip","7z:zip","tar:zip","zip:7z","tgz:extract"],
});
export const formatGroups=Object.freeze({Images:imageInputs,Documents:["pdf",...documents,"pptx"],Audio:audioOutputs,Video:videoAudioInputs,Archives:archiveInputs});
export const shortcutPageSize=6;
export function conversionLabel(source,target){
 if(target==="extract")return "Extract files";
 if(target==="tgz")return "TAR.GZ";
 if(target==="pdf-split")return "Split PDF (ZIP)";
 if(source==="pdf"&&target==="pdf")return "Edit or compress PDF";
 if(source==="pdf"&&["png","jpg"].includes(target))return target.toUpperCase()+" pages (ZIP)";
 if(isVideoSource(source)&&["jpg","png"].includes(target))return target.toUpperCase()+" thumbnail";
 if(isVideoSource(source)&&target==="gif")return "Animated GIF";
 return target.toUpperCase()+(target===source?" (re-encode)":"");
}
export function conversionShortcuts(group,favorites=[],page=0){
 const all=group==="favorites"?Object.entries(pairs).flatMap(([source,ts])=>ts.filter(t=>favorites.includes(source+"-"+t)).map(t=>source+":"+t)):shortcutGroups[group]||shortcutGroups.popular;
 const list=[...new Set(all)].map(p=>p.split(":")).filter(([s,t])=>canConvert(s,t));
 const maxPage=Math.max(0,Math.ceil(list.length/shortcutPageSize)-1),current=Math.min(maxPage,Math.max(0,Math.trunc(Number(page)||0)));
 return {items:list.slice(current*shortcutPageSize,(current+1)*shortcutPageSize).map(([source,target])=>({source,target,key:source+"-"+target})),page:current,maxPage,total:list.length};
}
export function pickerAccept(source,defaultAccept){
 const aliases={jpg:".jpg,.jpeg",heic:".heic,.heif",tiff:".tif,.tiff",md:".md,.markdown",html:".html,.htm",ogg:".ogg,.oga",opus:".opus,.ogg",m4a:".m4a,.m4b",mp4:".mp4,.m4v",mpeg:".mpeg,.mpg",tgz:".tgz,.tar.gz",gz:".gz"};
 return targets(source).length?(aliases[source]||"."+source):defaultAccept;
}

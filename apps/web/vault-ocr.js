const maxFileBytes=25*1024*1024;
const maxPdfPages=20;
const maxPixels=16_000_000;
const maxTextChars=16_000;

const imageExtensions=new Set(["png","jpg","jpeg","webp","bmp","tif","tiff"]);
const fileExtension=name=>String(name??"").toLowerCase().split(".").pop()??"";

export function supportsVaultOcr(name,mime=""){
  const extension=fileExtension(name);
  return extension==="pdf"||imageExtensions.has(extension)||/^image\/(png|jpeg|webp|bmp|tiff)$/i.test(mime);
}

async function createWorker(){
  const tesseract=await import("/convert-docs/tesseract.js");
  return (tesseract.default||tesseract).createWorker("eng",1,{
    workerPath:"/convert-docs/ocr-worker.js",
    corePath:"/convert-docs/ocr-core.wasm.js",
    langPath:"/convert-docs/lang",
    workerBlobURL:false,
    cacheMethod:"none",
    gzip:true,
  });
}

async function renderPage(page,dpi=144){
  const viewport=page.getViewport({scale:dpi/72});
  const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
  if(width<1||height<1||width>8192||height>8192||width*height>maxPixels){
    throw new Error("A PDF page is too large to scan safely. Use a lower-resolution scan.");
  }
  let canvas,context;
  if(typeof OffscreenCanvas!=="undefined"){
    canvas=new OffscreenCanvas(width,height);
    context=canvas.getContext("2d");
    if(!context)throw new Error("PDF page rendering is unavailable in this browser.");
    await page.render({canvas,canvasContext:context,viewport,annotationMode:0}).promise;
    return canvas.convertToBlob({type:"image/png"});
  }
  canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;context=canvas.getContext("2d");
  if(!context)throw new Error("PDF page rendering is unavailable in this browser.");
  await page.render({canvas,canvasContext:context,viewport,annotationMode:0}).promise;
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("A PDF page could not be prepared for OCR.")),"image/png"));
}

async function normaliseImage(file){
  let bitmap;
  try{bitmap=await createImageBitmap(file);}
  catch{throw new Error("Your browser could not read this image. Try a PNG, JPG or PDF scan.");}
  try{
    const scale=Math.min(1,Math.sqrt(maxPixels/(bitmap.width*bitmap.height)),8192/bitmap.width,8192/bitmap.height);
    const width=Math.max(1,Math.floor(bitmap.width*scale)),height=Math.max(1,Math.floor(bitmap.height*scale));
    let canvas,context;
    if(typeof OffscreenCanvas!=="undefined"){
      canvas=new OffscreenCanvas(width,height);context=canvas.getContext("2d");
      if(!context)throw new Error("Image preparation is unavailable in this browser.");
      context.drawImage(bitmap,0,0,width,height);
      return await canvas.convertToBlob({type:"image/png"});
    }
    canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;context=canvas.getContext("2d");
    if(!context)throw new Error("Image preparation is unavailable in this browser.");
    context.drawImage(bitmap,0,0,width,height);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("The image could not be prepared for OCR.")),"image/png"));
  }finally{bitmap.close();}
}

async function recognise(worker,source){
  const input=source instanceof Blob?new Uint8Array(await source.arrayBuffer()):source;
  return (await worker.recognize(input)).data.text.trim();
}

function pdfText(content){
  return content.items.map(item=>typeof item.str==="string"?item.str+(item.hasEOL?"\n":" "):"").join("").trim();
}

function limitText(value){
  const text=value.trim();
  if(text.length<=maxTextChars)return text;
  const notice="\n\n[Text truncated to 16,000 characters.]";
  return text.slice(0,maxTextChars-notice.length)+notice;
}

export async function extractVaultDocumentText(file,onProgress=()=>{}){
  if(!file||typeof file.arrayBuffer!=="function"||!Number.isSafeInteger(file.size)||file.size<1){
    throw new Error("Choose a non-empty image or PDF to scan.");
  }
  if(file.size>maxFileBytes)throw new Error("OCR supports Vault files up to 25 MiB.");
  const extension=fileExtension(file.name);
  if(!supportsVaultOcr(file.name,file.type))throw new Error("Choose a PDF, PNG, JPEG, WebP, BMP or TIFF file.");
  let worker;
  const ensureWorker=async()=>{
    if(!worker){onProgress("Loading the on-device English OCR engine…");worker=await createWorker();}
    return worker;
  };
  try{
    if(extension!=="pdf"){
      onProgress("Scanning image locally…");
      const image=await normaliseImage(file);
      const text=await recognise(await ensureWorker(),image);
      if(!text)throw new Error("No readable text was found in this image.");
      return {text:limitText(text),pages:1,engine:"tesseract"};
    }
    onProgress("Opening PDF locally…");
    const pdfjs=await import("/pdf-renderer.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc="/pdf-worker.mjs";
    const task=pdfjs.getDocument({
      data:new Uint8Array(await file.arrayBuffer()),
      isEvalSupported:false,
      disableFontFace:true,
      useSystemFonts:false,
      standardFontDataUrl:"/convert-docs/fonts/",
      cMapUrl:"/convert-docs/cmaps/",
      cMapPacked:true,
      wasmUrl:"/convert-docs/wasm/",
      useWorkerFetch:true,
    });
    const document=await task.promise;
    try{
      if(document.numPages>maxPdfPages)throw new Error("OCR supports PDFs up to 20 pages. Split the document and scan the sections separately.");
      const pages=[];
      for(let index=1;index<=document.numPages;index++){
        onProgress("Reading PDF page "+index+" of "+document.numPages+"…");
        const page=await document.getPage(index);
        try{
          const content=await page.getTextContent();
          let text=pdfText(content);
          if(!text){
            onProgress("Scanning PDF page "+index+" of "+document.numPages+"…");
            const image=await renderPage(page);
            text=await recognise(await ensureWorker(),image);
          }
          if(text)pages.push("Page "+index+"\n"+text);
        }finally{page.cleanup();}
      }
      const combined=limitText(pages.join("\n\n"));
      if(!combined)throw new Error("No readable text was found in this PDF.");
      return {text:combined,pages:document.numPages,engine:"pdf-text-and-tesseract"};
    }finally{await task.destroy();}
  }finally{await worker?.terminate();}
}

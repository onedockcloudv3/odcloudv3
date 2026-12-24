import {dimensions,formats} from "./convert-core.js";
const checked=(width,height)=>{dimensions(width,height);return {width,height};};
let tiffPromise,heifPromise,avifDecPromise,avifEncPromise;
// Codec assets are same-origin, pinned by package-lock and only fetched on demand.
async function tiff(){return tiffPromise??=(async()=>{await import("/convert-codecs/pako.js");await import("/convert-codecs/utif.js");if(!globalThis.UTIF)throw Error("TIFF codec unavailable.");return globalThis.UTIF;})();}
async function heif(){return heifPromise??=(async()=>{const {default:factory}=await import("/convert-codecs/libheif.mjs");return factory();})();}
async function avifDecoder(){return avifDecPromise??=(async()=>{const {default:factory}=await import("/convert-codecs/avif/avif_dec.js");return factory({noInitialRun:true});})();}
async function avifEncoder(){return avifEncPromise??=(async()=>{const {default:factory}=await import("/convert-codecs/avif/avif_enc.js");return factory({noInitialRun:true});})();}
export async function decodeHeif(bytes,lib){
 const decoder=new lib.HeifDecoder(),images=decoder.decode(bytes);
 try{if(!images.length)throw Error("HEIC image could not be decoded.");const image=images[0],{width,height}=checked(image.get_width(),image.get_height());
 const pixels=await new Promise((resolve,reject)=>image.display({data:new Uint8ClampedArray(width*height*4),width,height},out=>out?resolve(out.data):reject(Error("HEIC pixel decoding failed."))));
 return {data:new Uint8ClampedArray(pixels),width,height};}finally{for(const image of images)image.free?.();decoder.free?.();}
}
export function decodeTiff(bytes,lib){
 const pages=lib.decode(bytes);if(!pages.length)throw Error("TIFF is empty.");
 const page=pages[0],{width,height}=checked(Number(page.t256?.[0]),Number(page.t257?.[0]));
 lib.decodeImage(bytes,page,pages);const data=lib.toRGBA8(page);
 if(data.length!==width*height*4)throw Error("TIFF pixel decoding failed.");
 return {data:new Uint8ClampedArray(data),width,height};
}
export function encodeBmp({data,width,height}){
 checked(width,height);const stride=Math.ceil(width*3/4)*4,size=54+stride*height,bytes=new Uint8Array(size),d=new DataView(bytes.buffer);
 bytes[0]=66;bytes[1]=77;d.setUint32(2,size,true);d.setUint32(10,54,true);d.setUint32(14,40,true);d.setInt32(18,width,true);d.setInt32(22,height,true);d.setUint16(26,1,true);d.setUint16(28,24,true);d.setUint32(34,stride*height,true);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,j=54+(height-y-1)*stride+x*3;bytes[j]=data[i+2];bytes[j+1]=data[i+1];bytes[j+2]=data[i];}
 return new Blob([bytes],{type:formats.bmp});
}
export function encodeIco(png,width,height){
 if(width<1||height<1||width>256||height>256||png.type!==formats.png)throw Error("Invalid ICO image.");
 const b=new Uint8Array(22),d=new DataView(b.buffer);d.setUint16(2,1,true);d.setUint16(4,1,true);b[6]=width%256;b[7]=height%256;d.setUint16(10,1,true);d.setUint16(12,32,true);d.setUint32(14,png.size,true);d.setUint32(18,22,true);return new Blob([b,png],{type:formats.ico});
}
export async function decodeImage(file,source){
 if(source==="heic"){const pixels=await decodeHeif(new Uint8Array(await file.arrayBuffer()),await heif());return createImageBitmap(new ImageData(pixels.data,pixels.width,pixels.height));}
 if(source==="tiff"){const pixels=decodeTiff(await file.arrayBuffer(),await tiff());return createImageBitmap(new ImageData(pixels.data,pixels.width,pixels.height));}
 try{return await createImageBitmap(file,{imageOrientation:"from-image"});}
 catch(e){if(source!=="avif")throw e;const decoded=(await avifDecoder()).decode(await file.arrayBuffer(),8);if(!decoded)throw Error("AVIF decoding failed.");checked(decoded.width,decoded.height);return createImageBitmap(new ImageData(new Uint8ClampedArray(decoded.data),decoded.width,decoded.height));}
}
export async function encodeImage(canvas,target,quality){
 const ctx=canvas.getContext("2d"),width=canvas.width,height=canvas.height;
 if(target==="ico")return encodeIco(await canvas.convertToBlob({type:"image/png"}),width,height);
 if(target==="bmp")return encodeBmp(ctx.getImageData(0,0,width,height));
 if(target==="tiff"){const data=ctx.getImageData(0,0,width,height).data;return new Blob([(await tiff()).encodeImage(data.buffer,width,height)],{type:formats.tiff});}
 if(target==="avif"){
  const pixels=ctx.getImageData(0,0,width,height),module=await avifEncoder();
  const output=module.encode(new Uint8Array(pixels.data.buffer),width,height,{quality,qualityAlpha:-1,denoiseLevel:0,tileColsLog2:0,tileRowsLog2:0,speed:6,subsample:1,chromaDeltaQ:false,sharpness:0,tune:0,enableSharpYUV:false,bitDepth:8,lossless:false});
  if(!output?.length)throw Error("AVIF encoding failed.");return new Blob([output],{type:formats.avif});
 }
 const blob=await canvas.convertToBlob({type:formats[target],quality:quality/100});
 if(blob.type!==formats[target])throw Error("This browser cannot encode "+target.toUpperCase()+".");return blob;
}
export async function thumbnail(source,w,h){
 const scale=Math.min(1,240/w,240/h),canvas=new OffscreenCanvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
 canvas.getContext("2d").drawImage(source,0,0,canvas.width,canvas.height);return canvas.convertToBlob({type:"image/png"});
}

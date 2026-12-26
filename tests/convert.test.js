import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {detectFormat,targets,canConvert,outputName,zipName,MAX_BATCH,dimensions,normalizeImageOptions} from "../apps/web/convert-core.js";
import {pack,unpackPart} from "../apps/web/office-zip.js";
const b=(...n)=>Uint8Array.from(n);
test("source format detection uses content, not claimed extension",()=>{
 assert.equal(detectFormat(b(137,80,78,71,13,10,26,10),"x.jpg"),"png");
 assert.equal(detectFormat(b(255,216,255),"x.png"),"jpg");
 assert.equal(detectFormat(b(82,73,70,70,0,0,0,0,87,69,66,80)),"webp");
 assert.equal(detectFormat(b(66,77)),"bmp");
 assert.equal(detectFormat(b(71,73,70,56,57,97)),"gif");
 assert.equal(detectFormat(b(0,1,2),"x.txt"),null);
 assert.equal(detectFormat(b(65,66),"x.jpg"),null);
 assert.equal(detectFormat(b(65,66),"x.txt"),"txt");
});
test("registry only allows supported pairs",()=>{assert.ok(targets("png").includes("avif"));assert.ok(targets("heic").includes("jpg"));assert.ok(targets("tiff").includes("png"));assert.equal(canConvert("txt","gz"),true);assert.equal(canConvert("png","png"),true);assert.equal(canConvert("png","heic"),false);assert.equal(canConvert("pdf","docx"),true);assert.equal(MAX_BATCH,10);});
test("safe unique archive names and valid ZIP",async()=>{const names=new Set();assert.equal(outputName("../photo.png","jpg"),".._photo.jpg");assert.throws(()=>outputName("x","exe"));const a=zipName("photo.jpg",names),c=zipName("PHOTO.jpg",names);assert.notEqual(a.toLowerCase(),c.toLowerCase());const blob=pack({[a]:b(1,2,3),[c]:b(4,5)});assert.deepEqual(await unpackPart(await blob.arrayBuffer(),a,true),b(1,2,3));});
test("public route, worker CSP and navigation wiring",()=>{const server=readFileSync(new URL("../apps/api/server.ts",import.meta.url),"utf8");assert.match(server,/pathname === "\/convert" \? webFile\("convert.html"\)/);assert.match(server,/pathname === "\/convert" \? "; worker-src 'self'"/);assert.match(readFileSync(new URL("../apps/api/navigation.ts",import.meta.url),"utf8"),/\["\/convert",\s*"Convert"\]/);});

test("worker performs real gzip conversion and rejects mismatched source",async()=>{
 const messages=[];globalThis.self={};globalThis.postMessage=m=>messages.push(m);
 try{await import("../apps/web/convert-worker.js");const file=new File(["hello world"],"example.txt");
 await self.onmessage({data:{file,source:"txt",target:"gz"}});
 const complete=messages.find(m=>m.type==="done");assert.ok(complete);assert.equal(complete.blob.type,"application/gzip");
 assert.equal(await new Response(complete.blob.stream().pipeThrough(new DecompressionStream("gzip"))).text(),"hello world");
 messages.length=0;await self.onmessage({data:{file,source:"png",target:"jpg"}});assert.equal(messages.at(-1).type,"error");
 const clip=new File([new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109])],"clip.mp4");
 for(const target of ["webm","mp3","gif","png"]){messages.length=0;await self.onmessage({data:{file:clip,source:"mp4",target}});assert.match(messages.at(-1).message,/Premium/);}
 const originalFetch=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({signedIn:true,premium:false,enabled:true}),{status:200});messages.length=0;await self.onmessage({data:{file:clip,source:"mp4",target:"mp3",premium:true}});assert.match(messages.at(-1).message,/Premium/);}finally{globalThis.fetch=originalFetch;}
 }finally{delete globalThis.self;delete globalThis.postMessage;}
});

test("advanced file detection recognizes TIFF, HEIC, AVIF and ICO",()=>{
 assert.equal(detectFormat(b(73,73,42,0)),"tiff");assert.equal(detectFormat(b(77,77,0,42)),"tiff");assert.equal(detectFormat(b(0,0,1,0)),"ico");
 const header=brand=>b(0,0,0,20,102,116,121,112,...new TextEncoder().encode(brand),0,0,0,0,109,105,102,49);
 assert.equal(detectFormat(header("heic")),"heic");assert.equal(detectFormat(header("avif")),"avif");assert.equal(detectFormat(header("mp42")),"heic"); // mif1 compatible brand is a HEIF container
});
test("resize preserves aspect ratio or allows explicit stretch and caps ICO",()=>{
 assert.deepEqual(dimensions(4000,2000,{width:1000,height:1000},"jpg"),{width:1000,height:500});
 assert.deepEqual(dimensions(4000,2000,{height:1000},"jpg"),{width:2000,height:1000});
 assert.deepEqual(dimensions(4000,2000,{width:100,height:100,aspect:false}),{width:100,height:100});
 assert.deepEqual(dimensions(1000,500,{},"ico"),{width:256,height:128});
 assert.throws(()=>dimensions(4000,4000,{width:8192,height:8192,aspect:false}));
 assert.throws(()=>normalizeImageOptions({quality:101}));assert.throws(()=>normalizeImageOptions({width:3.5}));
});
test("BMP and ICO generate correct headers and pixel content",async()=>{
 const {encodeBmp,encodeIco}=await import("../apps/web/convert-codecs.js");
 const bmp=encodeBmp({width:1,height:1,data:new Uint8ClampedArray([255,0,0,255])});const bytes=new Uint8Array(await bmp.arrayBuffer());assert.equal(detectFormat(bytes),"bmp");assert.deepEqual([...bytes.slice(54,57)],[0,0,255]);
 const png=new Blob([b(137,80,78,71,13,10,26,10)],{type:"image/png"});const ico=encodeIco(png,256,128);const result=new Uint8Array(await ico.arrayBuffer());assert.equal(detectFormat(result),"ico");assert.equal(result[6],0);assert.equal(result[7],128);assert.equal(new DataView(result.buffer).getUint32(18,true),22);
});
test("real TIFF codec roundtrip preserves pixels",async()=>{
 const {default:utif}=await import("utif");const {decodeTiff}=await import("../apps/web/convert-codecs.js");const input=new Uint8Array([255,0,0,255,0,255,0,255]);const bytes=utif.encodeImage(input.buffer,2,1);const decoded=decodeTiff(bytes,utif);assert.equal(decoded.width,2);assert.equal(decoded.height,1);assert.deepEqual([...decoded.data],[...input]);
});
test("real AVIF wasm encoding and decoding roundtrip",async()=>{
 const {default:enc}=await import("@jsquash/avif/codec/enc/avif_enc.js");const {default:dec}=await import("@jsquash/avif/codec/dec/avif_dec.js");const {defaultOptions}=await import("@jsquash/avif/meta.js");
 const dir=new URL("../node_modules/@jsquash/avif/codec/",import.meta.url);
 const encoder=await enc({wasmBinary:readFileSync(new URL("enc/avif_enc.wasm",dir))}),decoder=await dec({wasmBinary:readFileSync(new URL("dec/avif_dec.wasm",dir))});
 const pixels=new Uint8Array(4*4*4).fill(255);const output=encoder.encode(pixels,4,4,{...defaultOptions,quality:85});assert.equal(detectFormat(output),"avif");const decoded=decoder.decode(output,8);assert.equal(decoded.width,4);assert.equal(decoded.height,4);
});

test("codec assets remain explicit and WASM permission is worker-specific",()=>{
 const server=readFileSync(new URL("../apps/api/server.ts",import.meta.url),"utf8");assert.match(server,/\["\/convert-codecs\/libheif.mjs",/);assert.match(server,/\["\/convert-codecs\/avif\/avif_enc.wasm",/);assert.match(server,/pathname === "\/convert-worker.js".*wasm-unsafe-eval/);assert.doesNotMatch(server,/script-src 'self' 'unsafe-eval'/);
});


test("conversion shortcuts are curated, valid, and favourites are paginated",async()=>{
 const {conversionShortcuts,formatGroups,conversionLabel,pickerAccept,pairs,canConvert}=await import("../apps/web/convert-core.js");
 for(const category of ["popular","images","documents","audio","video"]){const result=conversionShortcuts(category);assert.ok(result.items.length<=6);for(const p of result.items)assert.ok(canConvert(p.source,p.target));}
 assert.deepEqual(new Set(Object.values(formatGroups).flat()),new Set(Object.keys(pairs)));
 const favoriteKeys=Object.entries(pairs).flatMap(([s,ts])=>ts.map(t=>s+"-"+t));const a=conversionShortcuts("favorites",favoriteKeys,0),b=conversionShortcuts("favorites",favoriteKeys,1);
 assert.equal(a.items.length,6);assert.ok(a.maxPage>0);assert.equal(a.items.some(x=>b.items.some(y=>y.key===x.key)),false);
 assert.equal(pickerAccept("jpg","all"),".jpg,.jpeg");assert.equal(pickerAccept("","all"),"all");
 assert.equal(conversionLabel("pdf","jpg"),"JPG pages (ZIP)");assert.equal(conversionLabel("mp4","gif"),"Animated GIF");assert.equal(conversionLabel("mp4","png"),"PNG thumbnail");
});

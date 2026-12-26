import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {detectFormat,targets,videoOutputs} from "../apps/web/convert-core.js";
import {normalizeVideoOptions,resolveVideoSettings,buildVideoArgs,convertVideo} from "../apps/web/convert-video.js";
const input={duration:5,width:1920,height:1080,index:0,fps:30,sar:1,rotation:0};
test("video options, geometry, crop, portrait rotation and resource validation",()=>{
 assert.ok(targets("mp4").includes("gif"));assert.ok(targets("mp4").includes("mp3"));
 assert.throws(()=>normalizeVideoOptions({cropWidth:100,cropHeight:0}));assert.throws(()=>normalizeVideoOptions({start:2,end:1}));assert.throws(()=>normalizeVideoOptions({fps:100}));
 const a=resolveVideoSettings("mp4",{resolution:720,rotation:90},input);assert.equal(a.width,720);assert.equal(a.height,1280);assert.ok(a.filters.includes("transpose=clock"));
 const b=resolveVideoSettings("mp4",{resolution:480,aspect:"1:1",aspectMode:"fit"},input);assert.equal(b.width,480);assert.equal(b.height,480);assert.ok(b.filters.some(f=>f.startsWith("pad=480:480")));
 assert.throws(()=>resolveVideoSettings("mp4",{cropWidth:1920,cropHeight:1080,cropX:2},input));assert.throws(()=>resolveVideoSettings("mp4",{}, {...input,width:7680,height:4320}));assert.throws(()=>resolveVideoSettings("mp4",{}, {...input,duration:121}));
 assert.throws(()=>resolveVideoSettings("gif",{}, {...input,duration:16}));assert.throws(()=>normalizeVideoOptions({resolution:2160}));assert.throws(()=>normalizeVideoOptions({bitrate:12000}));const u=resolveVideoSettings("mp4",{resolution:0}, {...input,width:3840,height:2160,duration:10});assert.deepEqual([u.width,u.height],[1920,1080]);const portrait=resolveVideoSettings("mp4",{resolution:1080,rotation:90},{...input,width:3840,height:2160,duration:10});assert.deepEqual([portrait.width,portrait.height],[1080,1920]);const compact=resolveVideoSettings("mp4",{resolution:360},input);assert.deepEqual([compact.width,compact.height],[640,360]);assert.throws(()=>resolveVideoSettings("mp4",{resolution:1080},{...input,width:3840,height:2160,duration:31}));assert.throws(()=>resolveVideoSettings("png",{thumbnailTime:5},input));
 const args=buildVideoArgs("mp4","mp4",{...a,mute:true});assert.ok(args.includes("-an"));assert.ok(args.includes("file"));assert.ok(args.includes("0:0"));
});
test("real FFmpeg WASM transcodes every video output, GIF and thumbnails",async()=>{
 const require=createRequire(import.meta.url),prev=globalThis.self;globalThis.self={location:{href:"file:///ffmpeg-core.js"}};
 try{const wasmBinary=readFileSync(require.resolve("@ffmpeg/core/wasm")),load=async()=>require("@ffmpeg/core")({wasmBinary}),core=await load();
 core.setLogger(()=>{});assert.equal(core.exec("-f","lavfi","-i","testsrc2=s=160x90:r=25:d=2","-f","lavfi","-i","sine=frequency=500:duration=2","-c:v","mpeg4","-c:a","aac","-shortest","-f","mp4","/test.mp4"),0);
 const file=new File([core.FS.readFile("/test.mp4")],"test.mp4");
 for(const target of videoOutputs){
  const result=await convertVideo(file,"mp4",target,{resolution:480,fps:25,start:.2,end:1.4,thumbnailTime:.5,bitrate:250},()=>{},load);
  const bytes=new Uint8Array(await result.blob.arrayBuffer());assert.equal(detectFormat(bytes.slice(0,512),"result."+target),target,target);assert.equal(result.video.width,160,target);assert.equal(result.video.height,90,target);
  if(!["png","jpg","gif"].includes(target)){assert.ok(result.video.duration>=1,target);assert.ok(result.video.hasAudio,target);const again=await convertVideo(new File([bytes],"result."+target),target,"png",{thumbnailTime:.2},()=>{},load);assert.ok(again.blob.size>100,target);}
  else assert.equal(result.video.hasAudio,false,target);
 }
 const edited=await convertVideo(file,"mp4","mp4",{rotation:90,aspect:"1:1",aspectMode:"crop",cropX:10,cropY:10,cropWidth:120,cropHeight:60,mute:true,fps:25,bitrate:250},()=>{},load);assert.equal(edited.video.width,edited.video.height);assert.equal(edited.video.hasAudio,false);
 core.FS.unlink("/test.mp4");
 }finally{if(prev===undefined)delete globalThis.self;else globalThis.self=prev;}
});

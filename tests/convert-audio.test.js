import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {audioOutputs,targets,detectFormat} from "../apps/web/convert-core.js";
import {normalizeAudioOptions,resolveAudioSettings,buildAudioArgs,convertAudio} from "../apps/web/convert-audio.js";
function wave(seconds=1,rate=44100){
 const n=Math.round(seconds*rate),b=new Uint8Array(44+n*2),d=new DataView(b.buffer),s=(o,v)=>b.set(new TextEncoder().encode(v),o);
 s(0,"RIFF");d.setUint32(4,b.length-8,true);s(8,"WAVE");s(12,"fmt ");d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);s(36,"data");d.setUint32(40,n*2,true);for(let i=0;i<n;i++)d.setInt16(44+i*2,Math.sin(i/rate*440*Math.PI*2)*5000,true);return b;
}
const file=(bytes,name)=>new File([bytes],name);
test("audio registry retains audio extraction alongside video conversion",()=>{
 for(const source of audioOutputs)assert.deepEqual(new Set(targets(source)),new Set(audioOutputs));
 for(const source of ["mp4","mov","webm","mkv","avi","mpeg","3gp"])assert.deepEqual(targets(source).filter(t=>audioOutputs.includes(t)),audioOutputs);
 assert.equal(detectFormat(wave(),"bad.png"),"wav");assert.equal(detectFormat(new Uint8Array([0xff,0xf1,0x50,0x80]),"test.aac"),"aac");
 assert.equal(detectFormat(new Uint8Array([0xff,0xfb,0x90,0x64]),"test.mp3"),"mp3");assert.equal(detectFormat(new TextEncoder().encode("OggS"+" ".repeat(24)+"OpusHead"),"sample.ogg"),"opus");
});
test("audio validation, trim boundaries, codec-specific rates and WAV memory limits",()=>{
 const input={duration:60,sampleRate:44100,channels:2};
 assert.throws(()=>normalizeAudioOptions({start:5,end:4}));assert.throws(()=>normalizeAudioOptions({bitrate:999}));assert.throws(()=>normalizeAudioOptions({start:"Infinity"}));
 assert.equal(resolveAudioSettings("opus",{},input).sampleRate,48000);assert.throws(()=>resolveAudioSettings("opus",{sampleRate:44100},input));
 assert.throws(()=>resolveAudioSettings("mp3",{start:61},input));assert.throws(()=>resolveAudioSettings("flac",{}, {...input,duration:1900}));assert.throws(()=>resolveAudioSettings("wav",{}, {...input,duration:1800}));
 const o=resolveAudioSettings("mp3",{start:2,end:4,normalize:true},input),args=buildAudioArgs("mp4","mp3",o);
 assert.equal(o.length,2);assert.ok(args.includes("loudnorm=I=-16:TP=-1.5:LRA=11"));assert.deepEqual(args.slice(args.indexOf("-protocol_whitelist"),args.indexOf("-protocol_whitelist")+2),["-protocol_whitelist","file"]);
 assert.ok(args.includes("0:a:0"));assert.ok(args.includes("-map_metadata"));
});
test("real FFmpeg WASM encodes and decodes all seven advertised audio formats",async()=>{
 const require=createRequire(import.meta.url),prev=globalThis.self;globalThis.self={location:{href:"file:///ffmpeg-core.js"}};
 try{
 const core=await require("@ffmpeg/core")({wasmBinary:readFileSync(require.resolve("@ffmpeg/core/wasm"))}),load=async()=>core,original=file(wave(1.4),"tone.wav");
 for(const target of audioOutputs){
  const result=await convertAudio(original,"wav",target,{bitrate:96,sampleRate:target==="opus"?48000:32000,channels:1,start:.1,end:1.1},()=>{},load),bytes=new Uint8Array(await result.blob.arrayBuffer());
  assert.equal(detectFormat(bytes.slice(0,512),"tone."+target),target,target);assert.ok(result.audio.duration>.85&&result.audio.duration<1.2,target);assert.equal(result.audio.channels,1);
  const decoded=await convertAudio(file(bytes,"tone."+target),target,"wav",{sampleRate:16000,channels:1},()=>{},load);assert.ok(decoded.blob.size>1000,target);
 }
 const result=await convertAudio(original,"wav","mp3",{normalize:true,bitrate:96},()=>{},load);assert.ok(result.blob.size>100);
 // Container with a real video stream and audio; only first audio stream is exported.
 core.reset();core.setLogger(()=>{});assert.equal(core.exec("-f","lavfi","-i","color=c=blue:s=32x32:r=10:d=1","-f","lavfi","-i","sine=frequency=500:duration=1","-c:v","mpeg4","-c:a","aac","-shortest","-f","mp4","/video.mp4"),0);
 const video=core.FS.readFile("/video.mp4");assert.equal(detectFormat(video.slice(0,512),"video.mp4"),"mp4");const extracted=await convertAudio(file(video,"video.mp4"),"mp4","mp3",{bitrate:96},()=>{},load);assert.ok(extracted.audio.duration>.8);
 // A video renamed to an audio-container extension must still require video permission.
 let checked=0;await assert.rejects(convertAudio(file(video,"video.m4a"),"m4a","mp3",{},()=>{},load,async()=>{checked++;throw Error("Premium required");}),/Premium required/);assert.equal(checked,1);
 // Genuine audio continues without any Premium check.
 await convertAudio(original,"wav","mp3",{},()=>{},load,async()=>{throw Error("Unexpected video check");});
 core.FS.unlink("/video.mp4");
 core.reset();core.setLogger(()=>{});assert.equal(core.exec("-f","lavfi","-i","sine=duration=1","-metadata","title=private title","-metadata","artist=private artist","-c:a","libmp3lame","-f","mp3","/tagged.mp3"),0);
 const tagged=file(core.FS.readFile("/tagged.mp3"),"tagged.mp3");
 for(const stripMetadata of [true,false]){const converted=await convertAudio(tagged,"mp3","mp3",{stripMetadata},()=>{},load);core.FS.writeFile("/check.mp3",new Uint8Array(await converted.blob.arrayBuffer()));const lines=[];core.reset();core.setLogger(m=>{if(m.type==="stdout")lines.push(m.message);});core.ffprobe("-v","error","-show_entries","format_tags=title,artist","-of","json","/check.mp3");const tags=JSON.parse(lines.join("\n")).format?.tags;assert.equal(tags?.title,stripMetadata?undefined:"private title");core.FS.unlink("/check.mp3");}
 core.FS.unlink("/tagged.mp3");
 core.reset();core.setLogger(()=>{});assert.equal(core.exec("-f","lavfi","-i","color=s=32x32:d=1","-c:v","mpeg4","-an","-f","mp4","/silent.mp4"),0);
 await assert.rejects(convertAudio(file(core.FS.readFile("/silent.mp4"),"silent.mp4"),"mp4","mp3",{},()=>{},load),/No readable audio track/);core.FS.unlink("/silent.mp4");
 }finally{if(prev===undefined)delete globalThis.self;else globalThis.self=prev;}
});

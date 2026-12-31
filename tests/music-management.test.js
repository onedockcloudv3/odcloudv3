import test from "node:test";
import assert from "node:assert/strict";
import {mergeMusicTags,selectMusicTracks,runMusicBatches,metadataFilename} from "../apps/web/music-metadata.js";
import {writeMusicId3} from "../apps/web/music-id3.js";

function syncSafe(n){return Uint8Array.of((n>>>21)&127,(n>>>14)&127,(n>>>7)&127,n&127);}
function makeMp3(version=4){
 const audio=Uint8Array.of(0xff,0xfb,0x90,0x64,...Array.from({length:32},(_,i)=>i));
 const header=Uint8Array.of(73,68,51,version,0,0,0,0,0,0);\n const bytes=new Uint8Array(header.length+audio.length);bytes.set(header);bytes.set(audio,header.length);\n return {audio,bytes};
}
function readId3(blob){
 return blob.arrayBuffer().then(buffer=>{
  const b=new Uint8Array(buffer),size=b[6]*2097152+b[7]*16384+b[8]*128+b[9],out={};
  for(let p=10;p+10<=10+size;){
   const id=String.fromCharCode(...b.slice(p,p+4));
   const n=b[3]===4?b[p+4]*2097152+b[p+5]*16384+b[p+6]*128+b[p+7]:new DataView(b.buffer).getUint32(p+4);
   if(!n||p+10+n>10+size)break;
   const value=b.slice(p+10,p+10+n),encoding=value[0];
   const text=new TextDecoder(encoding===1?"utf-16":"utf-8").decode(value.slice(1)).replace(/^\uFEFF/,"").replace(/\0/g,"");
   out[id]=text;p+=10+n;
  }
  return {tags:out,audio:b.slice(10+size)};
 });
}

test("track selection uses explicit IDs and falls back to the current view",()=>{
 const files=[{id:"a"},{id:"b"},{id:"c"}],view=[files[2]];
 assert.deepEqual(selectMusicTracks(files,["b","c"],view),[files[1],files[2]]);
 assert.deepEqual(selectMusicTracks(files,[],view),view);
});

test("stored account metadata overrides stale embedded tags and filename defaults",()=>{
 const file={name:"Queen - Radio Ga Ga.mp3",audio_metadata:{title:"Old embedded title",artist:"Queen",album:"The Works"}};
 assert.deepEqual(mergeMusicTags(file,{title:"Corrected title",genre:"Rock"}),{
  title:"Corrected title",artist:"Queen",album:"The Works",genre:"Rock",year:"Unknown year"
 });
});

test("filename templates retain extension and safely replace invalid characters",()=>{
 assert.equal(metadataFilename("{artist} - {title}",{artist:"AC/DC",title:"Live: 1991"},"track.mp3"),"AC-DC - Live- 1991.mp3");
});

test("batch operations process every item in bounded groups",async()=>{
 const sizes=[];
 const count=await runMusicBatches(Array.from({length:205},(_,i)=>i),async batch=>sizes.push(batch.length),100);
 assert.deepEqual(sizes,[100,100,5]);assert.equal(count,205);
});

test("batch failures report the number of tracks already completed",async()=>{
 let calls=0;
 await assert.rejects(runMusicBatches(Array.from({length:150},(_,i)=>i),async()=>{
  calls++;if(calls===2)throw new Error("batch rejected");
 },100),error=>error.message==="batch rejected"&&error.completed===100);
});

for(const version of [3,4]){
 test(`ID3v2.${version} metadata writing preserves the original MPEG audio payload`,async()=>{
  const {audio,bytes}=makeMp3(version);
  const output=writeMusicId3(bytes,{title:"New title",artist:"Test artist",album:"Test album",genre:"Rock",year:"2026",track:"3",disc:"1"});
  const parsed=await readId3(output);
  assert.equal(parsed.tags.TIT2,"New title");
  assert.equal(parsed.tags.TPE1,"Test artist");
  assert.equal(parsed.tags.TALB,"Test album");
  assert.deepEqual(parsed.audio,audio);
 });
}

test("ID3 writer refuses non-MP3 input without changing the input bytes",()=>{
 const input=Uint8Array.from([1,2,3,4,5]);
 const before=input.slice();
 assert.throws(()=>writeMusicId3(input,{title:"No"}),/MPEG audio header not found/);
 assert.deepEqual(input,before);
});

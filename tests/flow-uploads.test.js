import test from "node:test";
import assert from "node:assert/strict";
import {flowAudioFiles} from "../apps/web/audius.js";
import {inferMusic,repairMusic} from "../apps/api/music-inference.ts";
import {publishFlow,flowStream} from "../apps/api/drive-files.ts";
import {randomUUID} from "node:crypto";

test("album folders skip artwork, empty files and unsupported formats",()=>{
 const files=["01.MP3","cover.jpg","02.flac","clip.mp4","03.opus"].map(name=>({name,size:1}));
 assert.deepEqual(flowAudioFiles([...files,{name:"empty.wav",size:0}]),[files[0],files[2],files[4]]);
});

test("publishing checks the owner's exact version and derives the type from Drive",async()=>{
 const owner=randomUUID(),id=randomUUID(),version=randomUUID();
 const calls=[];
 const db={async query(sql,args){calls.push(args);return {rows:[{name:"01 Song.MP3"}]};}};
 await publishFlow(db,owner,{id,version,album:" Album ",artist:"Artist"},{mediaUrl:async()=>{throw Error("Offline");}});
 assert.deepEqual(calls[0],[owner,id,version]);
 assert.deepEqual(calls.at(-1),[version,"Song","Artist","Album","","","01","","",["artist","album"],"audio/mpeg"]);
 await assert.rejects(publishFlow({query:async()=>({rows:[{name:"movie.mp4"}]})},owner,{id,version}),/audio file/);
});

test("unpublished versions never get a stream URL",async()=>{
 await assert.rejects(flowStream({query:async()=>({rows:[]})},{mediaUrl:()=>assert.fail()},randomUUID()),/unavailable/);
});

test("a failed Flow publication retries the saved version without another Drive upload",async t=>{
 const {publishTrack}=await import("../apps/web/flow-upload.js");
 const item={saved:{id:randomUUID(),version_id:randomUUID()}};
 const bodies=[];
 t.mock.method(globalThis,"fetch",async (url,options)=>{
   assert.equal(url,"/api/account/drive/flow-uploads");
   bodies.push(JSON.parse(options.body));
   return bodies.length===1 ? Response.json({error:"Retry"},{status:503}) : Response.json({ok:true});
 });
 await assert.rejects(publishTrack(item,"Artist","Album"),/Retry/);
 await publishTrack(item,"Artist","Album");
 const expected={id:item.saved.id,version:item.saved.version_id,artist:"Artist",album:"Album"};
 assert.deepEqual(bodies,[expected,expected]);
});

test("tags take priority over folder and filename hints",()=>{
 const tags=inferMusic("02 - Other - Old title.flac",{title:"Song",artist:"Guest",album:"Release",albumArtist:"Band",genre:"Jazz"},"Wrong - Folder");
 assert.deepEqual(tags,{title:"Song",artist:"Guest",album:"Release",genre:"Jazz",albumArtist:"Band",track:"02",disc:"",year:""});
 const fallback=inferMusic("01 - Sunrise.mp3",{},"Artist - Record");
 assert.equal(fallback.artist,"Artist");
 assert.equal(fallback.album,"Record");
 assert.equal(fallback.title,"Sunrise");
 assert.equal(fallback.genre,"");
});

test("repair fills placeholders and filename titles without overwriting edits",()=>{
 const tags=repairMusic("01 - Band - Song.mp3",{artist:"Unknown artist",title:"01 - Band - Song",album:"Unknown album",genre:"Rock"},{artist:"Band",title:"New title",album:"Release",genre:"Pop"});
 assert.equal(tags.title,"New title");
 assert.equal(tags.artist,"Band");
 assert.equal(tags.album,"Release");
 assert.equal(tags.genre,"Rock");
 assert.equal(repairMusic("Song.mp3",{title:"Song"},{title:"Other"},["title"]).title,"Song");
 const various=repairMusic("02 - Guest Artist - Song.mp3",{artist:"Various Artists",albumArtist:"Various Artists",genre:"Unknown genre"},{},[]);
 assert.equal(various.artist,"Guest Artist");
 assert.equal(various.albumArtist,"Various Artists");
 const stale=repairMusic("02 - Guest Artist - Song.mp3",{artist:"Wrong Artist"},{},[]);
 assert.equal(stale.artist,"Guest Artist");
});

test("folder hints include disc, album, artist and genre without exposing full paths",async t=>{
 const {publishTrack}=await import("../apps/web/flow-upload.js");
 const item={file:{webkitRelativePath:"Jazz/Ensemble/Winter/Disc 2/01 Tune.mp3"},saved:{id:randomUUID(),version_id:randomUUID()}};
 t.mock.method(globalThis,"fetch",async (_,options)=>{
   const {folder,folderGenre,folderArtist,folderDisc}=JSON.parse(options.body);
   assert.deepEqual([folder,folderGenre,folderArtist,folderDisc],["Winter","Jazz","Ensemble","2"]);
   return Response.json({ok:true});
 });
 await publishTrack(item,"","");
});


test("per-track Flow artist and genre override shared release defaults",async t=>{
 const {publishTrack}=await import("../apps/web/flow-upload.js");
 const item={file:{name:"02 - Guest Artist - Song.mp3"},saved:{id:randomUUID(),version_id:randomUUID()},artist:"Guest Artist",genre:"Jazz"};
 let body;
 t.mock.method(globalThis,"fetch",async (_,options)=>{body=JSON.parse(options.body);return Response.json({ok:true});});
 await publishTrack(item,"Various Artists","Compilation");
 assert.equal(body.artist,"Guest Artist");
 assert.equal(body.album,"Compilation");
 assert.equal(body.genre,"Jazz");
});

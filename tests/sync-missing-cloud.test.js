import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startSync} from "../apps/desktop/sync-engine.mjs";
const origin="https://sync.test",token="fixture";
const root=await mkdtemp(join(tmpdir(),"zunko-missing-"));
const statePath=join(root,".zunko-state.json");
const tracked={};
const names=["track.mp4","photo.jpg","already removed.txt"];
const hash=createHash("sha256").update("local").digest("hex");
for(const [index,name] of names.entries()) {
 tracked[randomUUID()]={path:name,version:randomUUID(),hash};
 if(index<2)await writeFile(join(root,name),"local");
}
await writeFile(statePath,JSON.stringify({binding:createHash("sha256").update(origin+"\0"+token).digest("hex"),files:tracked,conflicts:names.map(name=>name+" (cloud file missing; local copy retained)")}));
let files=[], limited=false, calls=[], current;
globalThis.fetch=async(url,options)=>{
 const path=new URL(url);
 if(path.pathname.endsWith("/sync-manifest"))return Response.json({files,folders:[]});
 if(path.pathname.endsWith("/sync-upload")){
  assert.equal(path.searchParams.get("ifAbsent"),"1");
  assert.equal(path.searchParams.has("replace"),false);
  let remaining="";
  for await(const data of options.body)remaining+=data;
  assert.equal(remaining,"local");
  const name=decodeURIComponent(options.headers["x-zunko-file-name"]);
  calls.push(name);
  if(limited)return Response.json({error:"rate limit"},{status:429});
  const file={id:path.searchParams.get("upload"),name,folder_id:null,version_id:randomUUID(),bytes:5};
  files.push(file);
  return Response.json({file},{status:201});
 }
 if(path.pathname.endsWith("/sync-download"))return Response.json({url:origin+"/download"});
 if(path.pathname==="/download")return new Response("local");
 throw Error("Unexpected endpoint "+path);
};
const wait=async predicate=>{
 for(let i=0;i<120;i++){
  if(predicate(current))return;
  await new Promise(r=>setTimeout(r,30));
 }
 throw new Error(JSON.stringify(current));
};
const launch=()=>startSync({root,origin,token,onStatus:value=>{current=value;}});
let engine;
try{
 engine=await launch();
 await wait(v=>v?.phase==="Scan complete");
 assert.deepEqual([...current.missingCloudFiles].sort(),names.slice(0,2).sort());
 assert.deepEqual(current.conflicts,[]);
 assert.equal(calls.length,0);
 assert.deepEqual(await engine.resolveMissing("keep",names[0]),{kept:1});
 assert.deepEqual(current.keptMissingCloudFiles,[names[0]]);
 assert.equal(await readFile(join(root,names[0]),"utf8"),"local");
 await engine.stop();
 engine=await launch();
 await wait(v=>v?.phase==="Scan complete");
 assert.deepEqual(current.keptMissingCloudFiles,[names[0]]);
 assert.deepEqual(current.missingCloudFiles,[names[1]]);
 limited=true;
 assert.deepEqual(await engine.resolveMissing("upload",names[1]),{uploaded:0,limited:true,remaining:1});
 limited=false;
 assert.deepEqual(await engine.resolveMissing("upload",names[1]),{uploaded:1,limited:false,remaining:0});
 assert.deepEqual(current.missingCloudFiles,[]);
 assert.deepEqual(current.keptMissingCloudFiles,[names[0]]);
 files.push({id:randomUUID(),name:names[0],folder_id:null,version_id:randomUUID(),bytes:5});
 const count=calls.length;
 assert.deepEqual(await engine.resolveMissing("upload",names[0]),{uploaded:0,limited:false,remaining:0});
 assert.equal(calls.length,count);
 assert.deepEqual(current.keptMissingCloudFiles,[]);
 await engine.stop();
 console.log("Older issue state, missing-only grouping, keep across restart, explicit upload, rate limit, and avoiding re-upload when a cloud copy returns passed.");
}finally{await engine?.stop();await rm(root,{recursive:true,force:true});}

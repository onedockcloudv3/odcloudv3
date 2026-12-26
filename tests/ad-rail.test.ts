import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {adImage,adLink,adRailFor,saveAdRail,validateAdRail,emptyAdRail} from "../apps/api/ad-rail.ts";

const png=Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),Buffer.alloc(60,1)]).toString("base64");
const config={...emptyAdRail,revision:3,enabled:true,hasImage:true,link:"https://example.org/offer",alt:'A "quoted" <ad>'};

test("ad images must be real PNG, JPEG, WebP or GIF files within the size limit",()=>{
  assert.equal(adImage("data:image/png;base64,"+png).type,"image/png");
  for(const bad of ["data:image/svg+xml;base64,AAAA","data:image/png;base64,"+Buffer.alloc(60).toString("base64"),"x",5,null])
    assert.throws(()=>adImage(bad),/PNG, JPEG/);
});

test("ad links allow only https URLs or site paths",()=>{
  assert.equal(adLink(""),"");
  assert.equal(adLink("/features"),"/features");
  for(const bad of ["javascript:alert(1)","//evil.com","http://x.org","https://u:p@x.org","/a b"])assert.throws(()=>adLink(bad));
});

test("settings validation rejects unknown audiences and widths",()=>{
  const ok={enabled:true,audience:"all",width:200,link:"",alt:"",label:"Advertisement"};
  assert.equal(validateAdRail(ok).width,200);
  assert.throws(()=>validateAdRail({...ok,audience:"nobody"}));
  assert.throws(()=>validateAdRail({...ok,width:250}));
  assert.throws(()=>validateAdRail({...ok,label:""}));
});

test("the advertising side area is not shown on any page",()=>{
  for(const path of ["/","/home","/drive","/music","/photos","/videos","/radio","/office","/life","/vault","/transfer","/account","/admin","/dj"]){
    assert.equal(adRailFor(config,path,true),null);
    assert.equal(adRailFor({...config,enabled:false},path,false),null);
  }
});

test("saving needs an image before enabling and detects stale revisions",async()=>{
  const body={enabled:true,audience:"all",width:200,link:"",alt:"",label:"Advertisement",revision:0};
  const noImage={query:async(sql:string)=>sql.includes("FOR UPDATE")?{rows:[{has_image:false}]}:{rowCount:1}} as unknown as PoolClient;
  await assert.rejects(saveAdRail(noImage,"a",body),/Upload an image/);
  const stale={query:async(sql:string)=>sql.includes("FOR UPDATE")?{rows:[{has_image:true}]}:{rowCount:0}} as unknown as PoolClient;
  await assert.rejects(saveAdRail(stale,"a",body),/Another administrator/);
});

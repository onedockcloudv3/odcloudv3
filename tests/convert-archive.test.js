import test from "node:test";
import assert from "node:assert/strict";
import {detectFormat,targets,archiveOutputs} from "../apps/web/convert-core.js";
import {safePath,createArchive,listArchive,convertArchive,archiveOptions} from "../apps/web/convert-archive.js";
const file=(data,name)=>new File([data],name);
test("archive registry and unsafe path validation",()=>{
 for(const f of ["zip","tar","tgz","gz","7z","rar"])assert.deepEqual(new Set(targets(f)),new Set([...archiveOutputs,"extract"]));
 for(const s of ["../bad","/etc/passwd","a/../b","a\\b","C:foo","__proto__/x","x/CON.txt","x.","x//y"])assert.throws(()=>safePath(s),s);
 assert.equal(safePath("folder/hello.txt"),"folder/hello.txt");
 assert.throws(()=>archiveOptions({level:3}));
});
test("real archive creation, listing, selective extraction and conversion",async()=>{
 const files=[file("hello world","hello.txt"),file("another file","another.txt")];
 for(const target of ["zip","tar","tgz","7z"]){
  const result=await createArchive(files,target),name=result.filename,f=file(result.blob,name);
  assert.equal(detectFormat(await f.slice(0,512).arrayBuffer(),name),target,target);
  const list=await listArchive(f,target);assert.equal(list.length,2,target);
  const extracted=await convertArchive(f,target,"extract",{},["hello.txt"]);assert.equal(await extracted.blob.text(),"hello world",target);
  const converted=await convertArchive(f,target,"zip");assert.equal((await listArchive(file(converted.blob,"converted.zip"),"zip")).length,2,target);
 }
 const gz=await createArchive([files[0]],"gz",{level:9});assert.equal(gz.filename,"hello.txt.gz");assert.equal(await (await convertArchive(file(gz.blob,gz.filename),"gz","extract")).blob.text(),"hello world");
 await assert.rejects(createArchive(files,"gz"),/one file/);
});
test("real AES-256 ZIP encryption, wrong-password rejection and metadata listing",async()=>{
 const result=await createArchive([file("private","private.txt")],"zip",{outputPassword:"correct horse",level:9}),f=file(result.blob,"protected.zip");
 const entries=await listArchive(f,"zip");assert.equal(entries[0].encrypted,true);
 await assert.rejects(convertArchive(f,"zip","extract",{},null),/password/i);
 await assert.rejects(convertArchive(f,"zip","extract",{password:"wrong"}),/password/i);
 assert.equal(await (await convertArchive(f,"zip","extract",{password:"correct horse"})).blob.text(),"private");
});

function rarStored(name,text){
 const enc=Buffer.from(name),data=Buffer.from(text),crc=b=>{let c=-1;for(const n of b){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^-1)>>>0;},header=(type,flags,body)=>{const b=Buffer.alloc(7+body.length);b[2]=type;b.writeUInt16LE(flags,3);b.writeUInt16LE(b.length,5);body.copy(b,7);b.writeUInt16LE(crc(b.subarray(2))&65535,0);return b;};
 const main=header(0x73,0,Buffer.alloc(6)),body=Buffer.alloc(25+enc.length);
 body.writeUInt32LE(data.length,0);body.writeUInt32LE(data.length,4);body[8]=3;body.writeUInt32LE(crc(data),9);body[17]=20;body[18]=0x30;body.writeUInt16LE(enc.length,19);body.writeUInt32LE(0o100644,21);enc.copy(body,25);
 return Buffer.concat([Buffer.from([0x52,0x61,0x72,0x21,0x1a,0x07,0x00]),main,header(0x74,0x8000,body),data,header(0x7b,0,Buffer.alloc(0))]);
}
test("real RAR4 stored archive listing and extraction",async()=>{
 const f=file(rarStored("note.txt","RAR works"),"sample.rar");assert.equal(detectFormat(await f.arrayBuffer(),f.name),"rar");
 const entries=await listArchive(f,"rar");assert.equal(entries[0].name,"note.txt");assert.equal(await (await convertArchive(f,"rar","extract")).blob.text(),"RAR works");
});
test("ZIP traversal and inflated size declarations are rejected before extraction",async()=>{
 const {pack}=await import("../apps/web/office-zip.js");
 await assert.rejects(listArchive(file(pack({"../evil.txt":"test"}),"evil.zip"),"zip"),/unsafe/i);
 const bytes=new Uint8Array(await pack({"safe.txt":"test"}).arrayBuffer()),view=new DataView(bytes.buffer);for(let i=0;i+46<bytes.length;i++){if(view.getUint32(i,true)===0x02014b50){view.setUint32(i+24,55*1024*1024,true);break;}}
 await assert.rejects(listArchive(file(bytes,"bomb.zip"),"zip"));
});

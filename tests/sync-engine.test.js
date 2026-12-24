import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {safeName,scan} from "../apps/desktop/sync-engine.mjs";
test("desktop rejects unsafe and reserved names",()=>{
 for(const name of ["..",".","a/b","a\\b","CON","NUL.txt","trailing.","a:b",".zunko-state.json"])assert.throws(()=>safeName(name));
 assert.equal(safeName("My document.txt"),"My document.txt");
});
test("desktop scans nested files and ignores internal state",async()=>{
 const root=await mkdtemp(path.join(tmpdir(),"zunko-test-"));
 try{
 await mkdir(path.join(root,"docs"));
 await writeFile(path.join(root,"docs","hello.txt"),"hello");
 await writeFile(path.join(root,".zunko-state.json"),"{}");
 const before=await scan(root);
 assert.deepEqual(Object.keys(before),["docs/hello.txt"]);
 await writeFile(path.join(root,"docs","hello.txt"),"world");
 const after=await scan(root);
 assert.notEqual(before["docs/hello.txt"].hash,after["docs/hello.txt"].hash);
 }finally{await rm(root,{recursive:true,force:true});}
});

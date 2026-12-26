import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {scan} from "../apps/desktop/sync-engine.mjs";
test("empty folders are discovered and recovery files are excluded",async()=>{
 const root=await mkdtemp(path.join(tmpdir(),"zunko-"));
 try{
 await mkdir(path.join(root,"empty","nested"),{recursive:true});
 await mkdir(path.join(root,".zunko-recovery"));
 await writeFile(path.join(root,".zunko-recovery","original"),"keep");
 await writeFile(path.join(root,"constructor"),"safe");
 const dirs=[];const files=await scan(root,dirs);
 assert.deepEqual(dirs.sort(),["empty","empty/nested"]);
 assert.deepEqual(Object.keys(files),["constructor"]);
 assert.equal(files.constructor.bytes,4);
 }finally{await rm(root,{recursive:true,force:true});}
});

import {createHash} from "node:crypto";
import {spawn,spawnSync} from "node:child_process";
export async function verifyAudio(url:string,expected:string|null,bytes:number):Promise<{status:string;detail:string}>{
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),120000);
 let child:ReturnType<typeof spawn>|undefined;
 try{
 const response=await fetch(url,{signal:controller.signal});if(!response.ok||!response.body)return {status:"unverified",detail:"Storage download failed"};
 const hash=createHash("sha256");let size=0;
 child=spawn("ffmpeg",["-v","error","-xerror","-i","pipe:0","-map","0:a:0","-f","null","-"],{stdio:["pipe","ignore","pipe"]});
 const proc=child;let unavailable=false;let stderr="";proc.stderr?.on("data",b=>{stderr=(stderr+String(b)).slice(-500);});proc.stdin?.on("error",()=>{});
 const exit=new Promise<number|null>(resolve=>{proc.once("error",()=>{unavailable=true;resolve(null);});proc.once("close",resolve);});
 const reader=response.body.getReader();try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>bytes){await reader.cancel();return {status:"broken",detail:"Downloaded size exceeds recorded size"};}hash.update(part.value);if(proc.stdin&&!proc.stdin.destroyed&&!proc.stdin.write(part.value))await new Promise<void>(resolve=>{const done=()=>{proc.stdin?.off("drain",done);proc.stdin?.off("close",done);controller.signal.removeEventListener("abort",done);resolve();};proc.stdin?.once("drain",done);proc.stdin?.once("close",done);controller.signal.addEventListener("abort",done,{once:true});if(proc.stdin?.destroyed||controller.signal.aborted)done();});}}finally{reader.releaseLock();}
 proc.stdin?.end();const digest=hash.digest("hex");if(size!==bytes||expected&&digest!==expected)return {status:"broken",detail:"Full-file size or SHA-256 mismatch"};
 const code=await Promise.race([exit,new Promise<null>(resolve=>controller.signal.addEventListener("abort",()=>resolve(null),{once:true}))]);
 if(unavailable||code===null)return {status:"unverified",detail:"Full-file integrity checked; decoder unavailable or timed out"};
 if(code!==0)return {status:"suspect",detail:"Audio decoder reported an error: "+stderr.slice(0,250)};
 return {status:"ok",detail:"Full-file integrity and audio decoding passed"};
 }catch{return {status:"unverified",detail:"Full-file check interrupted or timed out"};}finally{clearTimeout(timer);controller.abort();child?.kill();}
}

export function audioEngineStatus(){return Object.fromEntries(["ffmpeg","ffprobe"].map(name=>{const r=spawnSync(name,["-version"],{encoding:"utf8",timeout:3000,maxBuffer:65536});return [name,{available:r.status===0,version:r.status===0?r.stdout.split("\\n")[0].slice(0,200):null}];}));}

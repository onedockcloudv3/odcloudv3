import {DriveError} from "./drive.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function musicBrainzURL(q:URLSearchParams){
 const path=q.get("path")||"",params=new URLSearchParams({fmt:"json"});
 if(path==="recording"){
  const query=(q.get("query")||"").trim();
  if(!query||query.length>200)throw new DriveError(400,"Enter an artist or recording name (maximum 200 characters).");
  params.set("query",query);params.set("limit","10");
 }else if(/^(release|artist)\//.test(path)&&uuid.test(path.slice(path.indexOf("/")+1))){
  params.set("inc",path.startsWith("release/")?"labels+recordings":"url-rels");
 }else throw new DriveError(400,"Invalid MusicBrainz lookup.");
 return "https://musicbrainz.org/ws/2/"+path+"?"+params;
}
function retryDelay(response:Response,fallback:number){
 const value=response.headers.get("retry-after");
 if(value){const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>=0)return Math.min(30000,Math.max(1000,seconds*1000));const date=Date.parse(value);if(Number.isFinite(date))return Math.min(30000,Math.max(1000,date-Date.now()));}
 return fallback;
}
export function createMusicBrainzClient(fetcher:typeof fetch=fetch,interval=1200,retryMs=1500){
 const cache=new Map<string,{expires:number;data:object}>(),pending=new Map<string,Promise<object>>();
 let tail:Promise<unknown>=Promise.resolve(),next=0;
 return async(q:URLSearchParams)=>{
  const url=musicBrainzURL(q),hit=cache.get(url);if(hit&&hit.expires>Date.now())return hit.data;
  const existing=pending.get(url);if(existing)return existing;
  if(pending.size>=20)throw new DriveError(429,"MusicBrainz lookup queue is busy. Wait a moment and retry.");
  const task=tail.then(async()=>{
   let response:Response|undefined,lastError:unknown;
   for(let attempt=0;attempt<2;attempt++){
    await new Promise(r=>setTimeout(r,Math.max(0,next-Date.now())));next=Date.now()+interval;
    try{
     response=await fetcher(url,{headers:{"User-Agent":"OneDock/1.0 (https://onedock.cloud)","Accept":"application/json"},signal:AbortSignal.timeout(15000)});
     if(response.ok)break;
     if(attempt===0&&[429,502,503,504].includes(response.status)){next=Date.now()+retryDelay(response,retryMs);await response.body?.cancel().catch(()=>{});continue;}
     throw new DriveError(response.status===429?429:503,"MusicBrainz returned HTTP "+response.status+". Please retry shortly.");
    }catch(error){lastError=error;if(error instanceof DriveError)throw error;if(attempt===1)throw new DriveError(503,"Could not connect to MusicBrainz. Check your connection and retry.");next=Date.now()+retryMs;}
   }
   if(!response?.ok)throw lastError instanceof Error?lastError:new DriveError(503,"MusicBrainz is temporarily unavailable.");
   let data:unknown;try{data=await response.json();}catch{throw new DriveError(502,"MusicBrainz returned an unreadable response. Please retry.");}
   if(!data||typeof data!=="object"||Array.isArray(data))throw new DriveError(502,"MusicBrainz returned an invalid response.");
   if(cache.size>=500)cache.delete(cache.keys().next().value!);cache.set(url,{expires:Date.now()+3600000,data});return data;
  });
  tail=task.catch(()=>{});pending.set(url,task);try{return await task;}finally{pending.delete(url);}
 };
}
export const lookupMusicBrainz=createMusicBrainzClient();

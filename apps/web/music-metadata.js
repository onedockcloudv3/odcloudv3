// Shared browser-side MusicBrainz request queue. Requests only start after an explicit user action.
const cache=new Map(),pending=new Map();let tail=Promise.resolve(),next=0;
export async function musicBrainz(path,params={}){
 if(!/^(recording|release|artist)(\/[a-f0-9-]{36})?$/.test(path))return Promise.reject(Error("Invalid MusicBrainz lookup."));
 const query=new URLSearchParams({...params,path}),url="/api/account/drive/musicbrainz?"+query.toString();
 const hit=cache.get(url);if(hit&&Date.now()-hit.at<300000)return Promise.resolve(hit.data);
 if(pending.has(url))return pending.get(url);
 const task=tail.then(async()=>{
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,next-Date.now())));next=Date.now()+1200;
  let response;try{response=await fetch(url,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});}catch{throw new Error("Could not reach the OneDock MusicBrainz service. Check your connection and retry.");}
  let data;try{data=await response.json();}catch{throw new Error("The MusicBrainz service returned an unreadable response. Please retry.");}
  if(!response.ok){if(response.status===429||response.status===503)next=Date.now()+5000;throw new Error(typeof data.error==="string"?data.error:"MusicBrainz lookup failed (HTTP "+response.status+").");}
  if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("MusicBrainz returned an invalid response.");
  if(cache.size>=100)cache.delete(cache.keys().next().value);cache.set(url,{at:Date.now(),data});return data;
 });
 tail=task.catch(()=>{});pending.set(url,task);try{return await task;}finally{pending.delete(url);}
}
export function metadataFilename(template,tags,name){
 const extension=name.match(/\.[a-z0-9]{1,8}$/i)?.[0]||"";
 const stem=template.replace(/\{(artist|album|title|year|track|disc)\}/g,(_,key)=>String(tags[key]||"Unknown")).replace(/[\\/:*?"<>|\x00-\x1f]/g,"-").trim().replace(/[. ]+$/g,"").slice(0,180);
 if(!stem||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem))throw Error("Invalid filename");
 return stem+extension;
}

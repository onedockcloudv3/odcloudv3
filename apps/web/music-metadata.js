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


/**
 * Resolve the visible tag values in precedence order:
 * filename defaults < browser cache < authoritative OneDock server metadata.
 * The current server record must win over stale browser-cached values.
 */
export function mergeMusicTags(file,stored={}){
 const base=String(file?.name||"").replace(/\.[^.]+$/,"");
 const parts=base.split(" - ");
 return {
  title:parts.length>1?parts.slice(1).join(" - "):base,
  artist:parts.length>1?parts[0]:"Unknown artist",
  album:"Unknown album",
  genre:"Unknown genre",
  year:"Unknown year",
  ...(stored||{}),
  ...(file?.audio_metadata||{})
 };
}

/** Return the selected tracks, or the supplied current view when none are selected. */
export function selectMusicTracks(files,ids,fallback=[]){
 const selected=new Set((ids||[]).map(String));
 return selected.size?files.filter(file=>selected.has(String(file.id))):[...fallback];
}

/**
 * Process bounded batches and retain an accurate completed count on failure.
 * Callers can report partial success instead of incorrectly saying zero tracks saved.
 */
export async function runMusicBatches(items,send,limit=100){
 if(!Number.isInteger(limit)||limit<1)throw new Error("Invalid batch size.");
 let completed=0;
 for(let offset=0;offset<items.length;offset+=limit){
  const batch=items.slice(offset,offset+limit);
  try{await send(batch);completed+=batch.length;}
  catch(error){
   const failure=error instanceof Error?error:new Error(String(error));
   failure.completed=completed;
   throw failure;
  }
 }
 return completed;
}

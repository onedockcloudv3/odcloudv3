// Persistent drafts are opt-in on this browser. Never cache authenticated API responses.
const prefix="zunko-office-draft:";
let accountScope=null;export function setDraftAccount(id){accountScope=id;}
function browserStorage(name){try{return globalThis[name];}catch{return undefined;}}
export function persistentDraftsEnabled(){try{return browserStorage("localStorage")?.getItem("zunko-office-persistent-drafts")==="yes";}catch{return false;}}
export function setPersistentDrafts(enabled){const storage=browserStorage("localStorage");if(!storage)return false;try{if(enabled)storage.setItem("zunko-office-persistent-drafts","yes");else{storage.removeItem("zunko-office-persistent-drafts");for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key?.startsWith(prefix))storage.removeItem(key);}}return true;}catch{return false;}}
export function draftStore(id,storage){
 const key=prefix+(storage?"":accountScope?accountScope+":":"session:")+id;
 const session=storage??browserStorage("sessionStorage");
 const persistent=()=>storage?undefined:persistentDraftsEnabled()&&accountScope?browserStorage("localStorage"):undefined;
 function readFrom(s){try{const d=JSON.parse(s?.getItem(key)||"null");return d&&d.id===id&&Number.isSafeInteger(d.revision)&&typeof d.title==="string"&&d.content&&typeof d.content==="object"?d:null;}catch{return null;}}
 return {read(){const a=readFrom(session),b=readFrom(persistent());return !a?b:!b?a:(a.updatedAt??0)>=(b.updatedAt??0)?a:b;},
 write(d){const value=JSON.stringify({...d,id,updatedAt:Date.now()});let saved=false;for(const target of [session,persistent()]){if(!target)continue;try{target.setItem(key,value);saved=true;}catch{}}return saved;},
 clear(){for(const target of [session,storage?undefined:browserStorage("localStorage")])try{target?.removeItem(key);}catch{}}
 };
}
export function installReconnect(save){const online=()=>{void save();};window.addEventListener("online",online);return ()=>window.removeEventListener("online",online);}
export function recoveryPayload(draft,revision){return draft&&draft.revision===revision?{id:draft.id,revision,title:draft.title,content:draft.content}:null;}

// Offline copies are explicit, owner-only and stored on this private device.
let scope=null;
export function setOfflineScope(id){scope=typeof id==="string"&&/^[a-f0-9-]{36}$/i.test(id)?id:null;}
export function offlineScope(){return scope;}
function database(){return new Promise((resolve,reject)=>{const req=indexedDB.open("zunko-office-offline",1);req.onupgradeneeded=()=>req.result.createObjectStore("documents",{keyPath:"key"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function operation(mode,fn){const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction("documents",mode),req=fn(tx.objectStore("documents"));tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
function key(id){if(!scope)throw Error("Offline account not selected.");return scope+":"+id;}
export async function pinDocument(doc){if(doc.access_role!=="owner"||doc.owner_id!==scope)throw Error("Only your own documents can be kept offline.");await operation("readwrite",s=>s.put({key:key(doc.id),account:scope,document:doc}));}
export async function offlineDocument(id){return (await operation("readonly",s=>s.get(key(id))))?.document;}
export async function offlineDocuments(){if(!scope)return [];return (await operation("readonly",s=>s.getAll())).filter(x=>x.account===scope).map(x=>x.document);}
export async function removeOfflineDocument(id){await operation("readwrite",s=>s.delete(key(id)));}
export async function offlineAccounts(){return [...new Set((await operation("readonly",s=>s.getAll())).map(x=>x.account))];}
const rememberedAccountKey = "zunko-office-offline-account";
export function rememberOfflineAccount() {
  if (scope) localStorage.setItem(rememberedAccountKey, scope);
}
export function rememberedOfflineAccount() {
  return localStorage.getItem(rememberedAccountKey);
}

export async function createOfflineDocument({kind, title, content}) {
  const doc = {
    id: crypto.randomUUID(), owner_id: scope, access_role: "owner",
    kind, title, content, revision: 0, localOnly: true, offlineDirty: true,
    updated_at: new Date().toISOString(),
  };
  await pinDocument(doc);
  return doc;
}

export async function saveOfflineDocument(id, revision, title, content) {
  const doc = await offlineDocument(id);
  if (!doc || doc.revision !== revision) throw Error("The local copy changed. Reopen it before saving.");
  if (new Blob([JSON.stringify(content)]).size > 262144) throw Error("The document exceeds the 256 KiB limit.");
  const saved = {...doc, title, content, offlineDirty: true, updated_at: new Date().toISOString()};
  await pinDocument(saved);
  return saved;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export async function syncOfflineDocuments(api, draftStore) {
  const results = [];
  for (const doc of await offlineDocuments()) {
    const store = draftStore(doc.id);
    const draft = store.read();
    if (!draft && !doc.offlineDirty) continue;

    const state = (state, message) => ({id: doc.id, title: doc.title, state, message});
    const payload = draft ?? doc;
    try {
      let saved;
      if (doc.localOnly) {
        const result = await api("create", {
          localId: doc.id, kind: doc.kind, title: payload.title, content: payload.content,
        });
        saved = result.document;
        if (result.replayed && (saved.title !== payload.title ||
            JSON.stringify(canonical(saved.content)) !== JSON.stringify(canonical(payload.content)))) {
          results.push(state("conflict", "A cloud copy already exists. Your local copy is retained."));
          continue;
        }
      } else {
        const {document: remote} = await api("open", null, "?id=" + encodeURIComponent(doc.id));
        if (remote.access_role !== "owner" || remote.revision !== payload.revision) {
          results.push(state("conflict"));
          continue;
        }
        ({document: saved} = await api("save", {
          id: doc.id, revision: payload.revision, title: payload.title, content: payload.content,
        }));
      }
      const latest = store.read();
      const latestCopy = await offlineDocument(doc.id);
      if (latestCopy && latestCopy.updated_at === doc.updated_at && latest?.updatedAt === draft?.updatedAt) {
        await pinDocument({...saved, access_role: "owner"});
        if (draft) store.clear();
        results.push(state("saved"));
      } else {
        results.push(state("pending", "The local copy was edited while synchronisation was running."));
      }
    } catch (error) {
      results.push(state("pending", error.message));
    }
  }
  return results;
}

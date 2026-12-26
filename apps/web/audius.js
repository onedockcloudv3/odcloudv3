// Public, ungated Audius catalogue; no audio files are copied into Drive.
const base="https://api.audius.co/v1";
export function audiusStream(id){
 if(!/^[A-Za-z0-9]+$/.test(id))throw Error("Invalid Audius track");
 return base+"/tracks/"+encodeURIComponent(id)+"/stream?app_name=Zunko";
}
export function audiusTrack(t){
 if(!t||typeof t.id!=="string"||! /^[A-Za-z0-9]+$/.test(t.id)||t.is_stream_gated||t.is_unlisted||t.is_delete||t.is_available===false||Object.keys(t.stream_conditions||{}).length)return null;
 return {id:"audius:"+t.id,source:"audius",name:String(t.title||"Untitled"),artist:String(t.user?.name||"Unknown artist"),artwork_url:t.artwork?.["480x480"]||t.artwork?.["150x150"],genre:t.genre,mood:t.mood,tags:String(t.tags||""),artist_id:t.user?.id,duration:t.duration,playable:true};
}
export function flowTrackMatches(track,query="",genre=""){
 const normalize=value=>String(value??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
 const fields=[track.name,track.title,track.artist,track.albumArtist,track.album,track.genre,track.tags].map(normalize).join(" ");
 const terms=normalize(query).split(/\s+/).filter(Boolean);
 return (!genre||normalize(track.genre)===normalize(genre))&&terms.every(term=>fields.includes(term));
}
export function rankTracks(items,query="",seed=null){const words=s=>String(s||"").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);const q=words(query);const score=t=>{const title=words(t.name),artist=words(t.artist),tags=words(t.tags);return q.reduce((n,w)=>n+(title.includes(w)?5:0)+(artist.includes(w)?4:0)+(tags.includes(w)?1:0),0)+(seed?(t.genre===seed.genre?4:0)+(t.mood&&t.mood===seed.mood?3:0)+words(seed.tags).filter(w=>tags.includes(w)).length:0);};return items.filter(t=>!seed||t.id!==seed.id).slice().sort((a,b)=>score(b)-score(a));}
const cache=new Map();
export async function catalogue({query="",genre="",mode="trending",offset=0}={},signal){
 const params=new URLSearchParams({app_name:"Zunko",limit:"24",offset:String(offset)});
 if(query)params.set("query",query.slice(0,150));
 if(genre)params.set("genre",genre);
 const url=base+"/tracks/"+(query?"search":mode==="latest"?"latest":"trending")+"?"+params;
 const hit=cache.get(url);if(hit&&Date.now()-hit.time<60000)return hit.tracks;
 const response=await fetch(url,{signal,credentials:"omit"});
 if(!response.ok)throw Error(response.status===429?"The music catalogue is busy. Please try again shortly.":"Music catalogue unavailable.");
 const data=await response.json();if(!Array.isArray(data.data))throw Error("Invalid catalogue response");
 const tracks=rankTracks(data.data.map(audiusTrack).filter(Boolean),query);Object.defineProperty(tracks,"rawCount",{value:data.data.length});
 if(cache.size>=40)cache.delete(cache.keys().next().value);
 cache.set(url,{time:Date.now(),tracks});return tracks;
}
import {flowAudioFiles, publishTrack} from "./flow-upload.js";
export {flowAudioFiles};
function sourceBadge(source){
 const badge=document.createElement("small");
 badge.className="flow-source";
 badge.textContent=source;
 badge.title=source==="Audius"?"Streamed from Audius":"Published by a Zunko admin";
 return badge;
}
export function renderAudius(player,openDisplaySettings=()=>{}){
 const root=document.createElement("section");root.className="music-home-section zunko-flow";root.id="audius-discovery";
 const h=document.createElement("h3");h.textContent="Zunko Flow";
 const p=document.createElement("p");p.textContent="Discover independent music, new releases and trending tracks.";
 const form=document.createElement("form"),q=document.createElement("input"),genre=document.createElement("select"),mode=document.createElement("select"),submit=document.createElement("button");
 q.type="search";q.placeholder="Search tracks or artists";q.maxLength=150;q.setAttribute("aria-label","Search Zunko Flow");
 for(const g of ["","Electronic","Hip-Hop/Rap","Lo-Fi","House","Pop","Rock","Ambient","Jazz","Classical","R&B/Soul","Metal","Folk","Reggae","Country","Blues"])genre.add(new Option(g||"All genres",g));
 genre.setAttribute("aria-label","Genre");mode.add(new Option("Trending","trending"));mode.add(new Option("New releases","latest"));mode.setAttribute("aria-label","Catalogue");
 submit.textContent="Search";submit.type="submit";form.append(q,genre,mode,submit);form.className="audius-search";
 const status=document.createElement("p");status.setAttribute("role","status");const list=document.createElement("div");list.className="music-album-cards";list.id="flow-track-list";
 const more=document.createElement("nav");more.className="flow-pagination";more.setAttribute("aria-label","Trending tracks pages");more.hidden=true;
 const previous=document.createElement("button");previous.type="button";previous.textContent="Previous";
 const pageLabel=document.createElement("span");pageLabel.className="flow-page-label";pageLabel.textContent="Page 1";
 const next=document.createElement("button");next.type="button";next.textContent="Next";more.append(previous,pageLabel,next);
const style=document.createElement("style");style.textContent=`
 .zunko-flow{background:var(--z-surface)!important;color:var(--z-text)!important;min-width:0;padding:16px;border-radius:12px;border:1px solid var(--z-border)}
 .zunko-flow>p,.zunko-flow>small,.zunko-flow [role=status]{color:var(--z-muted)!important}
 .zunko-flow .flow-hero{display:flex;align-items:center;gap:16px;background:var(--z-soft)!important;color:var(--z-text)!important;padding:20px;border-radius:12px;margin-bottom:16px}
 .flow-hero svg{width:64px;height:64px;flex:none}.flow-hero h3{font-size:26px;margin:0;color:var(--z-accent)!important}.flow-hero p{margin:4px 0;color:var(--z-muted)!important}
 .zunko-flow .audius-search{display:grid;grid-template-columns:minmax(120px,2fr) minmax(100px,1fr) minmax(100px,1fr) auto;gap:8px}
 .zunko-flow input,.zunko-flow select{background:var(--z-bg)!important;color:var(--z-text)!important;border:1px solid var(--z-border)!important;border-radius:8px;padding:9px;min-width:0}
 .zunko-flow .flow-genres{display:flex;gap:8px;overflow-x:auto;padding:12px 0;white-space:nowrap}
 .zunko-flow .flow-genres button{background:var(--z-soft)!important;color:var(--z-text)!important;border:1px solid var(--z-border);border-radius:20px;padding:8px 12px;flex:none}
 .zunko-flow .flow-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.flow-tools h3{margin-right:auto;color:var(--z-text)!important}
 .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save){background:var(--z-accent)!important;color:var(--z-on-accent)!important;border:1px solid var(--z-accent);border-radius:7px;padding:8px 12px;cursor:pointer;font-weight:700}
 .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save):hover{background:var(--z-hover,var(--z-accent))!important;color:var(--z-on-accent)!important;border-color:var(--z-hover,var(--z-accent))}
 .zunko-flow button:disabled{opacity:.5;cursor:not-allowed}
 .zunko-flow #flow-track-list.music-album-cards{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(min(100%,170px),1fr))!important;align-items:stretch;gap:12px!important;width:100%;min-width:0;padding-bottom:190px;box-sizing:border-box}
 .zunko-flow .flow-track{display:flex;flex-direction:column;align-items:stretch;min-width:0;min-height:0;border:1px solid var(--z-border);border-radius:10px;padding:8px;background:var(--z-surface)!important;color:var(--z-text)!important;overflow:hidden;box-sizing:border-box}
 .zunko-flow .music-album-card{display:flex;flex-direction:column;align-items:stretch;width:100%;min-width:0;background:transparent!important;color:var(--z-text)!important;text-align:left;border:0;padding:0;gap:5px}
 .zunko-flow .music-album-card strong,.zunko-flow .music-album-card small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--z-text)!important}.zunko-flow .music-album-card small{color:var(--z-muted)!important}
 .flow-art-placeholder{display:grid;place-items:center;aspect-ratio:1;background:var(--z-soft);color:var(--z-accent);font-size:32px;border-radius:8px}
 .zunko-flow .flow-save{width:100%;font-size:12px;margin-top:8px}.zunko-flow .flow-track .music-album-card{display:flex;flex-direction:column;align-items:stretch;flex:1;min-height:0;gap:6px}.zunko-flow .flow-track .music-album-card img,.zunko-flow .flow-track .flow-art-placeholder{display:block;width:100%;aspect-ratio:1;max-height:none;object-fit:cover;flex:none}.zunko-flow .flow-track .music-album-card strong,.zunko-flow .flow-track .music-album-card small{display:block;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.zunko-flow .flow-track .flow-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:7px;min-width:0}.zunko-flow .flow-track .flow-actions button{display:inline-flex;align-items:center;justify-content:center;flex:1 1 auto;width:auto;min-width:0;max-width:100%;min-height:36px;height:auto;padding:7px 10px;margin:0;overflow:visible;white-space:normal;text-indent:0;position:static;border-radius:8px;font-size:12px;line-height:1.25;font-weight:700;gap:5px}.zunko-flow .flow-track .flow-actions button::after{content:none!important;display:none!important}.zunko-flow .flow-track .flow-actions button[aria-label="Artist profile"],.zunko-flow .flow-track .flow-actions button[aria-label="Related tracks"]{flex:0 1 auto}.zunko-flow .flow-track .flow-actions button[aria-pressed="true"]{background:#594019!important;color:#ffdc69!important;border-color:#eab74b!important}
 .zunko-flow .flow-list{grid-template-columns:1fr}.flow-list .flow-track{display:flex;align-items:center;gap:12px}.zunko-flow .flow-list .music-album-card{display:grid;grid-template-columns:48px minmax(0,1fr);align-items:center;column-gap:10px}.zunko-flow .flow-list .music-album-card :is(img,.flow-art-placeholder){grid-row:span 2;width:48px!important;height:48px}.zunko-flow .flow-list .flow-save{width:auto;flex:none;margin:0}
 @media(max-width:900px){.zunko-flow #flow-track-list.music-album-cards:not(.flow-list){grid-template-columns:repeat(4,minmax(0,1fr))!important}}\n  @media(max-width:650px){.zunko-flow{padding:10px}.zunko-flow .audius-search{grid-template-columns:1fr 1fr}.zunko-flow .audius-search input{grid-column:1/-1}.zunko-flow #flow-track-list.music-album-cards:not(.flow-list){grid-template-columns:repeat(3,minmax(0,1fr))!important}}


 /* OneDock Flow contrast: match the navy/blue My Music workspace palette. */
 .zunko-flow{
   background:#0d1b32!important;color:#f3f7ff!important;border:1px solid #29466b!important;
 }
 .zunko-flow>h3,.zunko-flow>p,.zunko-flow [role=status],
 .zunko-flow .flow-tools h3{color:#f3f7ff!important}
 .zunko-flow>p,.zunko-flow [role=status]{color:#b9cbe4!important}
 .zunko-flow .flow-hero{
   background:linear-gradient(115deg,#102b50,#174b83 58%,#253d78)!important;
   color:#fff!important;border:1px solid #3975b4!important;
 }
 .zunko-flow .flow-hero :is(h3,p){color:#fff!important}
 .zunko-flow .flow-genres button{
   background:#172b49!important;color:#e8f2ff!important;border:1px solid #36577f!important;
 }
 .zunko-flow .flow-genres button:hover,
 .zunko-flow .flow-genres button[aria-pressed=true]{
   background:#145fc2!important;color:#fff!important;border-color:#55a5ff!important;
 }
 .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save){
   background:linear-gradient(135deg,#0879e8,#315ce6)!important;color:#fff!important;
   border:1px solid #4d9fff!important;
 }
 .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save):hover{
   background:#1767c9!important;color:#fff!important;border-color:#8bc5ff!important;
 }
 .zunko-flow input,.zunko-flow select{
   background:#101f37!important;color:#f5f8ff!important;border:1px solid #385477!important;
 }
 .zunko-flow input::placeholder{color:#a9bdd8!important;opacity:1}
 .zunko-flow .flow-track{
   background:#14243d!important;color:#f3f7ff!important;border:1px solid #304b70!important;
 }
 .zunko-flow .music-album-card :is(strong,small){color:#f3f7ff!important}
 .zunko-flow .music-album-card small:not(.flow-source){color:#b9cbe4!important}
 .zunko-flow .flow-source{color:#c6ddff!important;background:#1b3d68!important;border:1px solid #3d6796!important}
 .zunko-flow .flow-art-placeholder{background:#1b3457!important;color:#59baff!important}
 .zunko-flow .flow-track .flow-actions button,
 .zunko-flow .flow-track>button:not(.flow-save),
 .zunko-flow .flow-entity,.zunko-flow .audius-load-more{
   background:#1b3152!important;color:#f3f7ff!important;border:1px solid #42658f!important;
 }
 .zunko-flow .flow-track .flow-actions button:hover,
 .zunko-flow .flow-track>button:not(.flow-save):hover,
 .zunko-flow .audius-load-more:hover:not(:disabled){
   background:#145fc2!important;color:#fff!important;border-color:#68b5ff!important;
 }
 .zunko-flow .flow-detail-row{color:#e4efff!important;border-color:#304b70!important}
 .zunko-flow .flow-pagination{color:#d7e7fb!important}
 /* Flow uses the active OneDock theme while preserving external artwork. */
 :root[data-theme=dark] .zunko-flow{background:var(--z-surface)!important;color:var(--z-text)!important;border-color:var(--z-border)!important}
 :root[data-theme=dark] .zunko-flow .flow-hero{background:linear-gradient(115deg,#17346f,#244fa5 72%,#2264c5)!important;color:#fff!important;border:1px solid #4775b9}
 :root[data-theme=dark] .zunko-flow .flow-hero :is(h3,p){color:#fff!important}
 :root[data-theme=dark] .zunko-flow .flow-genres button{background:var(--z-soft)!important;color:var(--z-text)!important;border-color:var(--z-border)!important}
 :root[data-theme=dark] .zunko-flow .flow-genres button:hover{background:var(--z-accent)!important;color:var(--z-on-accent)!important;border-color:var(--z-accent)!important}
 :root[data-theme=dark] .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save){background:var(--z-accent)!important;color:var(--z-on-accent)!important;border-color:#d4a900!important}
 :root[data-theme=dark] .zunko-flow :is(.flow-tools button,.audius-search button,.flow-save):hover{background:var(--z-hover)!important;color:var(--z-on-accent)!important}
 :root[data-theme=dark] .zunko-flow .flow-track{background:var(--z-surface)!important;border-color:var(--z-border)!important;color:var(--z-text)!important}
 :root[data-theme=dark] .zunko-flow .music-album-card :is(strong,small){color:var(--z-text)!important}
 :root[data-theme=dark] .zunko-flow .music-album-card small:not(.flow-source){color:var(--z-muted)!important}
 :root[data-theme=dark] .zunko-flow .flow-art-placeholder{background:var(--z-soft)!important;color:var(--z-accent)!important}
 :root[data-theme=dark] .zunko-flow .audius-load-more,:root[data-theme=dark] .zunko-flow .flow-entity,:root[data-theme=dark] .zunko-flow .flow-track>button:not(.flow-save){background:var(--z-bg)!important;color:var(--z-text)!important;border-color:var(--z-border)!important}
 :root[data-theme=dark] .zunko-flow .flow-detail-row{border-color:var(--z-border)!important;color:var(--z-text)!important}
 :root[data-theme=dark] body.music-workspace .music-home{background:var(--z-bg)!important;color:var(--z-text)!important}
 
  .zunko-flow [hidden]{display:none!important}.flow-detail-row{display:flex;flex-wrap:wrap;gap:8px;padding:6px;border-bottom:1px solid var(--z-border);color:var(--z-text)}.zunko-flow .flow-track>button:not(.flow-save){color:var(--z-text);background:var(--z-bg);border:1px solid var(--z-border);border-radius:6px;padding:5px;margin:3px}\n .flow-entity{display:inline-flex;align-items:center;gap:10px;padding:10px;margin:5px;border:1px solid var(--z-border);border-radius:8px;background:var(--z-surface);color:var(--z-text)}.flow-entity img{object-fit:cover;border-radius:8px}\n .audius-load-more{display:flex;align-items:center;justify-content:center;gap:10px;margin:24px auto 8px;padding:12px 24px;min-height:44px;border:1px solid var(--z-border);border-radius:12px;background:var(--z-surface);color:var(--z-text);font:inherit;font-weight:600;cursor:pointer;transition:background .15s,border-color .15s}
 .audius-load-more[hidden]{display:none}
 .audius-load-more:hover:not(:disabled){background:var(--z-soft);border-color:var(--z-accent)}
 .audius-load-more:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
 .audius-load-more:disabled{cursor:wait;opacity:.75}
 .audius-load-more-icon{width:9px;height:9px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin-top:-4px}
 .audius-load-more[aria-busy="true"] .audius-load-more-icon{width:14px;height:14px;border:2px solid var(--z-border);border-top-color:currentColor;border-radius:50%;margin:0;animation:audius-more-spin .8s linear infinite}
 @keyframes audius-more-spin{to{transform:rotate(360deg)}}
 @media(prefers-reduced-motion:reduce){.audius-load-more{transition:none}.audius-load-more[aria-busy="true"] .audius-load-more-icon{animation:none}}
 @media(max-width:480px){.audius-load-more{width:100%;max-width:320px}}
 `;
 style.textContent+="\n .zunko-flow #flow-track-list.flow-list{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:8px!important;width:100%;min-width:0}\n .zunko-flow #flow-track-list.flow-list>.flow-track{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:8px!important;width:100%!important;max-width:none!important;min-width:0;box-sizing:border-box;align-items:stretch}\n .zunko-flow #flow-track-list.flow-list .music-album-card{display:grid!important;grid-template-columns:52px minmax(0,1fr) auto!important;grid-template-rows:auto auto!important;gap:4px 10px!important;width:100%!important;max-width:none!important;height:auto!important;min-height:56px;position:static!important;text-align:left}\n .zunko-flow #flow-track-list.flow-list .music-album-card :is(img,.flow-art-placeholder){grid-column:1;grid-row:1/3;width:52px!important;height:52px!important;position:static!important}\n .zunko-flow #flow-track-list.flow-list .music-album-card strong{grid-column:2;grid-row:1;white-space:normal!important;overflow-wrap:anywhere;min-width:0}\n .zunko-flow #flow-track-list.flow-list .music-album-card small:not(.flow-source){grid-column:2;grid-row:2;min-width:0;white-space:normal!important;overflow-wrap:anywhere}\n .zunko-flow #flow-track-list.flow-list .flow-source{grid-column:3;grid-row:1/3;align-self:center}\n .zunko-flow #flow-track-list .flow-actions{display:flex!important;flex-wrap:wrap;gap:6px;min-width:0;position:static!important}\n .zunko-flow #flow-track-list .flow-actions button{position:static!important;display:inline-grid!important;place-items:center;width:34px!important;height:34px!important;max-width:34px;min-width:34px;padding:0!important;margin:0!important;border:1px solid var(--z-border);border-radius:8px;background:var(--z-bg);color:var(--z-text);font-size:19px;line-height:1}\n @media(max-width:650px){.zunko-flow #flow-track-list:not(.flow-list){grid-template-columns:repeat(3,minmax(0,1fr))!important}.zunko-flow #flow-track-list.flow-list .flow-actions{padding-left:0}}\n";
 style.textContent+="\\n .zunko-flow .flow-pagination{display:flex;justify-content:center;align-items:center;gap:12px;margin:20px auto 8px}.zunko-flow .flow-pagination button{min-height:38px;padding:7px 14px;border:1px solid var(--z-border);border-radius:8px;background:var(--z-surface);color:var(--z-text);font:inherit;font-weight:650;cursor:pointer}.zunko-flow .flow-pagination button:disabled{opacity:.4;cursor:not-allowed}.zunko-flow .flow-page-label{min-width:76px;text-align:center;color:var(--z-muted);font-size:13px}";
 function setMoreLoading(busy){previous.disabled=busy||page<=1;next.disabled=busy||!hasNext;more.setAttribute("aria-busy",String(busy));}
const credit=document.createElement("small");credit.textContent="Discovery powered by Audius";const hero=document.createElement("header");hero.className="flow-hero";const logo=document.createElementNS("http://www.w3.org/2000/svg","svg");logo.setAttribute("viewBox","0 0 64 64");logo.setAttribute("aria-hidden","true");logo.innerHTML='<rect width="64" height="64" rx="16" fill="#125bc2"/><path d="M10 32h8l7-15 9 30 8-20 5 5h7" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';const intro=document.createElement("div");intro.append(h,p);hero.append(logo,intro);const genres=document.createElement("nav");genres.className="flow-genres";genres.setAttribute("aria-label","Browse genres");for(const g of ["Pop","Rock","Electronic","Jazz","House","Ambient","Hip-Hop/Rap","R&B/Soul"]){const b=document.createElement("button");b.type="button";b.textContent=g;b.onclick=()=>{genre.value=g; q.value="";mode.value="trending";void load(1);};genres.append(b);}const tools=document.createElement("div");tools.className="flow-tools";const heading=document.createElement("h3");heading.textContent="Explore tracks";const layout=document.createElement("button");layout.type="button";layout.textContent="List view";layout.onclick=()=>{const active=list.classList.toggle("flow-list");layout.textContent=active?"Grid view":"List view";layout.setAttribute("aria-pressed",String(active));};const shuffle=document.createElement("button");shuffle.type="button";shuffle.textContent="Shuffle play";shuffle.disabled=true;shuffle.onclick=()=>{const playable=tracks.filter(t=>t.playable!==false);if(playable.length)player.playPlaylist(playable,{shuffle:true});};const display=document.createElement("button");display.type="button";display.className="flow-display-settings";display.textContent="Display settings";display.onclick=()=>openDisplaySettings();tools.append(heading,shuffle,layout,display);const sections=document.createElement("nav");sections.className="flow-genres";const detail=document.createElement("section");detail.hidden=true;const browse=document.createElement("div");browse.append(form,genres,tools,status,list,more);root.append(style,hero,sections,browse,detail,credit);
 let detailSeq=0,detailController;
 const valid=id=>typeof id==="string"&&/^[A-Za-z0-9]+$/.test(id);
 async function data(path,params,signal){const r=await fetch(base+"/"+path+"?"+new URLSearchParams({app_name:"Zunko",...params}),{signal,credentials:"omit"});if(!r.ok)throw Error("Catalogue unavailable ("+r.status+")");return (await r.json()).data;}
 function home(){detailSeq++;detailController?.abort();detail.hidden=true;browse.hidden=false;}
 function button(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;return b;}
 async function show(title,work){controller?.abort();const seq=++detailSeq;detailController?.abort();detailController=new AbortController();browse.hidden=true;detail.hidden=false;detail.replaceChildren(button("‹ Back to tracks",()=>{home();void load();}));const h=document.createElement("h3");h.textContent=title;const box=document.createElement("div");box.textContent="Loading…";detail.append(h,box);try{const render=await work(detailController.signal);if(seq!==detailSeq||!root.isConnected)return;box.replaceChildren();render(box);}catch(e){if(seq===detailSeq&&e.name!=="AbortError")box.textContent=e.message;}}
 async function originals(){const {tracks}=await request("flow-uploads");return tracks.map(t=>({...t,id:"flow:"+t.id,source:"flow-upload",available:true,playable:true}));}
 function related(t){void show("Related to "+t.name,async signal=>{const results=await Promise.allSettled([catalogue({genre:t.genre||""},signal),originals()]);const candidates=results.flatMap(r=>r.status==="fulfilled"?r.value:[]);return box=>rows(box,rankTracks(candidates,"",t));});}
 function rows(box,ts){box.append(button("Play all",()=>ts.length&&player.playPlaylist(ts)));for(const t of ts){const row=document.createElement("div");row.className="flow-detail-row";row.append(sourceBadge(t.source==="flow-upload"?"Zunko":"Audius"),button("▶ "+t.name,()=>player.playPlaylist([t])),button("Related tracks",()=>related(t)));if(valid(t.artist_id))row.append(button(t.artist,()=>artist(t.artist_id)));trackActions(t,row);box.append(row);}void refreshHearts();if(!ts.length)box.append("No playable tracks found.");}
 function artist(id){if(!valid(id))return;void show("Artist profile",async signal=>{const [u,items]=await Promise.all([data("users/"+id,{},signal),data("users/"+id+"/tracks",{limit:50},signal)]);const ts=items.map(audiusTrack).filter(Boolean);return box=>{const h=document.createElement("h2");h.textContent=u.name||"Artist";const bio=document.createElement("p");bio.textContent=u.bio||"";box.append(entityCard(u.name||"Artist",u.profile_picture,()=>{}),h,bio,button("Similar artists by genre",()=>artists("",ts[0]?.genre||"",0,id)));rows(box,ts);};});}
 function entityCard(name,art,fn){const b=button(name,fn);b.className="flow-entity";try{const u=new URL(art?.["480x480"]||art?.["150x150"]);if(u.protocol==="https:"){const img=document.createElement("img");img.src=u.href;img.alt="";img.loading="lazy";img.width=64;img.height=64;img.onerror=()=>img.remove();b.prepend(img);}}catch{}return b;}
 function searchForm(box,query,fn){const f=document.createElement("form"),input=document.createElement("input");input.type="search";input.value=query;input.placeholder="Search catalogue";input.setAttribute("aria-label","Search catalogue");const go=button("Search",()=>fn(input.value.trim()));f.append(input,go);f.onsubmit=e=>{e.preventDefault();fn(input.value.trim());};box.append(f);}
 function artists(query="",g="",offset=0,exclude=""){void show(g?"Artists in "+g:query?"Artist search":"Artists from trending tracks",async signal=>{const users=query?await data("users/search",{query,limit:40,offset},signal):[...new Map((await catalogue({genre:g,offset},signal)).filter(t=>valid(t.artist_id)).map(t=>[t.artist_id,{id:t.artist_id,name:t.artist}])).values()];return box=>{searchForm(box,query,v=>artists(v));for(const u of users.filter(u=>valid(u.id)&&u.id!==exclude))box.append(entityCard(u.name||"Artist",u.profile_picture,()=>artist(u.id)));if(offset)box.append(button("Previous page",()=>artists(query,g,Math.max(0,offset-(query?40:24)),exclude)));if(users.length)box.append(button("Next page",()=>artists(query,g,offset+(query?40:24),exclude)));if(!users.length)box.append("No artists found.");};});}
 function release(id){if(!valid(id))return;void show("Release / playlist",async signal=>{const [p,items]=await Promise.all([data("playlists/"+id,{},signal),data("playlists/"+id+"/tracks",{limit:100},signal)]);return box=>{const h=document.createElement("h2");h.textContent=p.playlist_name||"Release";box.append(h);rows(box,items.map(audiusTrack).filter(Boolean));};});}
 function releases(query="",albums=false,offset=0){void show(albums?"Albums and releases":"Popular playlists",async signal=>{const ps=await data(query?"playlists/search":"playlists/trending",{...(query?{query}:{}),limit:40,offset},signal);return box=>{searchForm(box,query,v=>releases(v,albums));const filtered=ps.filter(p=>valid(p.id)&&(!albums||p.is_album));for(const p of filtered)box.append(entityCard(p.playlist_name||"Untitled",p.artwork,()=>release(p.id)));if(offset)box.append(button("Previous page",()=>releases(query,albums,Math.max(0,offset-40))));if(ps.length===40)box.append(button("Next page",()=>releases(query,albums,offset+40)));if(!filtered.length)box.append("No matching releases found.");};});}
 for(const [label,fn] of [["Home",()=>{home();q.value="";genre.value="";mode.value="trending";void load();}],["Trending",()=>{home();q.value="";mode.value="trending";void load();}],["New releases",()=>{home();q.value="";mode.value="latest";void load();}],["Artists",()=>artists()],["Albums",()=>releases("",true)],["Popular playlists",()=>releases()]])sections.append(button(label,fn));

 const request=async(action,body)=>{const r=await fetch("/api/account/drive/"+action,body===undefined?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||"Could not save music ("+r.status+")");return r.json();};
 const playlists=async()=> (await request("playlists?kind=audio")).playlists.filter(p=>!p.smart_rule);
 const details=id=>request("playlist?id="+encodeURIComponent(id));
 const favouriteName="Flow Favourites";
 const storedId=t=>t.source==="flow-upload"?t.id:t.id.slice(7);
 const savedId=x=>x.track_id.startsWith("flow:")?x.track_id:"audius:"+x.track_id;
 const add=(id,t,remove=false)=>request("playlist-audius",{id,trackId:storedId(t),remove});
 const report=e=>{status.textContent=e.message;};
 function modal(title,build){const d=document.createElement("dialog");d.style.cssText="width:min(90vw,420px);max-height:85vh;overflow:auto;padding:20px;border:1px solid #cbd5e1;border-radius:12px";const h=document.createElement("h3");h.textContent=title;const error=document.createElement("p");error.setAttribute("role","status");d.append(h,button("× Close",()=>d.close()));build(d,error);d.append(error);document.body.append(d);d.onclose=()=>d.remove();d.showModal();}
 async function choose(t){try{const ps=await playlists();modal("Add to playlist",(d,error)=>{const select=document.createElement("select");select.setAttribute("aria-label","Existing playlist");for(const p of ps)select.add(new Option(p.name,p.id));const name=document.createElement("input");name.placeholder="New playlist name";name.maxLength=80;name.setAttribute("aria-label","New playlist name");const save=button("Add to existing",()=>run(false)),create=button("Create and add",()=>run(true));save.disabled=!ps.length;async function run(fresh){save.disabled=create.disabled=true;try{if(fresh)await request("create-playlist",{kind:"audio",name:name.value,trackId:storedId(t)});else await add(select.value,t);d.close();status.textContent="Track saved.";}catch(e){error.textContent=e.message;save.disabled=!ps.length;create.disabled=false;}}d.append(select,save,name,create);});}catch(e){report(e);}}
 async function toggleFlowFavourite(t){let p=(await playlists()).find(p=>p.name===favouriteName),exists=false;if(p)exists=(await details(p.id)).audius.some(x=>x.track_id===storedId(t));if(exists)await add(p.id,t,true);else if(p)await add(p.id,t,false);else await request("create-playlist",{kind:"audio",name:favouriteName,trackId:storedId(t)});await refreshHearts();status.textContent=exists?"Removed from Favourites":"Added to Favourites";return !exists;}
 player.setFlowFavouriteHandler(toggleFlowFavourite);
 async function favourite(t,b){b.disabled=true;try{const active=await toggleFlowFavourite(t);b.textContent=active?"♥ Remove favourite":"♡ Favourite";b.setAttribute("aria-label",active?"Remove from favourites":"Add to favourites");b.title=active?"Remove from favourites":"Add to favourites";b.setAttribute("aria-pressed",String(active));}catch(e){report(e);}finally{b.disabled=false;}}
 function trackActions(t,wrap){const b=button("♡ Favourite",()=>void favourite(t,b));b.setAttribute("aria-label","Add to favourites");b.title="Add to favourites";b.setAttribute("aria-pressed","false");b.dataset.flowFavourite=t.id;const add=button("＋ Playlist",()=>void choose(t));add.setAttribute("aria-label","Add to playlist");add.title="Add to playlist";wrap.append(b,add);}
 async function refreshHearts(){try{const p=(await playlists()).find(p=>p.name===favouriteName);const ids=new Set(p?(await details(p.id)).audius.map(savedId):[]);for(const b of root.querySelectorAll("[data-flow-favourite]")){const yes=ids.has(b.dataset.flowFavourite);b.textContent=yes?"♥ Remove favourite":"♡ Favourite";b.setAttribute("aria-label",yes?"Remove from favourites":"Add to favourites");b.title=yes?"Remove from favourites":"Add to favourites";b.setAttribute("aria-pressed",String(yes));player.setFavouriteState(b.dataset.flowFavourite,yes);}}catch{}}
 function library(favs=false){void show(favs?"Favourites":"My playlists",async()=>{const ps=await playlists();return box=>{for(const p of ps.filter(p=>!favs||p.name===favouriteName))box.append(button(p.name,()=>openPlaylist(p)));if(favs&&!ps.some(p=>p.name===favouriteName))box.append("No favourites yet.");};});}
 function openPlaylist(p){void show(p.name,async()=>{const d=await details(p.id);const ts=[...d.items,...d.audius.map(t=>({id:savedId(t),source:t.track_id.startsWith("flow:")?"flow-upload":"audius",name:t.title,artist:t.artist,available:t.available!==false,playable:t.available!==false}))];const order=[...new Set([...(d.mixed_order||[]),...d.items.map(t=>t.id),...ts.map(t=>t.id)])].filter(id=>d.items.some(t=>t.id===id)||ts.some(t=>t.id===id));ts.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));return box=>{box.append(button("Play all",()=>ts.some(t=>t.available)&&player.playPlaylist(ts.filter(t=>t.available))),button("Rename",()=>modal("Rename playlist",(m,e)=>{const n=document.createElement("input");n.value=p.name;m.append(n,button("Save",async()=>{try{await request("rename-playlist",{id:p.id,name:n.value});m.close();library();}catch(x){e.textContent=x.message;}}));})),button("Delete playlist",()=>modal("Delete "+p.name+"?",(m,e)=>m.append(button("Confirm delete",async()=>{try{await request("delete-playlist",{id:p.id});m.close();library();}catch(x){e.textContent=x.message;}})))));for(const t of ts){const row=document.createElement("div");row.className="flow-detail-row";const play=button("▶ "+(t.tags?.title||t.name),()=>player.playPlaylist(ts.slice(ts.indexOf(t)).filter(x=>x.available)));play.disabled=!t.available;const source=document.createElement("small");source.textContent=t.source==="flow-upload"?"Zunko":t.source==="audius"?"Audius":"Drive";row.append(play,source,button("Remove",async()=>{try{if(t.source==="audius"||t.source==="flow-upload")await add(p.id,t,true);else await request("remove-playlist-file",{id:p.id,fileId:t.id});openPlaylist(p);}catch(e){report(e);}}));for(const [label,delta] of [["↑",-1],["↓",1]]){const b=button(label,async()=>{const next=[...order],i=next.indexOf(t.id),j=i+delta;if(j<0||j>=next.length)return;[next[i],next[j]]=[next[j],next[i]];try{await request("playlist-mixed-order",{id:p.id,order:next});openPlaylist(p);}catch(e){report(e);}});b.setAttribute("aria-label",delta<0?"Move track up":"Move track down");row.append(b);}box.append(row);}if(!ts.length)box.append("No tracks yet.");};});}
 function specialUploads(){
  void show("Zunko Originals",async()=>{
   const {admin,tracks}=await request("flow-uploads");
   return box=>{
    if(admin) uploadControls(box);
    if(!tracks.length) box.append("No published Zunko Originals yet.");
    const albums=new Map();
    for(const track of tracks){
     const key=JSON.stringify([track.albumArtist||track.artist,track.album]);
     if(!albums.has(key))albums.set(key,[]);
     albums.get(key).push({...track,id:"flow:"+track.id,source:"flow-upload",playable:true,available:true});
    }
    for(const songs of albums.values()){
     const {album,artist,albumArtist}=songs[0];
     if(album)songs.sort((a,b)=>(parseInt(a.disc)||1)-(parseInt(b.disc)||1)||(parseInt(a.track)||9999)-(parseInt(b.track)||9999)||a.name.localeCompare(b.name,undefined,{numeric:true}));
     const heading=document.createElement("h4");
     const genres=[...new Set(songs.map(t=>t.genre).filter(Boolean))];
     heading.textContent=[album||"Singles",albumArtist||artist,genres.join(", ")].filter(Boolean).join(" · ");
     box.append(heading,button(album?"Play album":"Play all",()=>player.playPlaylist(songs)));
     for(const song of songs){
      const row=document.createElement("div");
      row.className="flow-detail-row";
      row.append(button("▶ "+[song.name,song.artist,song.genre].filter(Boolean).join(" · "),()=>player.playPlaylist([song])),sourceBadge("Zunko"));trackActions(song,row);
      if(admin)row.append("Published");
      if(admin)row.append(button("Unpublish",async()=>{
       if(!confirm("Remove "+song.name+" from Flow? The Drive file will remain."))return;
       try{await request("flow-uploads",{version:song.id.slice(5),remove:true});specialUploads();}
       catch(e){report(e);}
      }));
      box.append(row);
     }
    }
    void refreshHearts();
   };
  });
 }
 function uploadControls(box){
  const group=document.createElement("fieldset"),legend=document.createElement("legend");
  legend.textContent="Publish to all signed-in Flow listeners";
  const artist=document.createElement("input"),album=document.createElement("input");
  for(const [input,label] of [[artist,"Artist"],[album,"Album override (optional)"]]){
   input.placeholder=label;input.setAttribute("aria-label",label);input.maxLength=200;
  }
  const message=document.createElement("p");
  message.setAttribute("role","status");
  group.append(legend,"Files use your Drive storage. Only publish music you have permission to share.",artist,album);
  for(const folder of [false,true]){
   const picker=document.createElement("input");
   picker.type="file";picker.multiple=true;picker.hidden=true;
   if(folder)picker.webkitdirectory=true;
   else picker.accept=".mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac";
   group.append(picker,button(folder?"Upload album folder":"Upload songs",()=>picker.click()));
   picker.onchange=async()=>{
    const files=flowAudioFiles(picker.files);
    picker.value="";
    if(!files.length){message.textContent="No supported audio files selected.";return;}
    const release=album.value.trim()||(folder?files[0].webkitRelativePath.split("/")[0]:"");
    if(!confirm("Publish "+files.length+" songs"+(release?" from "+release:"")+" to all Flow listeners?"))return;
    group.disabled=true;
    const failures=[];
    try{
     for(const [index,file] of files.entries()){
      message.textContent="Uploading "+(index+1)+" of "+files.length+" · "+file.name;
      const item={file};
      try{const published=await publishTrack(item,artist.value,album.value.trim());if(published?.skipped)failures.push(file.name+" — "+(published.reason||"Skipped: this song is already in Flow or My Music."));}
      catch(e){failures.push(file.name+(item.saved?" (saved in Drive)":"")+" — "+e.message);}
     }
     if(!failures.length)specialUploads();
     else message.textContent="Published "+(files.length-failures.length)+" of "+files.length+". "+failures.join(" · ");
    }catch(e){message.textContent=e.message;}
    finally{group.disabled=false;}
   };
  }
  group.append(message);box.append(group);
 }
 sections.append(button("Zunko Originals",specialUploads));
 sections.append(button("♥ Favourites",()=>library(true)),button("My playlists",()=>library()));

 let controller,tracks=[],sequence=0,page=1,hasNext=false,localCount=0;
 async function load(targetPage=1){
  controller?.abort();controller=new AbortController();const current=++sequence;
  page=Math.max(1,targetPage);tracks=[];list.replaceChildren();shuffle.disabled=true;heading.textContent=q.value.trim()?"Search results: "+q.value.trim():genre.value?genre.value+" · "+(mode.value==="latest"?"New releases":"Trending tracks"):mode.value==="latest"?"New releases":"Trending tracks";
  status.textContent="Loading music…";more.hidden=true;setMoreLoading(true);
  try{
   const query=q.value.trim(),g=genre.value;let local=[];
   if(page===1){try{local=(await originals()).filter(t=>flowTrackMatches(t,query,g));}catch{}localCount=local.length;}
   const externalOffset=page===1?0:Math.max(0,24-localCount)+(page-2)*24;
   const external=await catalogue({query,genre:g,mode:mode.value,offset:externalOffset},controller.signal);
   const items=rankTracks([...local,...external],query).slice(0,24);
   if(current!==sequence||!root.isConnected)return;tracks=items;
   for(const t of items){const card=document.createElement("button");card.type="button";card.className="music-album-card";
    if(t.artwork_url){try{const u=new URL(t.artwork_url);if(u.protocol==="https:"){const img=document.createElement("img");img.src=u.href;img.alt="";img.loading="lazy";img.decoding="async";img.style.cssText="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px";card.append(img);}}catch{}}
    if(!card.querySelector("img")){const art=document.createElement("span");art.className="flow-art-placeholder";art.textContent="♫";card.append(art);}const title=document.createElement("strong"),artist=document.createElement("small");title.textContent=t.name;artist.textContent=t.artist;card.append(title,artist,sourceBadge(t.source==="flow-upload"?"OneDock":"Audius"));card.onclick=()=>player.playPlaylist([t,...tracks.filter(x=>x.id!==t.id)]);const wrap=document.createElement("div");wrap.className="flow-track";const actions=document.createElement("div");actions.className="flow-actions";wrap.append(card,actions);trackActions(t,actions);if(valid(t.artist_id)){const profile=button("Artist profile",()=>artist(t.artist_id));profile.setAttribute("aria-label","Artist profile");profile.title="Artist profile";actions.append(profile);}if(t.genre){const similar=button("Related tracks",()=>related(t));similar.setAttribute("aria-label","Related tracks");similar.title="Related tracks";actions.append(similar);}list.append(wrap);
   }
   hasNext=external.rawCount===24;more.hidden=!items.length;pageLabel.textContent="Page "+page;more.hidden=!items.length;status.textContent=items.length?items.length+" of up to 24 tracks":"No free tracks found.";void refreshHearts();shuffle.disabled=!tracks.length;
  }catch(e){if(current===sequence&&e.name!=="AbortError")status.textContent=e.message;}finally{if(current===sequence)setMoreLoading(false);}
 }
 form.onsubmit=e=>{e.preventDefault();void load(1);};previous.onclick=()=>{if(page>1)void load(page-1);};next.onclick=()=>{if(hasNext)void load(page+1);};genre.onchange=mode.onchange=()=>void load(1);
 queueMicrotask(()=>{if(root.isConnected)void load(1);});return root;
}

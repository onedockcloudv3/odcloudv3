export function videoPlayer({onOpen, focusFallback}) {
  const dialog = document.querySelector("#video-dialog");
  const title = document.querySelector("#video-title");
  const video = document.querySelector("#video-screen");
  const status = document.querySelector("#video-status");
  const retry = document.querySelector("#retry-video");
  const previous = document.querySelector("#video-previous");
  const next = document.querySelector("#video-next");
  const queueLabel = document.querySelector("#video-queue-label");
  const selector = document.querySelector("#video-queue");
  const queueControls = document.createElement("div");
  queueControls.className = "file-actions";
  const shuffle = document.createElement("button");
  const repeat = document.createElement("button");
  const closeButton = document.querySelector("#close-video");
  const actions = document.querySelector("#video-actions");
  const icon = (button, glyph, label) => {
    button.textContent = glyph;
    button.title = label;
    button.setAttribute("aria-label", label);
  };
  icon(closeButton, "×", "Close player");
  icon(previous, "⏮", "Previous video");
  icon(next, "⏭", "Next video");
  icon(shuffle, "⤨", "Shuffle queue");
  icon(repeat, "↻", "Repeat off");
  for (const button of [shuffle, repeat]) button.type = "button";
  queueControls.append(shuffle, repeat);
  actions.insertBefore(queueControls, queueLabel);
  const style = document.createElement("style");
  style.textContent = `
    #video-dialog {width:min(1100px,94vw); max-height:94dvh; padding:16px; border-radius:18px; box-sizing:border-box;}
    #video-dialog .toolbar {display:flex; align-items:center; gap:12px; margin-bottom:10px;}
    #video-title {flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:1rem;}
    #video-screen {display:block; width:100%; height:min(62dvh,56vw); object-fit:contain; background:#101827; border-radius:12px;}
    #video-actions {display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:10px;}
    #video-actions .file-actions {display:flex; gap:6px; margin:0;}
    #video-actions button:not(#retry-video), #close-video {min-width:42px; min-height:42px; padding:6px 10px; font-size:20px; border-radius:10px; cursor:pointer;}
    #video-actions button[aria-pressed="true"] {background:#e0edff; color:#1459bc; border-color:#1459bc;}
    #video-queue-label:not([hidden]) {display:flex; flex:1 1 220px; align-items:center; gap:8px; min-width:0;}
    #video-queue {flex:1; min-width:0; max-width:100%;}
    #video-status:empty {display:none;}
    #video-dialog [hidden] {display:none!important;}
    @media(max-width:600px){#video-dialog{padding:10px;} #video-screen{height: min(50dvh,56vw);} #video-queue-label:not([hidden]){flex-basis:100%;}}
  `;
  dialog.append(style);
  const float=document.createElement("button");float.type="button";float.textContent="Expand";float.onclick=()=>{dialog.classList.toggle("video-expanded");float.textContent=dialog.classList.contains("video-expanded")?"Float":"Expand";};queueControls.append(float);
  style.textContent += `#video-dialog[open]{position:fixed;inset:auto 16px 58px auto;margin:0;width:min(380px,90vw);z-index:1202;background:#172437;color:white;box-shadow:0 8px 32px #0005}#video-dialog[open] #video-screen{height:auto;max-height:35vh;aspect-ratio:16/9}#video-dialog.video-expanded[open]{width:min(1000px,94vw);right:3vw}#video-dialog.video-expanded[open] #video-screen{max-height:65vh}#video-dialog button{color:#172437;background:#fff}`;

  const settings=document.createElement("details");settings.className="video-settings";const summary=document.createElement("summary");summary.textContent="Settings";settings.append(summary,queueControls);actions.prepend(settings);
  const speed=document.createElement("select");speed.setAttribute("aria-label","Playback speed");for(const n of [.5,.75,1,1.25,1.5,2])speed.add(new Option(n+"×",String(n)));speed.value="1";speed.onchange=()=>{video.playbackRate=Number(speed.value);};queueControls.append(speed);
  const full=document.createElement("button");full.type="button";full.textContent="Full screen";full.onclick=async()=>{settings.open=false;try{if(document.fullscreenElement===stage){await document.exitFullscreen();return;}if(stage.classList.contains("video-fullscreen-fallback")){stage.classList.remove("video-fullscreen-fallback");paintFullscreen();return;}if(stage.requestFullscreen&&document.fullscreenEnabled!==false){try{await stage.requestFullscreen();return;}catch{}}stage.classList.add("video-fullscreen-fallback");paintFullscreen();}catch{status.textContent="Unable to change fullscreen mode.";}};queueControls.append(full);
  function paintFullscreen(){const active=document.fullscreenElement===stage||stage.classList.contains("video-fullscreen-fallback");icon(full,active?"⛶":"⛶",active?"Exit full screen":"Full screen");full.setAttribute("aria-pressed",String(active));}
  document.addEventListener("fullscreenchange",paintFullscreen);
  const playToggle=document.createElement("button");playToggle.type="button";actions.prepend(playToggle);playToggle.onclick=()=>{if(video.paused)void video.play().catch(playbackFailed);else video.pause();};
  const seek=document.createElement("input");seek.type="range";seek.min="0";seek.max="0";seek.step="0.1";seek.value="0";seek.setAttribute("aria-label","Playback position");seek.className="video-custom-seek";seek.oninput=()=>{if(Number.isFinite(video.duration))video.currentTime=Number(seek.value);};actions.prepend(seek);
  const volume=document.createElement("input");volume.type="range";volume.min="0";volume.max="1";volume.step=".05";volume.value=String(video.volume);volume.setAttribute("aria-label","Volume");volume.className="video-custom-volume";volume.oninput=()=>{video.volume=Number(volume.value);video.muted=false;};actions.append(volume);
  const skip=(offset)=>{const b=document.createElement("button");b.type="button";b.textContent=offset<0?"−10s":"+10s";b.setAttribute("aria-label",offset<0?"Back ten seconds":"Forward ten seconds");b.onclick=()=>{if(Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+offset));};return b;};actions.append(skip(-10),skip(10));
  const info=document.createElement("span");info.className="video-time-info";actions.append(info);
  const clock=n=>Number.isFinite(n)?Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0"):"—";
  function paintPlayback(){seek.max=String(Number.isFinite(video.duration)?video.duration:0);seek.value=String(video.currentTime||0);volume.value=String(video.muted?0:video.volume);icon(playToggle,video.paused?"▶":"Ⅱ",video.paused?"Play":"Pause");info.textContent=clock(video.currentTime)+" / "+clock(video.duration);}
  for(const event of ["play","pause","timeupdate","loadedmetadata","ended","volumechange"])video.addEventListener(event,paintPlayback);paintPlayback();
  document.addEventListener("pointerdown",e=>{if(!settings.contains(e.target))settings.open=false;});settings.addEventListener("keydown",e=>{if(e.key==="Escape"&&settings.open){e.stopPropagation();settings.open=false;summary.focus();}});
  style.textContent += `#video-dialog .video-settings{position:relative;order:5}#video-dialog .video-settings summary{cursor:pointer;padding:8px;border:1px solid #536b8a;border-radius:8px;font-size:13px}#video-dialog .video-settings .file-actions{position:absolute;bottom:calc(100% + 6px);right:0;display:grid;grid-template-columns:1fr 1fr;width:210px;background:#142039;padding:8px;border:1px solid #536b8a;border-radius:8px;z-index:2;box-shadow:0 8px 24px #0005}#video-dialog .video-settings:not([open]) .file-actions{display:none}#video-dialog .video-time-info{font-size:12px;font-variant-numeric:tabular-nums}#video-dialog #video-actions button:not(#retry-video){min-height:34px;min-width:34px;font-size:14px}#video-dialog[open]:fullscreen,#video-dialog.video-expanded[open]:fullscreen{inset:0;width:100%;max-width:none;max-height:none;height:100%;border:0;margin:0;box-sizing:border-box}#video-dialog:fullscreen #video-screen{height:80vh;max-height:none}`;
  style.textContent += `#video-dialog #video-actions{gap:8px}#video-dialog .video-custom-seek{flex:1 0 100%;width:100%;accent-color:#38a5ff;order:-10}#video-dialog .video-custom-volume{width:80px;accent-color:#38a5ff}#video-dialog #video-actions button{background:#243a54;color:white;border:1px solid #49617d}#video-dialog #video-actions button:hover{background:#0866f5}#video-dialog #video-actions button[aria-label=Play],#video-dialog #video-actions button[aria-label=Pause]{background:#0866f5;border-radius:50%;width:42px;height:42px}#video-dialog #video-queue{background:#243a54;color:white;border:1px solid #49617d}`;
  const layout=document.createElement("div");layout.className="video-watch-layout";const main=document.createElement("section"),side=document.createElement("aside"),stage=document.createElement("div");main.className="video-watch-main";side.className="video-watch-side";stage.className="video-watch-stage";video.before(layout);layout.append(main,side);main.append(stage);stage.append(video,actions);video.controls=false;
  const details=document.createElement("div");details.className="video-watch-details";const name=document.createElement("h2"),metadata=document.createElement("p"),download=document.createElement("a"),share=document.createElement("button");download.textContent="Download";share.textContent="Share";share.type="button";share.onclick=()=>{if(selected)document.dispatchEvent(new CustomEvent("zunko-video-share",{detail:selected}));};share.style.cssText="background:#08766c;color:white;padding:8px 14px;border-radius:6px;font-weight:600;";details.append(name,metadata,download,share);
  // Also put Share in the main controls for visibility
  const shareMain=document.createElement("button");shareMain.type="button";shareMain.textContent="Share";shareMain.setAttribute("aria-label","Share video");shareMain.onclick=()=>share.click();actions.append(shareMain);main.append(details);
  const tabs=document.createElement("div"),list=document.createElement("div");tabs.className="video-watch-tabs";list.className="video-watch-list";side.append(tabs,list);let tab="Details";
  // Only show playlist tabs when there's an actual queue
  function updateTabs(){
    const hasQueue = queue.length > 1;
    tabs.hidden = !hasQueue;
    side.hidden = !hasQueue;
    if(!hasQueue) tab = "Details";
  }
  for(const label of ["Up next","Playlist","Details"]){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=()=>{tab=label;paintSide();};tabs.append(b);}
  function paintSide(){updateTabs();for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.textContent===tab));list.replaceChildren();if(tab==="Details"){const p=document.createElement("p");p.textContent=selected?selected.name+" · "+(Number(selected.bytes||0)/1048576).toFixed(1)+" MiB · "+(video.videoWidth?video.videoWidth+" × "+video.videoHeight:"Resolution unavailable"): "No video selected";list.append(p);return;}const entries=queue.map((file,i)=>({file,i})).filter(x=>tab==="Playlist"||x.i>index);for(const {file,i} of entries){const b=document.createElement("button");b.type="button";b.className="video-watch-item";b.setAttribute("aria-current",String(i===index));const art=document.createElement("span");art.className="video-watch-art";art.textContent="▶";if(file.thumbnail_url && String(file.thumbnail_url).startsWith("/")){const img=document.createElement("img");img.src=file.thumbnail_url;img.alt="";img.loading="lazy";img.onerror=()=>img.remove();art.append(img);}const label=document.createElement("span");label.textContent=file.name;label.title=file.name;const meta=document.createElement("small");meta.textContent=(Number(file.bytes||0)/1048576).toFixed(1)+" MiB";label.append(meta);b.append(art,label);b.onclick=()=>{index=i;void play();};list.append(b);}if(!entries.length)list.textContent="No more videos in this queue.";}
  const mute=document.createElement("button");mute.type="button";mute.textContent="Volume";mute.onclick=()=>{video.muted=!video.muted;mute.textContent=video.muted?"Unmute":"Mute";};volume.before(mute);const cc=document.createElement("button");cc.type="button";cc.textContent="CC";cc.disabled=true;cc.onclick=()=>{const t=Array.from(video.textTracks).find(t=>["captions","subtitles"].includes(t.kind));if(t){t.mode=t.mode==="showing"?"disabled":"showing";cc.setAttribute("aria-pressed",String(t.mode==="showing"));}};actions.append(cc);video.addEventListener("loadedmetadata",()=>{cc.disabled=!Array.from(video.textTracks).some(t=>["captions","subtitles"].includes(t.kind));paintSide();});video.addEventListener("click",()=>playToggle.click());actions.append(speed,full);queueControls.append(float);const center=document.createElement("button");center.type="button";center.className="video-center-play";center.textContent="▶";center.setAttribute("aria-label","Play video");center.onclick=()=>playToggle.click();stage.append(center);for(const e of ["play","pause","ended"])video.addEventListener(e,()=>{center.hidden=!video.paused;});
  style.textContent += `#video-dialog[open]{background:#f5f8fc;color:#173b60;border:1px solid #bacce0;box-shadow:0 16px 48px #173b6030}#video-dialog.video-expanded[open]{inset:4vh 2vw auto auto;width:min(1400px,96vw);max-height:92dvh;overflow:auto}#video-dialog .video-watch-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(230px,30%);gap:12px}#video-dialog:not(.video-expanded) .video-watch-layout{display:block}#video-dialog:not(.video-expanded) .video-watch-side{display:none}#video-dialog .video-watch-stage{position:relative;background:#101827;border-radius:12px;overflow:hidden}#video-dialog.video-expanded #video-screen{width:100%;height:auto;aspect-ratio:16/9;max-height:60vh;border-radius:0}#video-dialog #video-actions{background:#172b40;color:white;padding:8px;margin:0;gap:5px}#video-dialog #video-actions :is(button,select,summary){background:#304a64;color:white;border:1px solid #607a94;border-radius:6px}#video-dialog #video-actions :is(button,summary):hover{background:#0866f5;color:white}#video-dialog .video-center-play{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%);background:#173b60dd;color:white;border:1px solid #ffffff80;border-radius:50%;width:64px;height:64px;font-size:26px}#video-dialog .video-watch-details{background:white;border:1px solid #bacce0;border-radius:10px;padding:12px;margin-top:10px}#video-dialog .video-watch-details h2{font-size:18px;margin:0;overflow-wrap:anywhere}#video-dialog .video-watch-details p{color:#52627c;font-size:12px}#video-dialog .video-watch-details :is(a,button){display:inline-block;padding:8px 12px;border:1px solid #bacce0;border-radius:7px;background:#e7f0ff;color:#0759ce;text-decoration:none;margin-right:6px}#video-dialog .video-watch-details button{background:#08766c;color:white}#video-dialog .video-watch-details button:hover{background:#065b54;color:white}#video-dialog .video-watch-side{min-width:0;background:white;border:1px solid #bacce0;border-radius:10px;padding:9px}#video-dialog .video-watch-tabs{display:flex;gap:4px;margin-bottom:8px}#video-dialog .video-watch-tabs button{flex:1;padding:7px 4px;background:#e7eef8;color:#173b60;border:1px solid #bacce0;border-radius:7px;font-size:12px}#video-dialog .video-watch-tabs button[aria-pressed=true],#video-dialog .video-watch-tabs button:hover{background:#0866f5;color:white}#video-dialog .video-watch-list{max-height:65vh;overflow:auto}#video-dialog .video-watch-item{display:flex;align-items:center;text-align:left;gap:8px;width:100%;padding:7px;margin-bottom:6px;background:#f0f5fa;color:#173b60;border:1px solid #d6e2ef;border-radius:8px}#video-dialog .video-watch-item:hover,#video-dialog .video-watch-item[aria-current=true]{background:#dbeafe;color:#0759ce}#video-dialog .video-watch-item span:last-child{overflow-wrap:anywhere;min-width:0;font-size:12px}#video-dialog .video-watch-art{display:grid;place-items:center;width:75px;height:46px;flex:none;background:#24577f;color:white;border-radius:5px}#video-dialog #video-title{color:#173b60}#video-dialog #close-video:hover{background:#dbeafe;color:#0759ce}@media(max-width:760px){#video-dialog .video-watch-layout{grid-template-columns:1fr}#video-dialog .video-watch-list{max-height:30vh}}`;
  queueControls.append(queueLabel);summary.textContent="⚙";summary.setAttribute("aria-label","Playback settings");mute.textContent="🔊";mute.onclick=()=>{video.muted=!video.muted;mute.textContent=video.muted?"🔇":"🔊";mute.setAttribute("aria-label",video.muted?"Unmute":"Mute");};mute.setAttribute("aria-label","Mute");video.addEventListener("volumechange",()=>icon(mute,video.muted||video.volume===0?"🔇":"🔊",video.muted?"Unmute":"Mute"));full.textContent="⛶";full.setAttribute("aria-label","Full screen");const skips=Array.from(actions.querySelectorAll("button")).filter(b=>["−10s","+10s"].includes(b.textContent));actions.append(playToggle,...skips,info,mute,volume,cc,speed,settings,full);queueControls.append(previous,next,float);const pip=document.createElement("button");pip.type="button";pip.textContent="▣";pip.title="Picture in picture";pip.disabled=!document.pictureInPictureEnabled||typeof video.requestPictureInPicture!=="function";pip.onclick=async()=>{try{if(document.pictureInPictureElement)await document.exitPictureInPicture();else await video.requestPictureInPicture();}catch(e){status.textContent=e.message;}};actions.append(pip);video.addEventListener("enterpictureinpicture",()=>icon(pip,"▣","Exit picture in picture"));video.addEventListener("leavepictureinpicture",()=>icon(pip,"▣","Picture in picture"));
  style.textContent += `
  body #video-dialog[open]{background:#f0f5fa!important;color:#173b60!important;border:1px solid #bacce0!important;box-sizing:border-box;overflow:hidden!important;padding:12px!important}
  body #video-dialog.video-expanded[open]{inset:3dvh 2vw auto 2vw!important;margin:0 auto!important;width:min(1440px,96vw)!important;max-width:96vw!important;height:94dvh;max-height:94dvh!important;display:flex;flex-direction:column;gap:8px}
  body #video-dialog>.toolbar{flex:none;background:#fff!important;color:#173b60!important;padding:8px 12px;border-radius:8px;margin:0!important}
  body #video-dialog #video-title{color:#173b60!important}
  body #video-dialog #close-video{background:#e7eef8!important;color:#173b60!important;min-height:30px;min-width:30px}
  body #video-dialog .video-watch-layout{flex:1;min-height:0;min-width:0;grid-template-columns:minmax(0,1fr) minmax(210px,29%);gap:12px}
  body #video-dialog .video-watch-main{min-width:0;min-height:0;display:flex;flex-direction:column;overflow:auto}
  body #video-dialog .video-watch-stage{flex:none;display:flex;flex-direction:column;background:#101827!important}
  body #video-dialog.video-expanded #video-screen{width:100%!important;height:min(52dvh,46vw)!important;max-height:none!important;aspect-ratio:auto!important;object-fit:contain}
  body #video-dialog #video-actions{display:flex;flex-wrap:wrap;gap:5px!important;padding:7px!important;background:#24384d!important;color:white!important}
  body #video-dialog #video-actions button,body #video-dialog #video-actions select,body #video-dialog #video-actions summary{min-width:28px!important;min-height:28px!important;padding:4px 6px!important;font-size:12px!important;background:#344c65!important;color:white!important;border-color:#607a94!important}
  body #video-dialog #video-actions button:hover,body #video-dialog #video-actions summary:hover{background:#0866f5!important;color:white!important}
  body #video-dialog .video-custom-seek{margin:0;min-width:0;accent-color:#2684ff}
  body #video-dialog .video-custom-volume{width:60px;min-width:35px}
  body #video-dialog .video-time-info{margin-right:auto;white-space:nowrap}
  body #video-dialog .video-settings{order:0}
  body #video-dialog .video-settings .file-actions{width:min(270px,75vw);grid-template-columns:1fr 1fr}
  body #video-dialog #video-queue-label{grid-column:1/-1;display:grid;min-width:0;font-size:11px}
  body #video-dialog .video-watch-side{display:flex;flex-direction:column;min-height:0;overflow:hidden;background:#fff!important;color:#173b60!important}
  body #video-dialog .video-watch-list{flex:1;min-height:0;max-height:none;overflow:auto}
  body #video-dialog .video-watch-tabs button{background:#e7eef8!important;color:#173b60!important;border-color:#bacce0!important}
  body #video-dialog .video-watch-tabs button[aria-pressed=true],body #video-dialog .video-watch-tabs button:hover{background:#0866f5!important;color:white!important}
  body #video-dialog .video-watch-item{background:#fff!important;color:#173b60!important;border-color:#d6e2ef!important}
  body #video-dialog .video-watch-item:hover,body #video-dialog .video-watch-item[aria-current=true]{background:#dbeafe!important;color:#0759ce!important}
  body #video-dialog .video-watch-item span:last-child{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  body #video-dialog .video-watch-item small{display:block;color:#52627c;font-size:11px;margin-top:4px}
  body #video-dialog .video-watch-art{position:relative;overflow:hidden;background:#dbe7f5!important;color:#125bc2!important;width:88px;height:50px}
  body #video-dialog .video-watch-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  body #video-dialog .video-watch-details{background:#fff!important;color:#173b60!important;padding:10px;margin-top:8px}
  body #video-dialog .video-watch-details h2{font-size:16px;overflow-wrap:anywhere}
  body #video-dialog .video-watch-details p{margin:5px 0}
  body #video-dialog .video-watch-details button{background:#08766c!important;color:white!important}
  body #video-dialog .video-watch-details a{background:#e7f0ff!important;color:#0759ce!important}
  body #video-dialog #video-status{color:#173b60!important}
  @media(max-width:760px){body #video-dialog.video-expanded[open]{inset:1dvh 1vw auto!important;width:98vw!important;max-width:98vw!important;height:98dvh;overflow:auto!important}body #video-dialog .video-watch-layout{display:block}body #video-dialog .video-watch-list{max-height:28dvh}body #video-dialog.video-expanded #video-screen{height:36dvh!important}}
  `;
  style.textContent += `
body #video-dialog .video-watch-side .video-watch-item span:not(.video-watch-art),body #video-dialog .video-watch-side .video-watch-item small,body #video-dialog .video-watch-details h2,body #video-dialog .video-watch-details p,body #video-dialog .video-watch-side .video-watch-list p{color:#173b60!important;opacity:1!important;text-shadow:none!important}
body #video-dialog .video-watch-side .video-watch-item small,body #video-dialog .video-watch-details p{color:#475569!important}
body #video-dialog .video-watch-side .video-watch-item:hover span:not(.video-watch-art),body #video-dialog .video-watch-side .video-watch-item[aria-current=true] span:not(.video-watch-art){color:#084a9e!important}
body #video-dialog #video-actions select{flex:0 0 auto!important;width:64px!important;max-width:64px!important;min-width:0!important}
body #video-dialog #video-actions{min-width:0!important}
body #video-dialog .video-watch-main{overflow-x:hidden!important}
body #video-dialog .video-watch-item>span:last-child{flex:1;min-width:0}
body #video-dialog .video-watch-details a{color:#084a9e!important}
body #video-dialog .video-watch-details button{color:#fff!important}
body #video-dialog .video-watch-details button:hover{background:#065b54!important;color:white!important}
body #video-dialog .video-watch-list{color:#173b60!important;scrollbar-color:#94a9c0 #edf3fa}
body #video-dialog .video-watch-main{scrollbar-color:#94a9c0 #edf3fa}
`;
  style.textContent += `
body #video-dialog .video-watch-side button.video-watch-item:is(:hover,:focus-visible,[aria-current=true]){background:#dbeafe!important;background-image:none!important;color:#12365c!important;border-color:#93b5de!important}
body #video-dialog .video-watch-side button.video-watch-item:is(:hover,:focus-visible,[aria-current=true]) span:not(.video-watch-art){color:#12365c!important}
body #video-dialog .video-watch-side button.video-watch-item:is(:hover,:focus-visible,[aria-current=true]) small{color:#334155!important}
body #video-dialog .video-watch-side button.video-watch-item:is(:hover,:focus-visible,[aria-current=true]) .video-watch-art{background:#c5dcfa!important;color:#084a9e!important}
body #video-dialog .video-watch-side button.video-watch-item:focus-visible{outline:2px solid #125bc2;outline-offset:-2px}
`;
  style.textContent += `
body #video-dialog .video-watch-stage{overflow:visible}
body #video-dialog .video-watch-stage:fullscreen,body #video-dialog .video-watch-stage.video-fullscreen-fallback{display:flex!important;flex-direction:column!important;width:100vw!important;height:100dvh!important;max-width:none!important;max-height:none!important;background:#000!important;border-radius:0!important;overflow:visible!important}
body #video-dialog .video-watch-stage.video-fullscreen-fallback{position:fixed!important;inset:0!important;z-index:2147483647!important}
body #video-dialog .video-watch-stage:is(:fullscreen,.video-fullscreen-fallback) #video-screen{flex:1 1 0!important;min-height:0!important;height:0!important;width:100%!important;max-height:none!important;aspect-ratio:auto!important;border-radius:0!important;object-fit:contain!important}
body #video-dialog .video-watch-stage:is(:fullscreen,.video-fullscreen-fallback) #video-actions{flex:none!important;width:100%!important;box-sizing:border-box}
body #video-dialog .video-settings .file-actions{z-index:10}
body #video-dialog #video-actions button[aria-pressed=true]{background:#125bc2!important;color:white!important}
body #video-dialog #video-actions button:disabled{opacity:.45;cursor:not-allowed}
`;
  document.addEventListener("keydown",e=>{if(!dialog.open||e.defaultPrevented)return;if(e.key==="Escape"&&stage.classList.contains("video-fullscreen-fallback")){e.preventDefault();stage.classList.remove("video-fullscreen-fallback");paintFullscreen();return;}if(e.target.closest?.("input,select,textarea,button,a,summary,[contenteditable]"))return;if(e.key.toLowerCase()==="f"){e.preventDefault();full.click();}else if(e.key===" "){e.preventDefault();playToggle.click();}else if(e.key.toLowerCase()==="m"){e.preventDefault();mute.click();}else if(["ArrowLeft","ArrowRight"].includes(e.key)&&Number.isFinite(video.duration)){e.preventDefault();video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+(e.key==="ArrowLeft"?-10:10)));}});
  let repeatMode = 0;
  repeat.addEventListener("click", () => {
    repeatMode = (repeatMode + 1) % 3;
    icon(repeat, repeatMode === 2 ? "↻¹" : "↻", ["Repeat off", "Repeat all", "Repeat one"][repeatMode]);
    repeat.setAttribute("aria-pressed", String(repeatMode !== 0));
    refreshQueue();
  });
  function shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  let visibleVideos = [];
  let queue = [];
  let index = 0;
  let selected;
  let trigger;
  let attempt = 0;
  let restored = false;
  let lastSaved = -1;
  const positionKey = () => selected ? "zunko-position:video:" + selected.id : null;
  function savePosition(force = false) {
    const key = positionKey();
    if (!key || !restored || !Number.isFinite(video.duration)) return;
    const seconds = Math.floor(video.currentTime);
    if (!force && Math.abs(seconds-lastSaved)<5) return;
    try {
      if (video.ended || seconds >= video.duration-2) localStorage.removeItem(key);
      else localStorage.setItem(key,String(seconds));
      lastSaved=seconds;
    } catch {}
  }
  video.addEventListener("loadedmetadata", () => {
    video.playbackRate=Number(speed.value);
    if (restored) return;
    try {
      const seconds=Number(localStorage.getItem(positionKey()));
      if (seconds>0 && seconds<video.duration-2) video.currentTime=seconds;
    } catch {}
    restored=true;
  });
  video.addEventListener("timeupdate",()=>savePosition());
  video.addEventListener("pause",()=>savePosition(true));
  video.addEventListener("ended",()=>savePosition(true));
  window.addEventListener("pagehide",()=>savePosition(true));

  function playbackFailed() {
    if (!dialog.open) return;
    status.textContent = "Could not play this video. Try again or download the file.";
    retry.hidden = false;
  }

  function refreshQueue() {
    selector.replaceChildren(...queue.map((item, position) => new Option((position + 1) + ". " + item.name, String(position))));
    selector.value = String(index);
    queueLabel.hidden = queue.length < 2;
    previous.hidden = next.hidden = queue.length < 2;
    previous.disabled = index === 0;
    next.disabled = index === queue.length - 1 && repeatMode !== 1;
    shuffle.disabled = queue.length < 2;paintSide();
  }
  shuffle.addEventListener("click", () => {
    if (!selected) return;
    queue = [selected, ...shuffled(queue.filter(item => item.id !== selected.id))];
    index = 0;
    refreshQueue();
  });
  async function play() {
    savePosition(true);
    restored=false;
    lastSaved=-1;
    const request = ++attempt;
    selected = queue[index];
    title.textContent = selected.name;name.textContent=selected.name;metadata.textContent=(Number(selected.bytes||0)/1048576).toFixed(1)+" MiB";download.href="/api/account/drive/download?"+new URLSearchParams({id:selected.id});paintSide();
    selector.value = String(index);
    const hasQueue = queue.length > 1;
    previous.hidden = next.hidden = !hasQueue;
    previous.disabled = index === 0;
    next.disabled = index === queue.length - 1 && repeatMode !== 1;
    refreshQueue();
    status.textContent = "";
    retry.hidden = true;
    video.playbackRate=Number(speed.value);
    video.src = "/api/account/drive/watch?" + new URLSearchParams({id: selected.id,opened:"true"});
    try {
      await video.play();
    } catch (error) {
      if (request === attempt && error.name !== "AbortError") playbackFailed();
    }
  }

  function open(items, button, start = 0) {
    if (!items.length) return;
    queue = [...items];
    index = start;
    selector.replaceChildren(...items.map((item, position) => new Option((position + 1) + ". " + item.name, String(position))));
    queueLabel.hidden = items.length < 2;
    trigger = button;
    onOpen();
    if (!dialog.open) {video.volume=0.35;video.muted=false;dialog.classList.add("video-expanded");float.textContent="Float";dialog.show();}
    void play();
  }

  function shift(offset) {
    if (!dialog.open) return;
    if (queue[index + offset]) index += offset;
    else if (repeatMode === 1 && offset > 0 && queue.length) index = 0;
    else return;
    void play();
  }

  selector.addEventListener("change", () => {
    index = Number(selector.value);
    void play();
  });
  previous.addEventListener("click", () => shift(-1));
  next.addEventListener("click", () => shift(1));
  video.addEventListener("ended", () => {if (repeatMode === 2) void play(); else shift(1);});

  function close() {
    if (!dialog.open) return;
    if(document.fullscreenElement===stage)void document.exitFullscreen().catch(()=>{});
    stage.classList.remove("video-fullscreen-fallback");paintFullscreen();
    video.pause();
    dialog.close();
  }

  video.addEventListener("error", playbackFailed);
  retry.addEventListener("click", () => {void play();});
  document.querySelector("#close-video").addEventListener("click", close);
  dialog.addEventListener("close", () => {
    attempt++;
    stage.classList.remove("video-fullscreen-fallback");if(document.fullscreenElement===stage)void document.exitFullscreen().catch(()=>{});paintFullscreen();
    if(document.pictureInPictureElement===video)void document.exitPictureInPicture().catch(()=>{});
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (trigger?.isConnected) trigger.focus();
    else focusFallback();
  });

  function openFile(file, source) {
    // Open as a single video by default. Playlists are a separate action.
    open([file], source);
  }

  return {
    openFile,
    close,
    setFiles(items) {visibleVideos = items;},
    playPlaylist(items) {open(items, null);},
    button(file) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "track-play";
      button.textContent = "Watch";
      button.setAttribute("aria-label", "Watch " + file.name);
      button.addEventListener("click", () => openFile(file, button));
      return button;
    },
  };
}

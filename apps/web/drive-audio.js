import {audiusStream} from "./audius.js";
function formatTime(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// Changing page normally reloads the document, which destroys the <audio> element.
// While music plays, open the next page in a frame underneath the player instead.
function keepPlayingAcrossPages(panel,audio){
  if(window!==window.top)return;
  // These pages have their own player or must never be framed, so they load normally.
  const excluded=["/","/login","/register","/logout","/drive","/music","/videos","/photos","/radio","/dj","/sign/recipient","/admin"];
  const allowed=url=>url.origin===location.origin&&!excluded.includes(url.pathname)&&!/^\/(auth|api)\/|\.[a-z0-9]+$/i.test(url.pathname);
  const start=location.href, startTitle=document.title;
  let frame;
  function close(){if(!frame)return;frame.remove();frame=undefined;document.title=startTitle;document.documentElement.style.overflow="";panel.style.removeProperty("z-index");}
  function show(url){
    if(!frame){
      frame=document.createElement("iframe");frame.title="OneDock page";
      frame.style.cssText="position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483600;background:var(--z-bg,#10151e)";
      frame.addEventListener("load",()=>{
        let doc,current;
        try{doc=frame.contentDocument;current=new URL(frame.contentWindow.location.href);}catch{}
        if(current?.href==="about:blank")return;
        // Blocked or unsupported destination: fall back to an ordinary page load.
        if(!doc||!allowed(current)){location.assign(current?.origin===location.origin?current.href:location.href);return;}
        history.replaceState(history.state,"",current.href);document.title=doc.title;
        doc.addEventListener("click",follow);
      });
      document.body.append(frame);
      if(panel.parentElement!==document.body)document.body.append(panel);
      panel.style.setProperty("z-index","2147483601","important");
      document.documentElement.style.overflow="hidden";
    }
    // replace() so the frame adds no history entries of its own.
    frame.contentWindow.location.replace(url);
  }
  function follow(event){
    const link=event.target.closest?.("a[href]");
    if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||link.hasAttribute("download")||(link.target&&link.target!=="_self"))return;
    const from=new URL(link.ownerDocument.defaultView.location.href), url=new URL(link.href);
    if(url.origin!==location.origin||(url.hash&&url.pathname===from.pathname&&url.search===from.search))return;
    const playing=!panel.hidden&&!audio.paused;
    if(frame&&url.href===start){event.preventDefault();history.pushState(null,"",url.href);close();return;}
    if(!playing||!allowed(url)||document.querySelector("#video-dialog[open]")){
      // Leaving the shell: load in the whole window, not inside the frame.
      if(frame){event.preventDefault();location.assign(url.href);}
      return;
    }
    event.preventDefault();history.pushState(null,"",url.href);show(url.href);
  }
  window.addEventListener("click",follow);
  window.addEventListener("popstate",()=>{
    if(location.href===start)close();
    else if(frame)frame.contentWindow.location.replace(location.href);
    else location.reload();
  });
}

export function musicPlayer({focusFallback}) {
  // A page shown inside the persistent shell shares the outer player, so audio never plays twice.
  if(window!==window.top){try{const outer=window.parent.oneDockPlayer;if(outer){document.getElementById("music-player")?.remove();return outer;}}catch{}}
  const panel = document.querySelector("#music-player");
  if (panel.playerApi) return panel.playerApi;
  const audio = document.querySelector("#track-audio");
  audio.preload="auto";
  keepPlayingAcrossPages(panel,audio);
  const name = document.querySelector("#track-name");
  const status = document.querySelector("#track-status");
  const toggle = document.querySelector("#track-toggle");
  const seek = document.querySelector("#track-seek");
  const wave = document.querySelector("#track-wave");
  const waveBars = new Map();
  function waveFor(id){
    if(waveBars.has(id))return waveBars.get(id);
    let seed = 2166136261;
    for(const ch of String(id||"track")){seed ^= ch.charCodeAt(0); seed = Math.imul(seed, 16777619);}
    const bars = Array.from({length: 72}, () => {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
      return 0.22 + ((seed >>> 0) % 78) / 100;
    });
    waveBars.set(id, bars);
    return bars;
  }
  function drawWave(progress=0){
    if(!wave)return;
    const ctx = wave.getContext("2d");
    const bars = waveFor(current?.id || "idle");
    const w = wave.width, h = wave.height;
    ctx.clearRect(0,0,w,h);
    const gap = 2, bw = (w - gap * bars.length) / bars.length;
    bars.forEach((level, i) => {
      const bh = Math.max(3, level * (h - 4));
      const x = i * (bw + gap);
      const played = (i + 1) / bars.length <= progress;
      ctx.fillStyle = played ? "#9fd0ff" : "rgba(159,208,255,.28)";
      ctx.fillRect(x, (h - bh) / 2, bw, bh);
    });
  }
  function seekFromWave(event){
    if(!current || !Number.isFinite(audio.duration) || audio.duration <= 0)return;
    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
    drawWave(ratio);
  }
  if(wave){
    wave.addEventListener("pointerdown", event => { wave.setPointerCapture(event.pointerId); seekFromWave(event); });
    wave.addEventListener("pointermove", event => { if(event.buttons) seekFromWave(event); });
  }
  function publishSession(){
    if(!("mediaSession" in navigator) || !current)return;
    try{
      navigator.mediaSession.metadata = new MediaMetadata({title: current.name || "OneDock", artist: current.artist || current.audio_metadata?.artist || "OneDock", album: "OneDock Music"});
      navigator.mediaSession.setActionHandler("play", () => { void audio.play(); });
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => shift(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => shift(1));
      navigator.mediaSession.setActionHandler("seekto", details => { if(Number.isFinite(details.seekTime)) audio.currentTime = details.seekTime; });
    }catch{}
  }

  const elapsed = document.querySelector("#track-elapsed");
  const duration = document.querySelector("#track-duration");
  const mute = document.querySelector("#track-mute");
  const volume = document.querySelector("#track-volume");
  const volumeIcon = document.querySelector("#track-volume-icon");
  const previous = document.querySelector("#track-previous");
  const next = document.querySelector("#track-next");
  const retry = document.querySelector("#track-retry");
  const close = document.querySelector("#close-player");
  const playerSvg = (path, fill = "none") => `<svg viewBox="0 0 24 24" width="18" height="18" fill="${fill}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  close.innerHTML=playerSvg("M18 6 6 18M6 6l12 12");close.setAttribute("aria-label","Close music player");close.title="Close music player";
  const favourite=document.createElement("button");favourite.type="button";favourite.className="player-favourite";favourite.hidden=true;favourite.title="Add to Favourites";favourite.setAttribute("aria-label","Add to Favourites");favourite.setAttribute("aria-pressed","false");mute.before(favourite);
  const lyricsButton=document.createElement("button");lyricsButton.type="button";lyricsButton.className="player-lyrics";lyricsButton.title="Lyrics and notes";lyricsButton.setAttribute("aria-label","Lyrics and notes");lyricsButton.textContent="Lyrics";
  const shareButton=document.createElement("button");shareButton.type="button";shareButton.className="player-share";shareButton.title="Copy track link";shareButton.setAttribute("aria-label","Copy track link");shareButton.textContent="Share";
  const lyricsPanel=document.createElement("section");lyricsPanel.className="player-lyrics-panel";lyricsPanel.hidden=true;lyricsPanel.setAttribute("aria-label","Lyrics and notes");
  mute.before(lyricsButton,shareButton);panel.append(lyricsPanel);
  function trackNote(){const m=current?.audio_metadata||{};return [m.lyrics,m.unsynced_lyrics,m.comment,current?.comment].find(v=>typeof v==="string"&&v.trim())||"";}
  function paintLyrics(){const note=trackNote();lyricsPanel.replaceChildren();const h=document.createElement("h3");h.textContent=note?"Lyrics and notes":"No lyrics for this track";const p=document.createElement("p");p.textContent=note||"This track has no embedded lyrics or notes.";lyricsPanel.append(h,p);lyricsButton.setAttribute("aria-pressed",String(!lyricsPanel.hidden));}
  lyricsButton.onclick=()=>{lyricsPanel.hidden=!lyricsPanel.hidden;paintLyrics();};
  shareButton.onclick=async()=>{if(!current)return;const artist=current.artist||current.audio_metadata?.artist||"OneDock";const text=`Now playing on OneDock: ${artist} — ${current.name}`;try{await navigator.clipboard.writeText(text+"\n"+location.href);status.textContent="Track link copied.";}catch{status.textContent=text;}};

  let favouriteBusy=false;
  
  
  const buttons = new Map();
  const queueControls = document.createElement("div");
  queueControls.className = "player-modes";
  queueControls.setAttribute("role", "group");
  queueControls.setAttribute("aria-label", "Playback modes");
  const shuffle = document.createElement("button");
  const repeat = document.createElement("button");
  for (const button of [shuffle, repeat]) button.type = "button";
  shuffle.dataset.mode="shuffle";shuffle.innerHTML=playerSvg("M16 3h5v5M4 20 21 3M21 16v5h-5M4 4l5 5m3 3 4 4");shuffle.title="Shuffle off";shuffle.setAttribute("aria-label","Shuffle off");
  shuffle.setAttribute("aria-pressed","false");
  let shuffleOn=false;
  let originalQueue=[];
  repeat.dataset.mode="repeat";repeat.innerHTML=playerSvg("M17 2l4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3");repeat.title="Repeat off";repeat.setAttribute("aria-label","Repeat off");
  queueControls.append(shuffle, repeat);
  panel.querySelector('.player-playback').prepend(queueControls);
  const sleep=document.createElement("select");sleep.setAttribute("aria-label","Sleep timer");sleep.title="Pause music automatically";
  for(const [value,label] of [["0","Sleep timer off"],["5","5 minutes"],["15","15 minutes"],["30","30 minutes"],["45","45 minutes"],["60","60 minutes"],["90","90 minutes"],["end","End of track"]])sleep.add(new Option(label,value));
  const sleepIcon=document.createElement("span");sleepIcon.className="player-sleep-icon";sleepIcon.innerHTML=playerSvg("M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0");sleepIcon.title="Sleep timer";
  const sleepStatus=document.createElement("span");sleepStatus.setAttribute("role","status");queueControls.append(sleep,sleepStatus);
  let sleepDeadline=0,sleepAtEnd=false,sleepInterval;
  function clearSleep(){clearInterval(sleepInterval);sleepDeadline=0;sleepAtEnd=false;sleep.value="0";sleepStatus.textContent="";}
  function checkSleep(){if(!sleepDeadline)return;const left=Math.ceil((sleepDeadline-Date.now())/1000);if(left<=0){clearSleep();audio.pause();sleepStatus.textContent="Sleep timer finished";}else sleepStatus.textContent=formatTime(left)+" remaining";}
  sleep.onchange=()=>{const choice=sleep.value;clearSleep();sleep.value=choice;if(choice==="end"){sleepAtEnd=true;sleepStatus.textContent="Stops after this track";}else if(Number(choice)>0){sleepDeadline=Date.now()+Number(choice)*60000;checkSleep();sleepInterval=setInterval(checkSleep,1000);}};
  document.addEventListener("visibilitychange",checkSleep);
  const normalise=document.createElement("button");normalise.type="button";normalise.dataset.mode="normalise";normalise.setAttribute("aria-pressed","false");normalise.title="Apply available ReplayGain track metadata";queueControls.append(normalise);
  let normaliseOn=false,requestedVolume=0.35,appliedVolume=0.35;
  function applyNormalisation(){const raw=current?.replay_gain_db??current?.replaygain_track_gain??current?.audio_metadata?.replaygain_track_gain;const gain=raw==null?NaN:parseFloat(raw);const factor=normaliseOn&&Number.isFinite(gain)?Math.pow(10,Math.max(-24,Math.min(12,gain))/20):1;appliedVolume=Math.min(1,requestedVolume*factor);audio.volume=appliedVolume;normalise.title=normaliseOn?(Number.isFinite(gain)?"ReplayGain "+gain+" dB":"No ReplayGain metadata for this track"):"Apply available ReplayGain track metadata";}
  function paintNormalise(){normalise.innerHTML=playerSvg("M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6");normalise.insertAdjacentHTML("beforeend","<span>Normalise</span>");normalise.setAttribute("aria-pressed",String(normaliseOn));}
  paintNormalise();
  normalise.onclick=()=>{normaliseOn=!normaliseOn;paintNormalise();applyNormalisation();};
  const artwork=document.createElement("img");artwork.alt="Album artwork";artwork.hidden=true;
  const cover=document.createElement("div");cover.className="music-cover";cover.textContent="♫";cover.append(artwork);panel.prepend(cover);
  const visual=document.createElement("canvas");visual.className="music-visualiser";visual.width=640;visual.height=100;visual.hidden=true;visual.setAttribute("aria-label","Live audio frequency visualiser");panel.append(visual);
  const visualButton=document.createElement("button");visualButton.type="button";visualButton.dataset.mode="visualiser";visualButton.innerHTML=playerSvg("M4 19V9m5 10V5m5 14v-7m5 7V3");visualButton.insertAdjacentHTML("beforeend","<span>Visualiser</span>");visualButton.setAttribute("aria-pressed","false");queueControls.append(visualButton);
  const full=document.createElement("button");full.type="button";full.dataset.mode="fullscreen";full.innerHTML=playerSvg("M8 3H3v5m13-5h5v5m0 8v5h-5M3 16v5h5");full.insertAdjacentHTML("beforeend","<span>Full screen</span>");full.setAttribute("aria-label","Open full screen player");queueControls.append(full);
  const style=document.createElement("style");style.textContent=`
  #music-player#music-player#music-player:not(.now-playing):not([hidden]){position:fixed!important;inset:auto auto 88px 16px!important;z-index:75!important;width:min(440px,calc(100vw - 32px))!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;box-sizing:border-box!important;display:block!important;padding:10px!important;background:#111d3b!important;color:#f8fbff!important;border:1px solid #3c82e8!important;border-radius:14px!important;box-shadow:0 8px 28px #07132966!important;font:13px system-ui,sans-serif}
  #music-player#music-player#music-player[hidden]{display:none!important}
  #music-player#music-player#music-player:not(.now-playing) :is(.player-main,.player-playback){display:flex!important;flex-direction:column!important;gap:6px!important;width:100%!important;min-width:0!important}
  #music-player#music-player#music-player .player-identity{display:block!important;min-width:0!important;padding:0 36px 0 0!important}
  #music-player#music-player#music-player :is(.music-cover,.player-art,#player-title,.floating-track-badges,.floating-volume-percent,.player-modes,.music-visualiser){display:none!important}
  #music-player#music-player#music-player :is(#track-name,.floating-track-artist){display:block!important;margin:0!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;color:#f8fbff!important}
  #music-player#music-player#music-player #track-name{font-weight:700;white-space:normal!important;overflow:visible!important;overflow-wrap:anywhere}
  @media(min-width:1041px){body.zunko-workspace #music-player#music-player#music-player:not(.now-playing):not([hidden]){left:80px!important}body.zunko-workspace.zunko-rail-expanded #music-player#music-player#music-player:not(.now-playing):not([hidden]){left:calc(var(--z-rail,232px) + 16px)!important;width:min(440px,calc(100vw - var(--z-rail,232px) - 32px))!important}}
  #music-player#music-player#music-player .floating-track-artist{font-size:11px;opacity:.75}
  #music-player#music-player#music-player :is(.player-transport,.player-options,.player-timeline){display:flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;width:100%!important}
  #music-player#music-player#music-player input[type=range]{flex:1;min-width:0!important;width:auto!important;accent-color:#32c5ee}
  #music-player#music-player#music-player button{display:inline-flex!important;align-items:center;justify-content:center;width:32px!important;height:32px!important;min-width:32px!important;min-height:32px!important;padding:0!important;border:1px solid #4e6da8!important;border-radius:8px!important;background:#1b3361!important;color:#fff!important}
  #music-player#music-player#music-player button[hidden]{display:none!important}
  #music-player#music-player#music-player button:disabled{opacity:.45}
  #music-player#music-player#music-player button[aria-pressed=true]{background:#6d28d9!important}
  #music-player#music-player#music-player .player-favourite[data-active=true]{background:#e11d48!important;border-color:#fda4af!important}
  #music-player#music-player#music-player #track-retry{width:auto!important;padding:0 10px!important}
  #music-player#music-player#music-player #close-player{position:absolute!important;top:8px;right:8px}
  #music-player#music-player#music-player .player-feedback p:empty{display:none}
  #music-player#music-player#music-player .repeat-one{font-size:9px}
  #music-player.now-playing{position:fixed!important;inset:0!important;z-index:900!important}
  @media(max-width:760px){#music-player#music-player#music-player:not(.now-playing):not([hidden]){left:8px!important;right:auto!important;bottom:calc(130px + env(safe-area-inset-bottom,0px))!important;width:min(440px,calc(100vw - 16px))!important}}
  `;panel.append(style);
  const artist=document.createElement("p");artist.className="floating-track-artist";const badges=document.createElement("div");badges.className="floating-track-badges";name.after(artist,badges);
  const percent=document.createElement("span");percent.className="floating-volume-percent";volume.after(percent);
  const transport=panel.querySelector(".player-transport");transport.prepend(shuffle);transport.append(repeat);
  queueControls.append(sleepIcon,sleep,sleepStatus,normalise,visualButton,full);
  
  function paintFloatingMetadata(track){const m=track?.audio_metadata||{};artist.textContent=track?.artist||m.artist||"Unknown artist";badges.replaceChildren();for(const value of [track?.source==="audius"?"Audius":"OneDock", /\.(mp3|wav|flac|aac|m4a|ogg|opus|wma|aiff)$/i.test(track?.name||"")?track.name.split(".").pop().toUpperCase():"",m.bitrate?Math.round(Number(m.bitrate)/1000)+" kbps":"",track?.bytes?(Number(track.bytes)/1048576).toFixed(1)+" MiB":""]){if(value){const b=document.createElement("span");b.textContent=value;badges.append(b);}}}
  

  /* Shared compact player: My Music and OneDock Flow use this same player. */
  

  /* Stable favourite and transport controls: state changes must never resize the player. */
  
  let analyser,context,source,animation=0;
  function drawVisual(){animation=0;if(visual.hidden||audio.paused||panel.hidden||!analyser)return;const data=new Uint8Array(analyser.frequencyBinCount);analyser.getByteFrequencyData(data);const ctx=visual.getContext("2d");ctx.clearRect(0,0,visual.width,visual.height);const spectrum=ctx.createLinearGradient(0,0,visual.width,0);spectrum.addColorStop(0,"#22d3ee");spectrum.addColorStop(.28,"#38bdf8");spectrum.addColorStop(.55,"#8b5cf6");spectrum.addColorStop(.78,"#ec4899");spectrum.addColorStop(1,"#fb923c");ctx.fillStyle=spectrum;const mode="bars";if(mode==="wave"){const wave=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(wave);ctx.beginPath();for(let i=0;i<wave.length;i++){const x=i*visual.width/wave.length,y=wave[i]/255*visual.height;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.lineWidth=3;ctx.strokeStyle=spectrum;ctx.stroke();}else for(let i=0;i<48;i++){const h=data[i]*visual.height/255;if(mode==="mirror")ctx.fillRect(i*visual.width/48,visual.height/2-h/2,visual.width/48-3,h);else if(mode==="dots"){for(let y=visual.height-8;y>visual.height-h;y-=10){ctx.beginPath();ctx.arc(i*visual.width/48+4,y,3,0,Math.PI*2);ctx.fill();}}else ctx.fillRect(i*visual.width/48,visual.height-h,visual.width/48-3,h);}animation=requestAnimationFrame(drawVisual);}
  function startVisual(){if(!animation&&!visual.hidden&&!audio.paused)animation=requestAnimationFrame(drawVisual);}
  visualButton.onclick=async()=>{if(!visual.hidden){visual.hidden=true;visualButton.setAttribute("aria-pressed","false");cancelAnimationFrame(animation);animation=0;return;}try{if(!context){const AudioEngine=window.AudioContext||window.webkitAudioContext;if(!AudioEngine)throw Error("Audio analysis unavailable");context=new AudioEngine();analyser=context.createAnalyser();analyser.fftSize=256;source=context.createMediaElementSource(audio);source.connect(analyser);analyser.connect(context.destination);}await context.resume();visual.hidden=false;visualButton.setAttribute("aria-pressed","true");startVisual();}catch{status.textContent="Visualiser unavailable in this browser."; }};
  audio.addEventListener("play",startVisual);
  function setFull(enabled){panel.classList.toggle("now-playing",enabled);full.innerHTML=playerSvg(enabled?"M8 3v5H3m13 0h5V3m0 13v5h-5M3 16v5h5":"M8 3H3v5m13-5h5v5m0 8v5h-5M3 16v5h5")+`<span>${enabled?"Exit full screen":"Full screen"}</span>`;full.setAttribute("aria-label",enabled?"Exit full screen":"Open full screen player");full.setAttribute("aria-pressed",String(enabled));}
  full.onclick=()=>setFull(!panel.classList.contains("now-playing"));
  const shortcutHint=document.createElement("small");shortcutHint.textContent="Shortcuts: Space play/pause · ←/→ seek · N/P next/previous · M mute · S shuffle";queueControls.append(shortcutHint);
  document.addEventListener("keydown",event=>{if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;const t=event.target;if(t?.isContentEditable||/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t?.tagName||"")||!current)return;const k=event.key.toLowerCase();if(k===" "){event.preventDefault();togglePlayback();}else if(k==="arrowleft"){event.preventDefault();audio.currentTime=Math.max(0,audio.currentTime-5);}else if(k==="arrowright"){event.preventDefault();audio.currentTime=Math.min(audio.duration||Infinity,audio.currentTime+5);}else if(k==="n"){event.preventDefault();shift(1);}else if(k==="p"){event.preventDefault();shift(-1);}else if(k==="m"){event.preventDefault();audio.muted=!audio.muted;}else if(k==="s"){event.preventDefault();shuffle.click();}else if(k==="r"){event.preventDefault();repeat.click();}});
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&panel.classList.contains("now-playing"))setFull(false);});
  
  



  
  // Keep the standard player compact and clear of the floating Chase launcher.
  

  // Keep the minimized player in its own lane, opposite Ask Chase.
  
function updateArtwork(track){artwork.hidden=true;artwork.removeAttribute("src");const candidate=track?.artwork_url??track?.album_artwork_url??track?.audio_metadata?.artwork_url;if(!candidate)return;try{const url=new URL(candidate,location.origin);if(url.origin!==location.origin&&url.protocol!=="https:")return;artwork.onload=()=>{artwork.hidden=false;};artwork.onerror=()=>{artwork.hidden=true;};artwork.src=url.href;}catch{}}
  let repeatMode = 0;
  repeat.addEventListener("click", () => {
    repeatMode = (repeatMode + 1) % 3;
    repeat.innerHTML=playerSvg("M17 2l4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3")+(repeatMode===2?"<span class=\"repeat-one\">1</span>":"");repeat.title=["Repeat off","Repeat all","Repeat one"][repeatMode];repeat.setAttribute("aria-label",repeat.title);repeat.setAttribute("aria-pressed",String(repeatMode!==0));
    updateActions();
  });
  function shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /* Keep first-play and restored playback in the same full-width site dock.
     The older player-floating rules must never collapse it into a right card. */
  
  let visibleTracks = [];
  let queue = [];
  let current;
  const queueStorageKey = "onedock.music.queue.v1";
  function saveQueue(){try{localStorage.setItem(queueStorageKey,JSON.stringify({version:1,items:queue.slice(0,500).map(({id,name,source,artist,artwork_url})=>({id,name,source,artist,artwork_url})),currentId:current?.id||null,shuffleOn,repeatMode,volume:requestedVolume,normaliseOn,playing:Boolean(current)&&!audio.paused}));}catch{}}
  function restoreQueue(){try{const saved=JSON.parse(localStorage.getItem(queueStorageKey)||"null");if(saved?.version!==1||!Array.isArray(saved.items))return;queue=saved.items.filter(t=>typeof t?.id==="string"&&typeof t?.name==="string").slice(0,500);originalQueue=[...queue];shuffleOn=Boolean(saved.shuffleOn);repeatMode=[0,1,2].includes(saved.repeatMode)?saved.repeatMode:0;requestedVolume=Number.isFinite(saved.volume)?Math.max(0,Math.min(1,saved.volume)):.35;normaliseOn=Boolean(saved.normaliseOn);const track=queue.find(t=>t.id===saved.currentId);if(track){current=track;name.textContent=track.name;name.title=track.name;updateArtwork(track);paintFloatingMetadata(track);drawWave(0);publishSession();paintLyrics();audio.src=track.source==="flow-upload"?"/api/account/drive/flow-listen?id="+encodeURIComponent(track.id.slice(5)):track.source==="audius"?audiusStream(track.id.slice(7)):"/api/account/drive/listen?"+new URLSearchParams({id:track.id});audio.pause();restored=false;updateVisibility();updateActions();status.textContent="";if(saved.playing)void audio.play().catch(()=>{status.textContent="Press Play to resume.";});}}catch{}}
  let attempt = 0;
  let restored = false;
  let lastSaved = -1;
  const positionKey = () => current ? "zunko-position:audio:" + current.id : null;
  function savePosition(force = false) {
    const key = positionKey();
    if (!key || !restored || !Number.isFinite(audio.duration)) return;
    const seconds = Math.floor(audio.currentTime);
    if (!force && Math.abs(seconds-lastSaved)<5) return;
    try {
      if (audio.ended || seconds >= audio.duration-2) localStorage.removeItem(key);
      else localStorage.setItem(key,String(seconds));
      lastSaved=seconds;
    } catch {}
  }
  audio.addEventListener("loadedmetadata", () => {
    if (restored) return;
    try {
      const seconds=Number(localStorage.getItem(positionKey()));
      if (seconds>0 && seconds<audio.duration-2) audio.currentTime=seconds;
    } catch {}
    restored=true;
  });
  audio.addEventListener("timeupdate",()=>savePosition());
  audio.addEventListener("pause",()=>savePosition(true));
  audio.addEventListener("ended",()=>savePosition(true));
  window.addEventListener("pagehide",()=>{savePosition(true);saveQueue();});

  function updateVisibility() {
    panel.hidden=!current;
    document.body.classList.toggle("player-open", Boolean(current));
  }

  function labelButton(button, label) {
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  function updateTimeline() {
    const total = Number.isFinite(audio.duration) ? audio.duration : 0;
    const position = Math.min(audio.currentTime, total);
    seek.disabled = total <= 0;
    seek.max = String(total);
    seek.value = String(position);
    drawWave(total > 0 ? position / total : 0);
    elapsed.textContent = formatTime(position);
    duration.textContent = formatTime(total);
    seek.setAttribute("aria-valuetext", `${elapsed.textContent} of ${duration.textContent}`);
  }

  let flowFavouriteHandler=null;
  function isFlowTrack(track){return Boolean(track&&(track.source==="audius"||track.source==="flow-upload")&&/^(audius|flow):[A-Za-z0-9-]+$/.test(track.id||""));}
  function supportsFavourite(track){return Boolean(track&&((typeof track.id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(track.id)&&track.source!=="audius"&&track.source!=="flow-upload")||(isFlowTrack(track)&&flowFavouriteHandler)));}
  function paintFavourite(){const available=supportsFavourite(current),active=Boolean(current?.starred);favourite.hidden=!current;favourite.innerHTML=playerSvg("M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z",active?"currentColor":"none");favourite.disabled=!available||favouriteBusy;favourite.dataset.active=String(active);favourite.setAttribute("aria-pressed",String(active));favourite.setAttribute("aria-label",active?"Remove from Favourites":"Add to Favourites");favourite.title=available?(active?"Remove from Favourites":"Add to Favourites"):"Favourites are unavailable for this track";favourite.setAttribute("aria-disabled",String(!available||favouriteBusy));}
  async function toggleFavourite(){const track=current;if(!supportsFavourite(track)||favouriteBusy)return;const id=track.id;favouriteBusy=true;paintFavourite();try{let starred;if(isFlowTrack(track)){starred=Boolean(await flowFavouriteHandler(track,!Boolean(track.starred)));}else{const response=await fetch("/api/account/drive/star-file",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,starred:!Boolean(track.starred)})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"Could not update Favourites.");starred=Boolean(result.starred);document.dispatchEvent(new Event("zunko-music-library-updated"));}visibleTracks=visibleTracks.map(item=>item.id===id?{...item,starred}:item);queue=queue.map(item=>item.id===id?{...item,starred}:item);originalQueue=originalQueue.map(item=>item.id===id?{...item,starred}:item);if(current?.id===id)current={...current,starred};}catch(error){status.textContent=error instanceof Error?error.message:"Could not update Favourites.";status.dataset.error="true";}finally{favouriteBusy=false;paintFavourite();}}
  favourite.addEventListener("click",()=>void toggleFavourite());

  function updateVolume() {
    const silent = audio.muted || audio.volume === 0;
    volume.value = String(Math.round(requestedVolume * 100));percent.textContent=volume.value+"%";
    labelButton(mute, silent ? "Unmute" : "Mute");
    volumeIcon.innerHTML = playerSvg(silent ? "M11 5 6 9H3v6h3l5 4zM16 9l5 6m0-6-5 6" : "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13");
  }

  const queuePanel=document.createElement("details");queuePanel.className="music-queue-panel";const queueSummary=document.createElement("summary");const queueSearch=document.createElement("input");queueSearch.type="search";queueSearch.placeholder="Search this queue";queueSearch.setAttribute("aria-label","Search queue");const queueList=document.createElement("ol");queueList.className="music-queue-list";queuePanel.append(queueSummary,queueSearch,queueList);queueControls.append(queuePanel);queueSearch.addEventListener("input",()=>renderQueue());
  function renderQueue(){const query=queueSearch.value.trim().toLowerCase();queueList.replaceChildren();queue.forEach((track,index)=>{if(query && !(`${track.name} ${track.artist||""}`).toLowerCase().includes(query))return;const row=document.createElement("li");row.draggable=true;row.dataset.queueId=track.id;row.dataset.current=String(track.id===current?.id);const label=document.createElement("span");label.textContent=(index+1)+". "+track.name;const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label","Remove "+track.name+" from queue");remove.onclick=()=>{queue=queue.filter(t=>t.id!==track.id);originalQueue=originalQueue.filter(t=>t.id!==track.id);saveQueue();renderQueue();updateActions();};row.append(label,remove);row.addEventListener("dragstart",e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",track.id);});row.addEventListener("dragover",e=>e.preventDefault());row.addEventListener("drop",e=>{e.preventDefault();const from=queue.findIndex(t=>t.id===e.dataTransfer.getData("text/plain"));const to=queue.findIndex(t=>t.id===track.id);if(from<0||to<0||from===to)return;const moved=queue.splice(from,1)[0];queue.splice(to,0,moved);originalQueue=[...queue];saveQueue();renderQueue();updateActions();});row.ondblclick=()=>void play(track);queueList.append(row);});queueSummary.textContent="Queue · "+queue.length+" tracks";}
  function updateActions() {
    const stopped = audio.paused || audio.ended;
    labelButton(toggle, stopped ? "Play" : "Pause");
    toggle.innerHTML = playerSvg(stopped ? "M7 4v16l13-8z" : "M7 4h3v16H7zM14 4h3v16h-3z");
    previous.innerHTML = playerSvg("M19 5v14L9 12zM5 5v14");
    next.innerHTML = playerSvg("M5 5v14l10-7zM19 5v14");
    const index = queue.findIndex(track => track.id === current?.id);
    previous.disabled = index <= 0;
    next.disabled = index < 0 || (index >= queue.length - 1 && repeatMode !== 1);
    shuffle.disabled=!current;
    shuffle.innerHTML=playerSvg("M16 3h5v5M4 20 21 3M21 16v5h-5M4 4l5 5m3 3 4 4");shuffle.title=shuffleOn?"Shuffle on":"Shuffle off";shuffle.setAttribute("aria-label",shuffle.title);
    shuffle.setAttribute("aria-pressed",String(shuffleOn));
    paintFavourite();
    renderQueue();saveQueue();
    panel.dataset.playing = String(Boolean(current) && !audio.paused && !audio.ended);
    for (const [id, button] of buttons) {
      const playing = current?.id === id && !audio.paused && !audio.ended;
      button.dataset.current = String(current?.id === id);
      button.dataset.playing = String(playing);
      button.textContent = playing ? "Pause" : "Play";
      button.setAttribute("aria-label", button.textContent + " " + button.dataset.trackName);
    }
  }

  function playbackFailed() {
    if (!current) return;
    status.textContent = current.source === "audius" ? "This Audius stream is unavailable. Try again or choose another track." : "Could not play this track. Try again or download the file.";
    retry.hidden = false;
    updateActions();
  }

  async function play(track) {
    savePosition(true);
    restored=false;
    lastSaved=-1;
    const request = ++attempt;
    if (!current && !audio.hasAttribute("src")) {requestedVolume=0.35;audio.muted=false;}
    current = track;
    updateArtwork(track);paintFloatingMetadata(track);drawWave(0);publishSession();paintLyrics();
    applyNormalisation();
    const opening = !audio.hasAttribute("src");
    updateVisibility();
    retry.hidden = true;
    name.textContent = track.name;
    name.title = track.name;
    status.textContent = "";
    audio.src = track.source === "flow-upload" ? "/api/account/drive/flow-listen?id=" + encodeURIComponent(track.id.slice(5)) : track.source === "audius" ? audiusStream(track.id.slice(7)) : "/api/account/drive/listen?" + new URLSearchParams({id: track.id,opened:"true"});
    updateTimeline();
    updateActions();
    if (opening) {
      toggle.focus({preventScroll: true});
    }
    try {
      await audio.play();
    } catch (error) {
      if (request === attempt && error.name !== "AbortError") playbackFailed();
    }
  }

  function togglePlayback() {
    if (!current) return;
    if (audio.error || audio.ended) {
      void play(current);
    } else if (!audio.paused) {
      audio.pause();
    } else {
      const request = attempt;
      void audio.play().catch(error => {
        if (request === attempt && error.name !== "AbortError") playbackFailed();
      });
    }
  }

  function shift(offset) {
    if(offset < 0 && current && audio.currentTime > 2){audio.currentTime = 0; drawWave(0); return;}
    const index = queue.findIndex(track => track.id === current?.id);
    if (index >= 0 && queue[index + offset]) void play(queue[index + offset]);
    else if (index >= 0 && repeatMode === 1 && offset > 0 && queue.length) void play(queue[0]);
  }

  function stop() {
    savePosition(true);
    attempt++;
    current = undefined;
    clearSleep();
    setFull(false);
    visual.hidden=true;visualButton.setAttribute("aria-pressed","false");cancelAnimationFrame(animation);animation=0;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    updateVisibility();
    retry.hidden = true;
    name.textContent = "";
    status.textContent = "";
    updateActions();
  }

  shuffle.addEventListener("click", () => {
    if (!current) return;
    shuffleOn=!shuffleOn;
    if(shuffleOn){originalQueue=[...queue];queue=[current,...shuffled(queue.filter(track=>track.id!==current.id))];}
    else {const ids=new Set(queue.map(track=>track.id));queue=originalQueue.filter(track=>ids.has(track.id));}
    updateActions();
  });
  toggle.addEventListener("click", togglePlayback);
  seek.addEventListener("input", () => {
    if (!seek.disabled) audio.currentTime = seek.valueAsNumber;
    updateTimeline();
  });
  mute.addEventListener("click", () => {
    if (audio.volume === 0) {
      requestedVolume = 0.35;applyNormalisation();
      audio.muted = false;
    } else {
      audio.muted = !audio.muted;
    }
  });
  volume.addEventListener("input", () => {
    requestedVolume = volume.valueAsNumber / 100;applyNormalisation();
    audio.muted = false;
  });
  audio.addEventListener("volumechange", updateVolume);
  for (const event of ["loadedmetadata", "durationchange", "timeupdate", "emptied"]) {
    audio.addEventListener(event, updateTimeline);
  }
  updateVolume();
  previous.addEventListener("click", () => shift(-1));
  next.addEventListener("click", () => shift(1));
  retry.addEventListener("click", () => {if (current) void play(current);});
  audio.addEventListener("ended", () => {
    updateActions();
    if(sleepAtEnd){clearSleep();sleepStatus.textContent="Sleep timer finished";return;}
    if (repeatMode === 2 && current) void play(current);
    else shift(1);
  });
  for (const event of ["play", "pause"]) audio.addEventListener(event, updateActions);
  audio.addEventListener("error", playbackFailed);
  close.addEventListener("click", () => {
    const trigger = buttons.get(current?.id);
    stop();
    if (trigger?.isConnected) trigger.focus();
    else focusFallback();
  });

  


  function activate(track) {
    if (current?.id !== track.id) {
      queue = visibleTracks.some(item => item.id === track.id) ? [...visibleTracks] : [track];
      originalQueue=[...queue];
      if(shuffleOn)queue=[track,...shuffled(queue.filter(item=>item.id!==track.id))];
      saveQueue();renderQueue();void play(track);
    } else {
      togglePlayback();
    }
  }

  /* Restore the original left-aligned horizontal player. Keep identity and playback
     controls side by side instead of compressing them into a single vertical stack. */
  

  /* Music page: compact inline player, never fixed over navigation or library content. */
  

  /* Unified one-line player everywhere; Music stays in document flow. */
  
  restoreQueue();
  return window.oneDockPlayer = panel.playerApi = {
    activate,
    pause() {audio.pause();},
    hasActivePlayback() {return Boolean(current&&!audio.paused&&!audio.ended);},
    hasCurrentTrack() {return Boolean(current);},
    enqueue(track, next=false) {
      if(!current){this.playPlaylist([track]);return;}if(current.id===track.id)return;queue=queue.filter(t=>t.id!==track.id);originalQueue=originalQueue.filter(t=>t.id!==track.id);for(const q of [queue,originalQueue]){const index=q.findIndex(t=>t.id===current.id);q.splice(next?index+1:q.length,0,track);}updateActions();saveQueue();
    },
    playPlaylist(items, options={}) {
      if(options.shuffle!==undefined)shuffleOn=!!options.shuffle;
      if([0,1,2].includes(options.repeat))repeatMode=options.repeat;
      if (!items.length) return;
      originalQueue=[...items];
      queue=(options.shuffle??shuffleOn)?shuffled(items):[...items];
      saveQueue();renderQueue();void play(queue[0]);
    },
    setMusicView(enabled) {
      document.body.classList.toggle("music-workspace", Boolean(enabled));
    },
    setFlowFavouriteHandler(handler) {
      flowFavouriteHandler=typeof handler==="function"?handler:null;
      paintFavourite();
    },
    setFavouriteState(id,starred) {
      visibleTracks=visibleTracks.map(item=>item.id===id?{...item,starred}:item);
      queue=queue.map(item=>item.id===id?{...item,starred}:item);
      originalQueue=originalQueue.map(item=>item.id===id?{...item,starred}:item);
      if(current?.id===id)current={...current,starred};
      paintFavourite();
    },
    setTracks(items) {
      visibleTracks = items;
      buttons.clear();
      const visible = new Map(items.map(track => [track.id, track]));
      queue = queue.map(track => visible.get(track.id) ?? track);
      if (current && visible.has(current.id)) {
        current = visible.get(current.id);
        name.textContent = current.name;
        name.title = current.name;
      }
      updateActions();
    },
    removeTracks(ids) {
      const removed = new Set(ids);
      queue = queue.filter(track => !removed.has(track.id));saveQueue();renderQueue();
      originalQueue=originalQueue.filter(track=>!removed.has(track.id));
      if (current && removed.has(current.id)) {
        const hadFocus = panel.contains(document.activeElement);
        stop();
        if (hadFocus) focusFallback();
      } else {
        updateActions();
      }
    },
    button(track) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "track-play";
      button.dataset.trackName = track.name;
      buttons.set(track.id, button);
      updateActions();
      button.addEventListener("click", () => activate(track));
      return button;
    },
  };
}

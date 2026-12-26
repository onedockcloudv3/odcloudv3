import {musicPlayer} from "./drive-audio.js?v=sonaar-player-1";
// Pages framed inside the Drive workspace already have the outer player.
if(!document.getElementById("music-player")){
  const player=document.createElement("section");
  player.id="music-player";
  player.className="music-player player-floating";
  player.hidden=true;
  player.setAttribute("aria-labelledby","player-title");
  player.innerHTML=`
    <audio id="track-audio" preload="none" hidden></audio>
    <div class="player-main">
      <div class="player-identity"><span class="player-art" aria-hidden="true"><span class="music-wave"></span></span><div class="track-heading"><h3 id="player-title">Now playing</h3><p id="track-name" aria-live="polite"></p></div></div>
      <div class="player-playback">
        <div class="player-transport">
          <button id="track-previous" type="button" aria-label="Previous track" title="Previous track">◀</button>
          <button id="track-toggle" type="button" aria-label="Play" title="Play">▶</button>
          <button id="track-next" type="button" aria-label="Next track" title="Next track">▶</button>
        </div>
        <div class="player-timeline"><span id="track-elapsed">0:00</span><div class="player-wave-wrap"><canvas id="track-wave" class="player-wave" width="640" height="42" aria-hidden="true"></canvas><input id="track-seek" type="range" min="0" max="0" step="1" value="0" aria-label="Playback position" disabled></div><span id="track-duration">0:00</span></div>
      </div>
      <div class="player-options"><button id="track-mute" type="button" aria-label="Mute" title="Mute"><span id="track-volume-icon">◖))</span></button><input id="track-volume" type="range" min="0" max="100" value="100" aria-label="Volume"><button id="close-player" type="button" aria-label="Stop playback" title="Stop playback">×</button></div>
    </div>
    <div class="player-feedback"><p id="track-status" role="status"></p><button id="track-retry" type="button" hidden>Retry playback</button></div>`;
  if(window.self!==window.top)player.style.display="none";
  document.body.append(player);
}
export const player=musicPlayer({focusFallback:()=>document.querySelector("main")?.focus()});

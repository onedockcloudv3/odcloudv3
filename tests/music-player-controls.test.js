import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Music player heart uses the persistent Drive favourites system", () => {
  const player = read("apps/web/drive-audio.js");
  const drive = read("apps/web/drive.js");
  const api = read("apps/api/accounts.ts");

  assert.match(player, /className="player-favourite"/);
  assert.match(player, /fetch\("\/api\/account\/drive\/star-file"/);
  assert.match(player, /JSON\.stringify\(\{id,starred:!Boolean\(track\.starred\)\}\)/);
  assert.match(player, /document\.dispatchEvent\(new Event\("zunko-music-library-updated"\)\)/);
  assert.match(player, /function supportsFavourite\(track\)/);
  assert.match(player, /function isFlowTrack\(track\)/);
  assert.match(player, /setFlowFavouriteHandler\(handler\)/);
  assert.match(player, /setFavouriteState\(id,starred\)/);
  assert.match(read("apps/web/audius.js"), /player\.setFavouriteState\(b\.dataset\.flowFavourite,yes\)/);
  assert.match(player, /flowFavouriteHandler\(track,!Boolean\(track\.starred\)\)/);
  assert.match(read("apps/web/audius.js"), /player\.setFlowFavouriteHandler\(toggleFlowFavourite\)/);
  assert.match(read("apps/web/audius.js"), /async function toggleFlowFavourite\(t\)/);
  assert.match(drive, /if\(mode==="starred"\)items=items\.filter\(f=>f\.starred\)/);
  assert.match(api, /if \(action === "drive\/star-file"\)/);
});

test("Music player uses icon controls and multi-colour visual treatment", () => {
  const player = read("apps/web/drive-audio.js");

  for (const mode of ["shuffle","repeat","visualiser","fullscreen","normalise"]) {
    assert.ok(player.includes('dataset.mode="' + mode + '"'), mode + " icon control missing");
  }
  assert.match(player, /addColorStop\(\.55,"#8b5cf6"\)/);
  assert.match(player, /player-favourite\[data-active=true\]/);
});

test("Music queue persists, restores paused state, and supports drag reordering", () => {
  const player = read("apps/web/drive-audio.js");
  assert.match(player, /onedock\.music\.queue\.v1/);
  assert.match(player, /function saveQueue\(\)/);
  assert.match(player, /function restoreQueue\(\)/);
  assert.match(player, /row\.draggable=true/);
  assert.match(player, /dataTransfer\.getData\("text\/plain"\)/);
  assert.match(player, /Press Play to resume/);
});

test("Music player exposes custom visualiser styles, mini-player sizes, and keyboard shortcuts", () => {
  const player = read("apps/web/drive-audio.js");
  for (const value of ["bars","mirror","wave","dots","compact","comfortable","large"]) assert.ok(player.includes(value), value);
  for (const key of ["arrowleft","arrowright","togglePlayback","shift(1)","shift(-1)","shuffle.click()"]) assert.ok(player.includes(key), key);
  assert.match(player, /audio\.preload="auto"/);
});

test("Music workspace keeps the Drive player mounted across same-origin OneDock pages", () => {
  const drive = read("apps/web/drive.js");
  assert.ok(drive.includes('const workspaceAllowed=url=>url.origin===location.origin&&!["/","/login","/register","/logout","/drive"].includes(url.pathname)'));
  assert.match(drive, /mediaWorkspace\.src=url\.href/);
  assert.match(drive, /!mediaActive\(\)/);
});

test("Floating Music player is compact, has a two-line Music link, and stays fixed above page content", () => {
  const player = read("apps/web/drive-audio.js");
  assert.match(player, /miniName=document\.createElement\("a"\)/);
  assert.match(player, /miniName\.href="\/drive\?view=music"/);
  assert.match(player, /-webkit-line-clamp:2/);
  assert.match(player, /width:min\(218px,calc\(100vw - 92px\)\)/);
  assert.ok(player.includes("#music-player.now-playing{position:fixed!important"));
  assert.ok(player.includes("#music-player-launcher{position:fixed"));
});

test("Music navigation preserves the Music view from app menus and the Drive sidebar", () => {
  const drive = read("apps/web/drive.js");

  assert.match(drive, /target\.searchParams\.get\("view"\) !== "music"/);
  assert.match(drive, /event\.stopImmediatePropagation\(\)/);
  assert.match(drive, /if \(location\.pathname === "\/drive"\) navigateDrive\(target\.href\);/);
  assert.match(drive, /else location\.assign\(target\.href\);/);
  assert.match(drive, /musicLibrary\.hidden=!musicView/);
  assert.match(drive, /openPlaylists\.hidden = !mediaView/);

  const driveHtml = read("apps/web/drive.html");
  assert.ok(driveHtml.includes('src="/drive.js?v='));
});

test("Music menu controls remain visible and clickable above mobile workspace layers", () => {
  const mobile = read("apps/web/zunko-mobile.css");
  assert.ok(mobile.includes("body.music-workspace .sidebar>.music-dedicated-nav{display:block!important"));
  assert.ok(mobile.includes("body.music-workspace .music-dedicated-nav .music-mobile-menu-toggle{position:relative!important;z-index:42!important"));
  assert.ok(mobile.includes("body.music-workspace .music-dedicated-nav .music-mobile-menu-options.is-open{position:relative!important;z-index:42!important"));
  assert.ok(mobile.includes("music-mobile-menu-options :is(button,a){position:relative;z-index:1;pointer-events:auto!important"));
});

test("Music player creates settingsBody before adding visualiser preferences", () => {
  const player = read("apps/web/drive-audio.js");
  const settingsBody = player.indexOf('const settingsBody=document.createElement("div")');
  const visualiserPreference = player.indexOf("settingsBody.append(visualStyle)");
  const miniPlayerPreference = player.indexOf("settingsBody.append(miniSize)");
  assert.ok(settingsBody >= 0, "settings container must be created");
  assert.ok(settingsBody < visualiserPreference, "settings container must exist before visualiser preference is appended");
  assert.ok(settingsBody < miniPlayerPreference, "settings container must exist before mini-player preference is appended");
});


test("Favourite updates do not resize the player feedback area", () => {
  const player = read("apps/web/drive-audio.js");
  const favouriteHandler = player.slice(player.indexOf("async function toggleFavourite"), player.indexOf('favourite.addEventListener("click"'));
  assert.doesNotMatch(favouriteHandler, /status\.textContent\s*=\s*"(?:Saving favourite|Added to Favourites|Removed from Favourites)/);
  assert.match(favouriteHandler, /favouriteBusy=true;paintFavourite\(\);try\{/);
});

test("Music workspace exits to public landing and auth pages instead of retaining its player shell", () => {
  const drive = read("apps/web/drive.js");
  assert.match(drive, /workspaceAllowed=url=>url\.origin===location\.origin&&!\["\/","\/login","\/register","\/logout","\/drive"\]/);
  assert.match(drive, /if\(!workspaceAllowed\(loadedUrl\)\)\{closeMediaWorkspace\(\);location\.assign\(loadedUrl\.href\);return;\}/);
  assert.match(drive, /closeMediaWorkspace\(\);location\.assign\(dest\.href\)/);
  assert.match(drive, /window\.scrollTo\(\{left:scrollX,top:scrollY,behavior:"instant"\}\)/);
});

test("Standard Music player is compact and exposes a visible Close button", () => {
  const player = read("apps/web/drive-audio.js");
  assert.ok(player.includes("width:min(560px,calc(100vw - 180px))"));
  assert.ok(player.includes("left:12px!important;right:auto!important"));
  assert.ok(player.includes("body #music-player:not(.now-playing) #close-player{"));
  assert.ok(player.includes('close.setAttribute("aria-label","Close music player")'));
  assert.ok(player.includes('+"<span>Close</span>"'));
});

test("Persistent Music workspace becomes interactive at DOM readiness, not full asset load", () => {
  const drive = read("apps/web/drive.js");
  assert.ok(drive.includes("visibility:hidden;pointer-events:none"));
  assert.ok(drive.includes('mediaWorkspace.style.visibility="visible"'));
  assert.ok(drive.includes('mediaWorkspace.style.pointerEvents="auto"'));
  assert.ok(drive.includes('doc.readyState==="interactive"||doc.readyState==="complete"'));
  assert.ok(drive.includes("waitForMediaWorkspaceReady(previousDoc)"));
  assert.ok(drive.includes("mediaWorkspace.addEventListener(\"load\""));
  assert.ok(drive.includes('(a.target&&a.target!=="_self")'));
  assert.ok(drive.includes("if(dest.pathname===currentUrl.pathname&&dest.search===currentUrl.search)return;"));
  assert.ok(drive.includes("queueMicrotask(()=>"));
});



test("Mobile media submenus use one app-owned toggle without an injected duplicate sidebar toggle", () => {
  const mobile = read("apps/web/zunko-mobile.js");
  const drive = read("apps/web/drive.js");
  const css = read("apps/web/workspace-unified.css");
  assert.ok(!mobile.includes("zunko-mobile-section-toggle"));
  assert.ok(drive.includes("drive-photos-menu-options"));
  assert.ok(drive.includes("drive-videos-menu-options"));
  assert.ok(drive.includes('menuToggle.addEventListener("click"'));
  assert.ok(drive.includes('videoToggle.addEventListener("click"'));
  assert.ok(css.includes(".workspace-mobile-menu-options.is-open,"));
  assert.ok(css.includes(".music-dedicated-nav>.music-mobile-menu-options.is-open{display:grid!important}"));
});

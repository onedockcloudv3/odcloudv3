import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const audio=await readFile(new URL("../apps/web/drive-audio.js",import.meta.url),"utf8");
const drive=await readFile(new URL("../apps/web/drive.js",import.meta.url),"utf8");

test("music playback automatically switches to the floating player",()=>{
 assert.match(audio,/panel\.classList\.add\("player-floating"\)/);
 assert.match(audio,/floating\.setAttribute\("aria-pressed","true"\)/);
});

test("top navigation links are not captured by the detached-player popup handler",()=>{
 assert.match(drive,/clickedLink&&!clickedLink\.closest\("\.zunko-site-header,\.zunko-bottom-nav,\.zunko-global-rail,\.od-mobile-nav"\)&&player\.hasCurrentTrack\(\)/);
});

test("music navigation detaches the player instead of layering another full page",()=>{
 assert.match(audio,/hasCurrentTrack\(\) \{return Boolean\(current\);\}/);
 assert.match(drive,/player\.hasCurrentTrack\(\)/);
 assert.match(drive,/player\.detach\(\)/);
 assert.match(drive,/if\(ok\)location\.assign\(dest\.href\)/);
});

test("detached audio window displays only the music player",()=>{
 assert.match(audio,/floating-player-window/);
 assert.match(audio,/body\.floating-player-window>\*:not\(#music-player\)/);
 assert.match(audio,/document\.body\.append\(panel\)/);
});

test("music player popup does not leave a second full-page interface beneath it",()=>{
 assert.match(audio,/min-height:100vh!important/);
 assert.match(audio,/body\.floating-player-window #music-player/);
});

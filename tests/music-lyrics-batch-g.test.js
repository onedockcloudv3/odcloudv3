import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("Music player and API no longer expose lyrics features",()=>{
 const audio=read("apps/web/drive-audio.js");
 const accounts=read("apps/api/accounts.ts");
 const routes=read("apps/api/server.ts");
 const access=read("apps/api/shared-access.ts");
 assert.doesNotMatch(audio,/musicLyrics|lyrics\.load|lyrics\.close/);
 assert.doesNotMatch(accounts,/drive\\/lyrics|drive\\/music-header|music-lyrics/);
 assert.doesNotMatch(routes,/music-lyrics\.js/);
 assert.doesNotMatch(access,/music\\.lyricsEditor|music\\.lyricsLookup|music\\.karaoke/);
});

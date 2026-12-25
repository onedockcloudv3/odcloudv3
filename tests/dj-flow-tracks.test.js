import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("DJ library loads OneDock Flow tracks alongside Drive music", () => {
  const dj = read("apps/web/dj.js");
  const html = read("apps/web/dj.html");
  const server = read("apps/api/server.ts");

  assert.match(dj, /import \{catalogue,audiusStream,flowTrackMatches\} from "\.\/audius\.js"/);
  assert.match(dj, /libraryRequest\("flow-uploads"\)/);
  assert.match(dj, /\/api\/account\/drive\/flow-listen\?/);
  assert.match(dj, /url:audiusStream\(raw\)/);
  assert.match(dj, /catalogue\(\{query:term,mode:"trending"\}\)/);
  assert.match(dj, /function normaliseFlowUpload\(track\)/);
  assert.match(dj, /function normaliseAudiusTrack\(track\)/);
  assert.match(dj, /function libraryMatches\(\)/);
  assert.match(dj, /playlist\.audius/);
  assert.match(dj, /normalisePlaylistFlowTrack/);
  assert.match(dj, /data-library-source/);
  assert.match(dj, /trackOrigin\(item\.track\)===crateFilter/);
  assert.match(html, /data-library-source="flow"/);
  assert.match(html, /data-crate-filter="flow"/);
  assert.match(html, /Search Drive and Flow/);
  assert.match(server, /"\/photos","\/dj"\]\.includes\(pathname\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Music search includes indexed embedded metadata and current-version tags", () => {
  const api = read("apps/api/drive-files.ts");
  assert.match(api, /music_track_metadata m[\s\S]*?m\.version_id=latest\.version_id/);
  assert.match(api, /to_tsvector\('simple',[\s\S]*?m\.tags->>'title'[\s\S]*?m\.tags->>'artist'[\s\S]*?m\.tags->>'album'/);
  assert.match(api, /AS audio_metadata/);
});

test("Music duplicate search is owner-scoped and checks current versions", () => {
  const api = read("apps/api/drive-files.ts");
  assert.match(api, /NOT \$8::boolean OR \(latest\.content_sha256 IS NOT NULL/);
  assert.match(api, /duplicate\.owner_id=f\.owner_id/);
  assert.match(api, /other\.deleted_at IS NULL/);
  assert.match(api, /duplicate\.id=\(SELECT v2\.id FROM file_versions v2/);
});

test("Music search and duplicate views use server-side paginated results", () => {
  const web = read("apps/web/drive.js");
  assert.match(web, /musicServerFiltered=Boolean\(musicSearch\.value\.trim\(\)\)\|\|musicMode\.value==="duplicates"/);
  assert.match(web, /duplicates:String\(musicMode\.value==="duplicates"\)/);
  assert.match(web, /musicServerFiltered\?files\.length\+" matching tracks"/);
  assert.match(web, /\.\.\.\(file\.audio_metadata\|\|\{\}\)/);
});

test("Music catalogue indexes support metadata search and duplicate hash lookups", () => {
  const migration = read("packages/database/886.sql");
  assert.match(migration, /music_track_metadata_search_idx[\s\S]*?USING GIN/);
  assert.match(migration, /file_versions_owner_content_hash_idx[\s\S]*?content_sha256/);
  assert.match(migration, /files_music_active_owner_id_idx/);
});

test("Music maintenance processes bounded batches without changing playback", () => {
  const worker = read("apps/api/music-admin.ts");
  assert.match(worker, /ORDER BY f\.id LIMIT 5/);
  const player = read("apps/web/drive-audio.js");
  assert.ok(player.includes("playPlaylist(items, options={})"));
});

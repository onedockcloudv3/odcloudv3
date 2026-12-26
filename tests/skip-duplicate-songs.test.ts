import test from "node:test";
import assert from "node:assert/strict";
import {songIdentity, songMatch, isAudioFileName, findSongDuplicate, skipDuplicateSongUpload, duplicateReason} from "../apps/api/song-duplicates.ts";
import {publishFlow} from "../apps/api/drive-files.ts";
import {randomUUID} from "node:crypto";

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);

test("audio names are detected and other Drive files are not", () => {
  assert.equal(isAudioFileName("Song.MP3"), true);
  assert.equal(isAudioFileName("track.flac"), true);
  assert.equal(isAudioFileName("notes.pdf"), false);
  assert.equal(isAudioFileName("photo.jpg"), false);
  assert.equal(isAudioFileName(undefined), false);
});

test("duplicates match content hash, then title and artist, then filename and size", () => {
  const incoming = songIdentity("copy.mp3", 100, hashA, {}, {title: "Blue", artist: "Ada"});
  assert.equal(songMatch(incoming, songIdentity("original.mp3", 999, hashA, {title: "Other", artist: "Band"})), "content");
  assert.equal(songMatch(incoming, songIdentity("other.flac", 50, hashB, {title: "Blue", artist: "Ada"})), "title_artist");
  assert.equal(songMatch(songIdentity("Song.mp3", 40, null), songIdentity("song.mp3", 40, hashB)), "filename");
  assert.equal(songMatch(songIdentity("Song.mp3", 40, hashA), songIdentity("Song.mp3", 40, hashB)), null);
  assert.equal(songMatch(songIdentity("one.mp3", 10, hashA, {}, {title: "Intro", artist: ""}), songIdentity("two.mp3", 11, hashB, {title: "Intro", artist: ""})), null);
});

test("lookup prefers Flow, ignores trash via SQL, and returns the owner's existing file", async () => {
  const owner = randomUUID();
  const other = randomUUID();
  const fileId = randomUUID();
  const version = randomUUID();
  const calls: string[] = [];
  const db = {
    async query(sql: string, args?: unknown[]) {
      calls.push(sql);
      if (sql.includes("FROM flow_uploads")) {
        return {rows: [{version_id: version, file_id: fileId, owner_id: other, name: "Blue.mp3", folder_id: null, title: "Blue", artist: "Ada", content_sha256: hashA, bytes: "100"}]};
      }
      return {rows: [{id: fileId, name: "Blue.mp3", folder_id: null, version_id: version, content_sha256: hashA, bytes: "100", tags: {title: "Blue", artist: "Ada"}}]};
    },
  };
  const found = await findSongDuplicate(db as never, owner, songIdentity("renamed.mp3", 100, hashA));
  assert.equal(found?.duplicateOf, "flow");
  assert.equal(found?.matchedBy, "content");
  assert.equal(found?.file, undefined);
  assert.match(found?.reason ?? "", /already in Flow/);
  assert.equal(calls.some(sql => sql.includes("deleted_at IS NULL")), true);

  const mine = await findSongDuplicate({
    async query(sql: string) {
      if (sql.includes("FROM flow_uploads")) return {rows: []};
      return {rows: [{id: fileId, name: "Blue.mp3", folder_id: null, version_id: version, content_sha256: hashA, bytes: "100", tags: null}]};
    },
  } as never, owner, songIdentity("Blue.mp3", 100, hashA));
  assert.equal(mine?.duplicateOf, "my_music");
  assert.equal(mine?.file?.id, fileId);
  assert.equal(mine?.reason, duplicateReason("my_music", "Blue.mp3"));
});

test("non-audio uploads, replacements, and upload-id retries are not skipped", async () => {
  const owner = randomUUID();
  const db = {async query() { return {rowCount: 0, rows: []}; }};
  assert.equal(await skipDuplicateSongUpload(db as never, owner, {id: randomUUID(), name: "notes.pdf", size: 10}, {contentSha256: hashA}), null);
  assert.equal(await skipDuplicateSongUpload(db as never, owner, {id: randomUUID(), name: "song.mp3", size: 10, replace: randomUUID()}, {contentSha256: hashA}), null);
  const retryDb = {async query(sql: string) { if (sql.includes("FROM files WHERE owner_id")) return {rowCount: 1, rows: [{}]}; return {rowCount: 0, rows: []}; }};
  assert.equal(await skipDuplicateSongUpload(retryDb as never, owner, {id: randomUUID(), name: "song.mp3", size: 10}, {contentSha256: hashA}), null);
});

test("publishing a song already in Flow is skipped without inserting another Flow row", async () => {
  const owner = randomUUID(), id = randomUUID(), version = randomUUID(), existing = randomUUID();
  const inserts: string[] = [];
  const db = {
    async query(sql: string) {
      if (sql.includes("INSERT INTO flow_uploads")) { inserts.push(sql); return {rows: [], rowCount: 1}; }
      if (sql.includes("FROM flow_uploads")) return {rows: [{version_id: existing, file_id: randomUUID(), owner_id: owner, name: "Blue.mp3", folder_id: null, title: "Blue", artist: "Ada", content_sha256: hashA, bytes: "100"}]};
      if (sql.includes("content_sha256")) return {rows: [{content_sha256: hashA, bytes: "100"}]};
      return {rows: [{name: "Blue.mp3", object_key: "k", bytes: "100"}]};
    },
  };
  const result = await publishFlow(db as never, owner, {id, version, artist: "Ada"}, {mediaUrl: async () => { throw Error("offline"); }} as never);
  assert.equal((result as {skipped?: boolean})?.skipped, true);
  assert.equal((result as {duplicateOf?: string})?.duplicateOf, "flow");
  assert.equal(inserts.length, 0);
});

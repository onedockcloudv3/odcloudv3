import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  classifyFlowSelection,
  flowAudioFiles,
  flowFailureReason,
  flowNotUploadedSummary,
  flowSelectionIssue,
  flowSkipReason,
} from "../apps/web/flow-upload.js";

test("folder selection keeps supported songs and records why every other file is not uploaded", () => {
  const files = [
    {name:"01 Song.mp3", size:1200, webkitRelativePath:"Album/01 Song.mp3"},
    {name:"cover.jpg", size:800, webkitRelativePath:"Album/cover.jpg"},
    {name:"notes.txt", size:20, webkitRelativePath:"Album/notes.txt"},
    {name:"lyrics.lrc", size:40, webkitRelativePath:"Album/lyrics.lrc"},
    {name:".DS_Store", size:12, webkitRelativePath:"Album/.DS_Store"},
    {name:"empty.flac", size:0, webkitRelativePath:"Album/empty.flac"},
    {name:"clip.mp4", size:900, webkitRelativePath:"Album/clip.mp4"},
    {name:"README", size:10, webkitRelativePath:"Album/README"},
    {name:"02 Song.flac", size:2200, webkitRelativePath:"Album/02 Song.flac"},
  ];
  const {accepted, rejected} = classifyFlowSelection(files);
  assert.deepEqual(accepted.map(file => file.name), ["01 Song.mp3", "02 Song.flac"]);
  assert.deepEqual(flowAudioFiles(files).map(file => file.name), ["01 Song.mp3", "02 Song.flac"]);
  assert.deepEqual(rejected, [
    {name:"Album/cover.jpg", category:"Unsupported file type", reason:"Unsupported file type (.jpg)"},
    {name:"Album/notes.txt", category:"Unsupported file type", reason:"Unsupported file type (.txt)"},
    {name:"Album/lyrics.lrc", category:"Unsupported file type", reason:"Unsupported file type (.lrc)"},
    {name:"Album/.DS_Store", category:"Unsupported file type", reason:"Unsupported file type (.ds_store)"},
    {name:"Album/empty.flac", category:"Empty file", reason:"Empty file"},
    {name:"Album/clip.mp4", category:"Unsupported file type", reason:"Unsupported file type (.mp4)"},
    {name:"Album/README", category:"Unsupported file type", reason:"Unsupported file type (no extension)"},
  ]);
  assert.equal(flowSelectionIssue({name:"song.wav", size:4}), null);
});

test("duplicate skips are labelled as Flow or My Music", () => {
  assert.deepEqual(flowSkipReason({duplicateOf:"flow", reason:"Skipped: this song is already in Flow (Blue)."}), {
    category:"Duplicate in Flow",
    reason:"Duplicate in Flow (Blue)",
  });
  assert.deepEqual(flowSkipReason({duplicateOf:"my_music", reason:"Skipped: this song is already in My Music (Blue.mp3)."}), {
    category:"Duplicate in My Music",
    reason:"Duplicate in My Music (Blue.mp3)",
  });
  assert.equal(flowSkipReason({reason:"Skipped: this song is already in Flow."}).reason, "Duplicate in Flow");
});

test("upload and publish failures get a clear reason", () => {
  assert.deepEqual(flowFailureReason({status:429, message:"Too many attempts. Try again later."}, false), {
    category:"Rate limited",
    reason:"Rate limited — retry shortly",
  });
  assert.deepEqual(flowFailureReason({status:413, message:"Files may be up to 1 GB."}, false), {
    category:"File too large",
    reason:"File too large (files may be up to 1 GB)",
  });
  assert.deepEqual(flowFailureReason({message:"Network error. Try uploading this file again."}, false), {
    category:"Upload error",
    reason:"Upload error: Network error. Try uploading this file again.",
  });
  assert.deepEqual(flowFailureReason({status:503, message:"Retry"}, true), {
    category:"Publish error",
    reason:"Publish error: Retry",
  });
});

test("summary counts published files and groups why the rest were not uploaded", () => {
  const items = [
    {category:"Unsupported file type"},
    {category:"Unsupported file type"},
    {category:"Empty file"},
    {category:"Duplicate in Flow"},
  ];
  assert.equal(
    flowNotUploadedSummary({published:2, total:6, items:items.slice(0,3), phase:"selected"}),
    "2 songs selected from 6 files. 3 not uploaded: 2 Unsupported file type, 1 Empty file.",
  );
  assert.equal(
    flowNotUploadedSummary({published:31, total:110, items:[
      ...Array.from({length:70}, () => ({category:"Unsupported file type"})),
      ...Array.from({length:9}, () => ({category:"Duplicate in Flow"})),
    ]}),
    "Published 31 of 110 files. 79 not uploaded: 70 Unsupported file type, 9 Duplicate in Flow.",
  );
});

test("admin Flow upload UI lists every file that was not uploaded", () => {
  const admin = readFileSync(new URL("../apps/web/admin.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../apps/web/admin.html", import.meta.url), "utf8");
  assert.match(html, /id="flow-results"/);
  assert.match(html, /id="flow-results-list"/);
  assert.match(admin, /classifyFlowSelection/);
  assert.match(admin, /renderNotUploaded/);
  assert.match(admin, /flowSkipReason/);
  assert.match(admin, /flowFailureReason/);
  assert.doesNotMatch(admin, /Skipped "\+skipped\+" unsupported or empty files/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {audioTypes, videoTypes, imageTypes, mediaExtensions} from "../apps/api/drive-media-types.ts";

test("Photos media allowlist contains common image formats only", () => {
  for (const extension of ["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp", "tif", "tiff", "heic", "heif"]) {
    assert.ok(imageTypes.has(extension), extension + " should be listed as an image");
  }
  for (const extension of ["mp4", "mov", "webm", "mp3"]) {
    assert.equal(imageTypes.has(extension), false, extension + " must not enter the Photos image filter");
  }
});

test("Videos media allowlist includes QuickTime and browser video formats", () => {
  assert.equal(videoTypes.get("mov"), "video/quicktime");
  for (const extension of ["mp4", "m4v", "mov", "webm", "ogv"]) {
    assert.ok(videoTypes.has(extension), extension + " should be playable video");
  }
  assert.equal(videoTypes.has("jpg"), false);
  assert.equal(videoTypes.has("mp3"), false);
});

test("media extension query arrays are derived from the same MIME allowlists", () => {
  assert.deepEqual(mediaExtensions.map(items => [...items]), [
    [...audioTypes.keys()],
    [...videoTypes.keys()],
    [...imageTypes.keys()],
  ]);
});

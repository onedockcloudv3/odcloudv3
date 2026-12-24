import assert from "node:assert/strict";
import {test} from "node:test";
import {runUploadBatch} from "../apps/web/drive-uploads.js";

test("one failed file does not stop the batch, and retry keeps its original upload ID and destination", async () => {
  const files = ["one.txt", "two.txt", "three.txt"].map((name, index) => ({
    file: new File([name], name),
    id: "upload-" + index,
    destination: "original-folder",
    status: "queued",
    error: "",
  }));
  const attempts = [];
  const events = [];
  const upload = async (file, id, destination) => {
    assert.equal(destination, "original-folder");
    attempts.push(id);
    if (file.name === "two.txt" && attempts.filter(attempt => attempt === id).length === 1) {
      throw new Error("Temporary failure.");
    }
  };
  const observe = (entry) => events.push(entry.status);
  assert.deepEqual(await runUploadBatch(files, upload, observe), {uploaded: 2, failed: 1, removed: 0});
  assert.deepEqual(events, ["uploading", "uploaded", "uploading", "failed", "uploading", "uploaded"]);
  assert.equal(files[1].file.name, "two.txt");
  assert.equal(files[1].error, "Temporary failure.");
  assert.equal(files[0].file, null);
  assert.deepEqual(await runUploadBatch([files[1]], upload, observe), {uploaded: 1, failed: 0, removed: 0});
  assert.deepEqual(attempts, ["upload-0", "upload-1", "upload-2", "upload-1"]);
  assert.equal(files[1].file, null);
});

test("large batches keep exactly one upload in flight", async () => {
  const files = Array.from({length: 12}, (_, index) => ({file: {index}, id: String(index)}));
  let active = 0;
  let peak = 0;
  const started = [];
  const result = await runUploadBatch(files, async file => {
    started.push(file.index);
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
  }, () => {});
  assert.equal(peak, 1);
  assert.deepEqual(started, files.map((_, index) => index));
  assert.deepEqual(result, {uploaded: 12, failed: 0, removed: 0});
});

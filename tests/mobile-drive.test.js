import test from "node:test";
import assert from "node:assert/strict";

test("Drive and Music can import their shared playlist and preview modules without loading PDF.js", async () => {
  const flow = await import("../apps/web/audius.js");
  const preview = await import("../apps/web/drive-preview.js");
  assert.equal(typeof flow.renderAudius, "function");
  assert.equal(typeof preview.filePreview, "function");
});

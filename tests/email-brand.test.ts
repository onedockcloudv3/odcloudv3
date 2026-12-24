import test from "node:test";
import assert from "node:assert/strict";
import {oneDockSender} from "../apps/api/email.ts";

test("outgoing mail always uses the OneDock sender display name",()=>{
  assert.equal(oneDockSender("Zunko <notifications@onedock.cloud>"),"OneDock <notifications@onedock.cloud>");
  assert.equal(oneDockSender("notifications@onedock.cloud"),"OneDock <notifications@onedock.cloud>");
  assert.equal(oneDockSender('"Old Zunko" <notifications@onedock.cloud>'),"OneDock <notifications@onedock.cloud>");
  assert.equal(oneDockSender("OneDock <notifications@onedock.cloud>"),"OneDock <notifications@onedock.cloud>");
});

test("outgoing email modules apply the shared OneDock sender formatter",async()=>{
  const fs=await import("node:fs/promises");
  for(const path of ["account-config.ts","business.ts","announcements.ts","trials.ts","gifts.ts","server.ts"]){
    const source=await fs.readFile(new URL("../apps/api/"+path,import.meta.url),"utf8");
    assert.match(source,/oneDockSender\(/,path+" should format the sender name");
  }
});

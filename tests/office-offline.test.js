import test from "node:test";
import assert from "node:assert/strict";
import {setOfflineScope,offlineScope,offlineDocuments,pinDocument} from "../apps/web/office-offline.js";
test("offline vault rejects missing account and shared documents",async()=>{setOfflineScope(null);assert.deepEqual(await offlineDocuments(),[]);setOfflineScope("12345678-1234-1234-1234-123456789abc");assert.equal(offlineScope(),"12345678-1234-1234-1234-123456789abc");await assert.rejects(pinDocument({access_role:"editor",owner_id:offlineScope()}),/own documents/);setOfflineScope(null);});

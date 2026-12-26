import {test} from "node:test";import assert from "node:assert/strict";import {orderedParts} from "../packages/storage/index.ts";
test("multipart sequence is sorted",()=>assert.deepEqual(orderedParts([{partNumber:2,etag:"b"},{partNumber:1,etag:"a"}]).map(p=>p.partNumber),[1,2]));
test("multipart gaps and duplicates rejected",()=>{assert.throws(()=>orderedParts([{partNumber:2,etag:"b"}]));assert.throws(()=>orderedParts([{partNumber:1,etag:"a"},{partNumber:1,etag:"b"}]));assert.throws(()=>orderedParts([]));});

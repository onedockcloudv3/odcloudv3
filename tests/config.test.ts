import {test} from "node:test";import assert from "node:assert/strict";import {required,storageConfig} from "../packages/config/index.ts";
test("missing configuration fails closed",()=>assert.throws(()=>required({},"SECRET")));
test("storage requires credentials",()=>assert.throws(()=>storageConfig({R2_ENDPOINT:"https://example.com"})));

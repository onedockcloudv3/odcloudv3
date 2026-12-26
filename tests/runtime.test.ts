import {test} from "node:test";import assert from "node:assert/strict";import {runtimeConfig,storageConfig} from "../packages/config/index.ts";
test("port validation",()=>{assert.equal(runtimeConfig({}).port,3000);assert.throws(()=>runtimeConfig({PORT:"-1"}));});
test("storage rejects insecure endpoints",()=>assert.throws(()=>storageConfig({R2_ENDPOINT:"http://example.com",R2_ACCESS_KEY_ID:"x",R2_SECRET_ACCESS_KEY:"y",R2_BUCKET_NAME:"z"})));

import {test} from "node:test";import assert from "node:assert/strict";import {brand} from "../packages/shared/brand.ts";
test("brand preserves all twelve products",()=>{assert.equal(brand.products.length,12);assert.equal(new Set(brand.products).size,12);assert.equal(brand.tagline,"Your World. Stored.");});

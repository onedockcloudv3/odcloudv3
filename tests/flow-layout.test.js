import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const source=await readFile(new URL("../apps/web/audius.js",import.meta.url),"utf8");

test("OneDock Flow grid uses responsive cards with contained track actions",()=>{
 assert.ok(source.includes("grid-template-columns:repeat(auto-fill,minmax(min(100%,170px),1fr))"));
 assert.ok(source.includes(".flow-track{display:flex;flex-direction:column"));
 assert.ok(source.includes(".flow-track .flow-actions{display:flex;align-items:center;flex-wrap:wrap"));
 assert.ok(source.includes("overflow:hidden;white-space:nowrap;text-indent:-9999px"));
 assert.ok(source.includes('setAttribute("aria-label","Artist profile")'));
 assert.ok(source.includes('setAttribute("aria-label","Related tracks")'));
});

test("OneDock Flow grid reserves space below the last row for the fixed music player",()=>{
 assert.ok(source.includes("padding-bottom:190px"));
});

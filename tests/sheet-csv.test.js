import {test} from "node:test";
import assert from "node:assert/strict";
import {parseCSV,encodeCSV} from "../apps/web/sheet-csv.js";
test("quoted commas, newlines and escaped quotes",()=>assert.deepEqual(parseCSV('a,"b,c"\r\n"x\ny","a""b"'),[["a","b,c"],["x\ny",'a"b']]));
test("reject malformed CSV",()=>assert.throws(()=>parseCSV('"unclosed')));
test("safe export",()=>assert.deepEqual(parseCSV(encodeCSV([["=1+1","-2","a,b"]])),[["'=1+1","-2","a,b"]]));

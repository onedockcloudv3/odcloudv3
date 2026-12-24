import test from "node:test";import assert from "node:assert/strict";import {mergeOfficeValue} from "../apps/api/office.ts";
test("disjoint object edits merge",()=>assert.deepEqual({...mergeOfficeValue({a:1,b:2},{a:3,b:2},{a:1,b:4}) as object},{a:3,b:4}));
test("overlapping edits reject",()=>assert.throws(()=>mergeOfficeValue({a:1},{a:2},{a:3}),/Overlapping/));
test("text and arrays are atomic",()=>assert.throws(()=>mergeOfficeValue(["a"],["b"],["c"]),/Overlapping/));

test("independent cells in same worksheet merge",()=>{const base=[{name:"Sheet1",cells:{A1:"1",B1:"2"}}];const local=[{name:"Sheet1",cells:{A1:"3",B1:"2"}}];const remote=[{name:"Sheet1",cells:{A1:"1",B1:"4"}}];assert.deepEqual(JSON.parse(JSON.stringify(mergeOfficeValue(base,local,remote))),[{name:"Sheet1",cells:{A1:"3",B1:"4"}}]);});
test("reordered object keys do not conflict",()=>assert.deepEqual(mergeOfficeValue({a:1,b:2},{b:2,a:1},{a:3,b:2}),{a:3,b:2}));

test("concurrent edits to different spreadsheet cells merge",()=>{
 const base={sheets:[{name:"Sheet 1",cells:{A1:"Original",B1:"Original"}}]};
 const local={sheets:[{name:"Sheet 1",cells:{A1:"Alice",B1:"Original"}}]};
 const remote={sheets:[{name:"Sheet 1",cells:{A1:"Original",B1:"Bob"}}]};
 assert.deepEqual(mergeOfficeValue(base,local,remote),{sheets:[{name:"Sheet 1",cells:{A1:"Alice",B1:"Bob"}}]});
});
test("concurrent edits to the same cell are rejected rather than overwritten",()=>{
 const base={sheets:[{name:"Sheet 1",cells:{A1:"Original"}}]};
 const local={sheets:[{name:"Sheet 1",cells:{A1:"Alice"}}]};
 const remote={sheets:[{name:"Sheet 1",cells:{A1:"Bob"}}]};
 assert.throws(()=>mergeOfficeValue(base,local,remote),/Overlapping edits detected/);
});
test("deleting a property while another editor changes it is rejected",()=>{
 assert.throws(()=>mergeOfficeValue({cells:{A1:"x"}},{cells:{}},{cells:{A1:"y"}}),/Overlapping edits detected/);
});

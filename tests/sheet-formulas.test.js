import test from "node:test";import assert from "node:assert/strict";import {calculate} from "../apps/web/sheet-formulas.js";test("arithmetic and ranges",()=>{assert.equal(calculate({A1:"2",A2:"3",B1:"=SUM(A1:A2)*2"},"B1"),10);});test("cycles and division",()=>{assert.throws(()=>calculate({A1:"=A1"},"A1"),/CYCLE/);assert.throws(()=>calculate({A1:"=1/0"},"A1"),/DIV/);});
test("numeric comparisons and logical functions",()=>{assert.equal(calculate({A1:"=IF(3>=2,10,20)"},"A1"),10);assert.equal(calculate({A1:"=AND(1,0)"},"A1"),0);});

 test("additional statistical formulas",()=>{assert.equal(calculate({A1:"1",A2:"3",A3:"5",B1:"=MEDIAN(A1:A3)"},"B1"),3);assert.equal(calculate({A1:"=POWER(2,3)"},"A1"),8);assert.equal(calculate({A1:"=STDEV(1,3,5)"},"A1"),2);});

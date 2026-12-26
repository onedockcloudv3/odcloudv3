import test from "node:test";
import assert from "node:assert/strict";
import {businessMaxSeats,businessMinSeats,validBusinessSeats} from "../apps/api/business.ts";

test("Business seat validation accepts supported integer quantities",()=>{
  assert.equal(validBusinessSeats(businessMinSeats),true);
  assert.equal(validBusinessSeats(businessMaxSeats),true);
  assert.equal(validBusinessSeats(12),true);
});
test("Business seat validation rejects out-of-range and fractional quantities",()=>{
  for(const value of [0,1,businessMinSeats-1,businessMaxSeats+1,2.5,NaN,Infinity,"5",null])assert.equal(validBusinessSeats(value),false);
});

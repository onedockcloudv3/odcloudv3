import test from "node:test";
import assert from "node:assert/strict";
import {validateBusinessSeatPrice,businessSeatAmount} from "../apps/api/business.ts";
test("business seat checkout validates the approved monthly USD amount",()=>{
 assert.equal(businessSeatAmount,999);
 const p={active:true,currency:"usd",unit_amount:999,recurring:{interval:"month",interval_count:1}};
 assert.equal(validateBusinessSeatPrice(p),true);
 for(const wrong of [{...p,active:false},{...p,currency:"gbp"},{...p,unit_amount:1000},{...p,recurring:{interval:"year",interval_count:1}},{...p,recurring:{interval:"month",interval_count:2}}])assert.equal(validateBusinessSeatPrice(wrong),false);
});

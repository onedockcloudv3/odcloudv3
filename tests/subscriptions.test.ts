import {test} from "node:test";
import assert from "node:assert/strict";
import {resolveSubscriptions} from "../apps/api/subscriptions.ts";
test("empty subscriptions default to free",()=>{const s=resolveSubscriptions([]);assert.equal(s.storagePlan,"free");assert.equal(s.officePremium,false);assert.equal(s.photosPremium,false);});
test("highest active storage tier wins and existing grace period is preserved",()=>{const s=resolveSubscriptions([{service:"drive",plan:"plus",status:"active",source:"stripe"},{service:"drive",plan:"premium",status:"past_due",source:"stripe"},{service:"drive",plan:"ultimate",status:"canceled",source:"stripe"}]);assert.equal(s.storagePlan,"premium");});
test("application subscriptions remain independent",()=>{const s=resolveSubscriptions([{service:"office",plan:"premium",status:"trialing",source:"stripe"},{service:"photos",plan:"premium",status:"canceled",source:"stripe"}]);assert.equal(s.officePremium,true);assert.equal(s.photosPremium,false);assert.equal(s.storagePlan,"free");});

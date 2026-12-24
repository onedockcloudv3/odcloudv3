import assert from "node:assert/strict";
import {test} from "node:test";
import {newDeletionToken,deletionTokenHash,isDeletionToken} from "../apps/api/account-deletion.ts";

test("deletion cancellation tokens are cryptographically random and URL safe",()=>{
 const first=newDeletionToken(),second=newDeletionToken();
 assert.equal(first.length,43);
 assert.equal(second.length,43);
 assert.equal(isDeletionToken(first),true);
 assert.equal(isDeletionToken(second),true);
 assert.notEqual(first,second);
 assert.notEqual(deletionTokenHash(first),first);
 assert.equal(deletionTokenHash(first),deletionTokenHash(first));
 assert.notEqual(deletionTokenHash(first),deletionTokenHash(second));
});

test("deletion token validation rejects malformed, truncated and non-string input",()=>{
 for(const value of ["", "x".repeat(42), "x".repeat(44), "x".repeat(42)+"!", null, undefined, 42, {}, "x".repeat(43)+"="]){
  assert.equal(isDeletionToken(value),false);
 }
});

test("deletion tokens contain 256 bits of URL-safe random material",()=>{
 const tokens=new Set(Array.from({length:1000},()=>newDeletionToken()));
 assert.equal(tokens.size,1000);
 for(const value of tokens)assert.match(value,/^[A-Za-z0-9_-]{43}$/);
});

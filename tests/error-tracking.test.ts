import test from "node:test";
import assert from "node:assert/strict";
import {captureException,sentryEnabled} from "../apps/api/error-tracking.ts";

test("error tracking stays disabled when no Sentry DSN is configured",()=>{
  const previous=process.env.SENTRY_DSN;
  delete process.env.SENTRY_DSN;
  try {
    assert.equal(sentryEnabled(),false);
    assert.doesNotThrow(()=>captureException(new Error("safe test")));
  } finally {
    if(previous===undefined)delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN=previous;
  }
});

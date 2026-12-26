import test from "node:test";
import assert from "node:assert/strict";
import type {Pool} from "pg";
import {officeAdmin,officeRead} from "../apps/api/office.ts";

function fixture() {
  const users = new Map([["admin","Admin@example.test"],["member","member@example.test"]]);
  const plans = new Map<string,string>();
  const audits: unknown[][] = [];
  const calls: string[] = [];
  let stripe = false;
  const db = {async query(sql:string, args:unknown[] = []) {
    calls.push(sql);
    if(sql.startsWith("SELECT email FROM users")) {
      const email=users.get(String(args[0]));
      return {rows:email?[{email}]:[]};
    }
    if(sql.startsWith("SELECT u.id,u.email")) return {rows:[...plans].map(([id,plan_id])=>({id,plan_id}))};
    if(sql.startsWith("SELECT id FROM users")) {
      const target=[...users].find(([,email])=>email.toLowerCase()===args[0]);
      return {rows:target?[{id:target[0]}]:[]};
    }
    if(sql.startsWith("WITH changed AS (INSERT INTO office_subscriptions")) {
      if(stripe) return {rowCount:0,rows:[]};
      plans.set(String(args[0]),String(args[1]));
      audits.push(args.slice(2));
      return {rowCount:1,rows:[]};
    }
    if(sql.startsWith("SELECT count(*) FILTER")) return {rows:[{standard:2,premium:0}]};
    if(sql.startsWith("SELECT a.created_at")) return {rows:[]};
    if(sql.startsWith("SELECT 1 FROM office_subscriptions")) return {rows:plans.get(String(args[0]))==="premium"?[{}]:[]};
    if(sql.startsWith("SELECT plan_id,status FROM office_subscriptions")) return {rows:plans.has(String(args[0]))?[{plan_id:plans.get(String(args[0])),status:"active"}]:[]};
    if(sql.includes("central_bundle_subscriptions")||sql.includes("account_feature_overrides")) return {rows:[]};
    throw new Error("Unexpected query: "+sql);
  }} as unknown as Pool;
  return {db,plans,audits,calls,setStripe:()=>{stripe=true;}};
}

test("Office administrator and subscription permissions",async t=>{
  const previous=process.env.OFFICE_ADMIN_EMAILS;
  try {
    process.env.OFFICE_ADMIN_EMAILS=" other@example.test, ADMIN@example.test ";
    await t.test("allow configured administrator and reject unknown or ordinary accounts",async()=>{
      const {db}=fixture();
      assert.deepEqual(await officeAdmin(db,"admin"),{subscriptions:[],hasMore:false,totals:{standard:2,premium:0},history:[],billing:{standard:2,premium:0,estimatedMonthlyPence:0}});
      for(const actor of ["member","missing"]) await assert.rejects(officeAdmin(db,actor),/administrator access required/);
    });
    await t.test("empty allowlist denies even existing administrator",async()=>{
      const {db}=fixture();
      delete process.env.OFFICE_ADMIN_EMAILS;
      try {await assert.rejects(officeAdmin(db,"admin"),/administrator access required/);}
      finally {process.env.OFFICE_ADMIN_EMAILS="admin@example.test";}
    });
    await t.test("upgrade and downgrade update entitlements and audit history",async()=>{
      const {db,plans,audits}=fixture();
      const q=new URLSearchParams();
      assert.equal((await officeRead(db,"member","entitlements",q) as {tier:string}).tier,"standard");
      for(const plan of ["premium","standard"]) {
        assert.deepEqual(await officeAdmin(db,"admin",{email:" MEMBER@example.test ",plan}),{ok:true});
        assert.equal(plans.get("member"),plan);
        assert.equal((await officeRead(db,"member","entitlements",q) as {tier:string}).tier,plan);
      }
      assert.deepEqual(audits,[["admin","office.plan:member:premium"],["admin","office.plan:member:standard"]]);
    });
    await t.test("unauthorised changes cannot write subscriptions or audits",async()=>{
      const {db,plans,audits,calls}=fixture();
      for(const plan of ["premium","standard"]) {
        await assert.rejects(officeAdmin(db,"member",{email:"member@example.test",plan}),/administrator access required/);
      }
      assert.equal(plans.size,0);
      assert.equal(audits.length,0);
      assert.ok(calls.every(sql=>sql.startsWith("SELECT email FROM users")));
    });
    await t.test("invalid plans, missing accounts and Stripe subscriptions cannot be modified",async()=>{
      const {db,plans,audits,setStripe}=fixture();
      await assert.rejects(officeAdmin(db,"admin",{email:"member@example.test",plan:"invalid"}),/valid plan/);
      await assert.rejects(officeAdmin(db,"admin",{email:"missing@example.test",plan:"premium"}),/Account not found/);
      setStripe();
      await assert.rejects(officeAdmin(db,"admin",{email:"member@example.test",plan:"standard"}),/through billing/);
      assert.equal(plans.size,0);
      assert.equal(audits.length,0);
    });
  } finally {
    if(previous===undefined) delete process.env.OFFICE_ADMIN_EMAILS;
    else process.env.OFFICE_ADMIN_EMAILS=previous;
  }
});

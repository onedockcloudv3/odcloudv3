import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {enforceAccount,future,editPolicy} from "../apps/api/account-controls.ts";
import {saveMatrix} from "../apps/api/feature-matrix.ts";
import {configuredAccess} from "../apps/api/shared-access.ts";

test("read-only accounts can read and secure their account while application blocks also apply to reads",()=>{
  const policy={admin_read_only:true,admin_require_totp:false,enrolled:false,admin_blocked_apps:["music"]};
  assert.doesNotThrow(()=>enforceAccount(policy,"drive/files","GET",["drive"]));
  assert.doesNotThrow(()=>enforceAccount(policy,"change-password","POST",[]));
  assert.throws(()=>enforceAccount(policy,"drive/upload","POST",["drive"]),/read-only/);
  assert.throws(()=>enforceAccount(policy,"drive/files","GET",["drive","music"]),/suspended/);
  policy.admin_require_totp=true;
  assert.throws(()=>enforceAccount(policy,"dashboard","GET",[]),/authenticator/);
  assert.doesNotThrow(()=>enforceAccount(policy,"totp/confirm","POST",[]));
  policy.enrolled=true;
  assert.throws(()=>enforceAccount(policy,"totp/disable","POST",[]),/authenticator/);
});

test("expired dates, stale security settings and invalid apps are rejected",async()=>{
  assert.throws(()=>future("2001-01-01"),/future/);
  assert.throws(()=>future("invalid"),/future/);
  assert.equal(future(null),null);
  const db={query:async()=>({rowCount:0})} as unknown as PoolClient;
  const policy={readOnly:false,requireTotp:false,blocked:["admin"],revision:0};
  await assert.rejects(editPolicy(db,"owner",policy),/Invalid/);
  await assert.rejects(editPolicy(db,"owner",{...policy,blocked:[]}),/changed/);
});

test("matrix rejects stale tiers, unmetered operations, invalid limits and duplicate cells",async()=>{
  const db={query:async()=>({rows:[{plan_key:"free",revision:3,service:"drive"}]})} as unknown as PoolClient;
  const cell={tier:"free",revision:3,feature:"drive.download",mode:"limited",limit:5};
  for(const change of [{limit:0},{limit:2.2},{tier:"unknown"},{mode:"bogus"},{feature:"backup.devices"}]){
    await assert.rejects(saveMatrix(db,[{...cell,...change}],"actor"),/valid tiers/);
  }
  await assert.rejects(saveMatrix(db,[{...cell,revision:2}],"actor"),/changed/);
  await assert.rejects(saveMatrix(db,[cell,cell],"actor"),/valid tiers/);
});

test("site block overrides account grants, then individual preferences override bundle allowances",async()=>{
  const config={allowed:null as boolean|null,key:null as string|null,rules:[
    {plan_key:"premium",allowed:false,monthly_limit:null},
    {plan_key:"ultimate",allowed:true,monthly_limit:"25"}
  ]};
  const db={query:async(sql:string)=>({rows:sql.includes("account_feature_overrides")?[config]:config.rules})} as unknown as PoolClient;
  const read=()=>configuredAccess(db,"owner","drive.upload");
  assert.equal((await read()).limit,25);
  config.allowed=false;
  assert.equal((await read()).allowed,false);
  config.allowed=true;
  assert.equal((await read()).limit,null);
  config.key="access:drive.upload:disabled";
  assert.equal((await read()).allowed,false);
});

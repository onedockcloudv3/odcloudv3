import assert from "node:assert/strict";
import test from "node:test";
import type {Pool,PoolClient} from "pg";
import {authorize,permissionsFor,assignPermissions} from "../apps/api/permissions.ts";
import {validateAnnouncement,markAnnouncement} from "../apps/api/announcements.ts";
import {adminReports} from "../apps/api/admin-reports.ts";
import {restoreVersion} from "../apps/api/config-history.ts";

const user={id:"test",email:"delegated@example.invalid",verified_at:new Date()};
test("delegated roles combine scopes, deny unknown actions, and fail closed for suspended accounts",async()=>{
  const grant=permissionsFor(user,["reports","communications"]);
  authorize(grant,"analytics");
  authorize(grant,"announce",true);
  for(const key of ["permissions","history","account","unknown"])assert.throws(()=>authorize(grant,key),/permission/);
  for(const key of ["account-reset","restore-version","service","permissions","matrix","presentation"])assert.throws(()=>authorize(grant,key,true),/permission/);
  for(const account of [{...user,verified_at:null},{...user,suspended_at:new Date()}])
    assert.throws(()=>authorize(permissionsFor(account,["reports"]),"analytics"),/permission/);
  await assert.rejects(assignPermissions({} as PoolClient,user,{}),/owner/);
});
test("announcement validation limits audiences and links and checks scheduled expiry",()=>{
  const valid={audience:"all",message:"Scheduled update",title:"News",link:"/home",banner:true,sendEmail:false};
  assert.equal(validateAnnouncement(valid).sendEmail,false);
  for(const fields of [{title:""},{title:"a\nb"},{message:" "},{link:"//example.org"},{link:"/\\example.org"},
    {link:"javascript:alert(1)"},{audience:"unknown"},{start:"bad"},{end:"2000-01-01"},{sendEmail:"true"}])
    assert.throws(()=>validateAnnouncement({...valid,...fields}));
});
test("mark read only updates a receipt belonging to the signed-in account",async()=>{
  const id="ae412a7f-9071-4d37-b2f0-c277c2d34b26";
  const pool={query:async(sql:string,args:string[])=>{
    assert.match(sql,/owner_id=\$1 AND announcement_id=\$2/);
    assert.deepEqual(args,["member",id]);return {rowCount:0};
  }} as unknown as Pool;
  await assert.rejects(markAnnouncement(pool,"member",id),/not found/);
});
test("reports reject unbounded queries and rollback rejects stale versions",async()=>{
  await assert.rejects(adminReports({} as Pool,new URLSearchParams("days=99999")),/Choose/);
  const db={query:async(sql:string)=>{
    if(sql.includes("snapshot"))return {rows:[{area:"branding",id:"1",snapshot:{}}]};
    if(sql.includes("advisory"))return {rows:[]};
    assert.match(sql,/ORDER BY admin_config_versions.id DESC/);
    return {rows:[{id:"4"}]};
  }} as unknown as PoolClient;
  await assert.rejects(restoreVersion(db,"owner",{id:"1",head:"3"}),/latest/);
});

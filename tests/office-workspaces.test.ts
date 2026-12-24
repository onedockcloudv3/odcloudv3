import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {readOfficeWorkspaces,writeOfficeWorkspaces} from "../apps/api/office-workspaces.ts";

const id="12345678-1234-4234-8234-123456789abc";
const user="12345678-1234-4234-8234-123456789abd";
function fixture(role:"owner"|"viewer"|"editor"="owner"){
 return {query:async(sql:string,values:unknown[]=[]):Promise<any>=>{
  if(sql.includes("FROM office_workspaces WHERE id=$1 FOR UPDATE"))return {rows:[{id,owner_id:role==="owner"?user:"12345678-1234-4234-8234-123456789abe"}]};
  if(sql.includes("FROM office_workspace_members WHERE workspace_id=$1 AND user_id=$2"))return {rows:role==="owner"?[]:[{role}]};
  if(sql.includes("INSERT INTO office_workspaces"))return {rows:[{id,name:values[1],owner_id:user}]};
  if(sql.includes("FROM office_workspaces w"))return {rows:[]};
  return {rows:[],rowCount:1};
 }} as unknown as PoolClient;
}
test("workspace creation trims and stores its name",async()=>{
 const result=await writeOfficeWorkspaces(fixture(),"user","workspace-create",{name:"  Product team  "});
 assert.equal(result.workspace.name,"Product team");
});
test("workspace members cannot invite other members",async()=>{
 await assert.rejects(writeOfficeWorkspaces(fixture("editor"),user,"workspace-invite",{id,email:"new@example.com",role:"viewer"}),/Workspace owner access required/);
});
test("workspace names are required and bounded",async()=>{
 await assert.rejects(writeOfficeWorkspaces(fixture(),"user","workspace-create",{name:" "}),/workspace name/);
 await assert.rejects(writeOfficeWorkspaces(fixture(),"user","workspace-create",{name:"x".repeat(101)}),/workspace name/);
});
test("workspace listing is scoped to the current user",async()=>{
 const result=await readOfficeWorkspaces(fixture(),user,"workspaces",new URLSearchParams());
 assert.deepEqual(result,{workspaces:[]});
});

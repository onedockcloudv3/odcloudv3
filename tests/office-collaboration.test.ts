import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import {officeWrite} from "../apps/api/office.ts";
const id="12345678-1234-4234-8234-123456789abc";
const actor="12345678-1234-4234-8234-123456789abd";
function fixture(role:string){return {query:async(sql:string)=>{if(sql.includes("FOR UPDATE"))return {rows:[{id,owner_id:role==="owner"?actor:id,kind:"writer",access_role:role}]};if(sql.includes("SELECT COALESCE((SELECT role FROM office_members"))return {rows:[{role}]};if(sql.includes("feature_flags"))return {rows:[{enabled:true}]};return {rows:[],rowCount:1};}} as unknown as PoolClient;}
test("viewer cannot post collaboration comments",async()=>{await assert.rejects(officeWrite(fixture("viewer"),actor,"comment",{id,text:"hello"}),/Commenting permission required/);});
test("owner cannot post empty comments",async()=>{await assert.rejects(officeWrite(fixture("owner"),actor,"comment",{id,text:" "}),/Enter a comment/);});
test("editor can post document comment",async()=>{assert.deepEqual(await officeWrite(fixture("editor"),actor,"comment",{id,text:"hello"}),{ok:true});});

test("commenter can post a shared comment without edit access",async()=>{assert.deepEqual(await officeWrite(fixture("commenter"),actor,"comment",{id,text:"Please review this section."}),{ok:true});});
test("commenter cannot edit document content",async()=>{await assert.rejects(officeWrite(fixture("commenter"),actor,"save",{id,revision:1,title:"Test",content:{html:"<p>Changed</p>"}}),/Permission denied/);});

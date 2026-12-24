import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Life household and contact records are encrypted and owner scoped",()=>{const sql=read("packages/database/1002.sql"),api=read("apps/api/life.ts");for(const t of ["life_households","life_household_members","life_contacts"])assert.ok(sql.includes("CREATE TABLE "+t));assert.equal((sql.match(/encrypted_data text NOT NULL/g)||[]).length,3);assert.match(api,/sealSecret\(/);assert.match(api,/openSecret\(/);assert.match(api,/action==="contacts"/);assert.match(api,/action==="household\/members"/)});
test("Life UI includes household and contact forms and record lists",()=>{const h=read("apps/web/life.html"),j=read("apps/web/life-household.js");for(const id of ["household","life-household-form","life-member-form","life-contact-form","life-member-list","life-contact-list"])assert.ok(h.includes('id="'+id+'"'));assert.match(j,/method:id\?"PUT":"POST"/);assert.match(j,/method:"DELETE"/)});

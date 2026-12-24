import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("OneDock Life is registered in shared navigation and routed as a protected workspace",()=>{
 const nav=read("apps/api/navigation.ts"),server=read("apps/api/server.ts"),admin=read("apps/api/admin.ts");
 assert.match(nav,/\["\/life","Life"\]/);
 assert.match(admin,/life:"Life"/);
 assert.match(admin,/"\/life":\["life"\]/);
 assert.match(server,/pages\.set\("\/life",webFile\("life\.html"\)\)/);
 assert.match(server,/scripts\.set\("\/life\.js",webFile\("life\.js"\)\)/);
 assert.match(server,/\/api\/life\//);
 assert.match(server,/"\/life"/);
});
test("Life stores personal profile data encrypted and references existing Drive files",()=>{
 const migration=read("packages/database/971.sql"),api=read("apps/api/life.ts");
 assert.match(migration,/CREATE TABLE life_profiles/);
 assert.match(migration,/encrypted_data text NOT NULL/);
 assert.match(migration,/FOREIGN KEY \(owner_id, file_id\) REFERENCES files\(owner_id, id\)/);
 assert.match(api,/sealSecret\(/);
 assert.match(api,/openSecret\(/);
 assert.match(api,/FROM files f/);
 assert.match(api,/INSERT INTO life_documents/);
 assert.match(api,/sessions\.expires_at>now\(\)/);
});
test("Life UI provides overview, personal information and Drive document linking",()=>{
 const html=read("apps/web/life.html"),js=read("apps/web/life.js");
 for(const id of ["overview","personal-information","life-documents","life-profile-form","life-document-form","life-file-picker"])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(js,/api\("profile"/);
 assert.match(js,/api\("documents"/);
 assert.match(html,/id="life-profile-completion"/);
 assert.match(html,/id="life-profile-save-status"/);
 assert.equal((html.match(/id="life-profile-status"/g)||[]).length,0);
 assert.match(js,/method:"PUT"/);
 assert.match(js,/method:"POST"/);
});

test("Life Basic global search finds account-owned records across Life sections",()=>{
 const api=read("apps/api/life.ts"),html=read("apps/web/life.html"),js=read("apps/web/life.js"),css=read("apps/web/life.css");
 assert.match(api,/action==="search"/);
 for(const table of ["life_bills","life_renewals","life_important_dates","life_tasks","life_contacts","life_household_members","life_documents","life_profiles","life_households","life_emergency"])assert.ok(api.includes(table),table);
 assert.match(api,/WHERE owner_id=\$1/);
 assert.match(api,/results\.slice\(0,50\)/);
 assert.ok(html.includes('id="life-global-search"'));
 assert.ok(html.includes('id="life-global-search-results"'));
 assert.match(js,/api\("search\?q="/);
 assert.match(js,/renderLifeSearchResults/);
 assert.match(css,/\.life-global-search-results/);
});
test("Life Basic notification preferences report real email readiness and retain browser alerts",()=>{
 const api=read("apps/api/life-integrations.ts"),js=read("apps/web/life-reminders-tasks.js"),html=read("apps/web/life.html");
 assert.match(api,/action==="integrations\/status"/);
 assert.match(api,/startLifeReminderJobs/);
 assert.match(api,/prefs\.emailReminders!==true/);
 assert.match(js,/Notification\.requestPermission/);
 assert.match(js,/integrations\/status/);
 assert.match(js,/life-notification-delivery-status/);
 assert.match(html,/life-notification-delivery-status/);
 assert.match(html,/life-reminder-list/);
});

test("Life Premium workflows execute on the scheduler and produce recurring CSV reports",()=>{
 const api=read("apps/api/life-integrations.ts"),entry=read("apps/api/index.ts"),life=read("apps/api/life.ts"),js=read("apps/web/life.js"),html=read("apps/web/life.html");
 assert.match(api,/export function startLifeAutomationJobs/);
 assert.match(api,/pg_try_advisory_lock/);
 assert.match(api,/action==="conditional alert"/);
 assert.match(api,/action==="recurring report"/);
 assert.match(api,/attachments/);
 assert.match(api,/lastResult/);
 assert.match(entry,/startLifeAutomationJobs\(accounts\.pool,accounts\.key\)/);
 assert.match(life,/Choose a valid workflow action, schedule, condition, report and enabled status/);
 assert.match(js,/exportPremiumCsv/);
 assert.match(html,/life-premium-export-csv/);
});
test("Life Premium family sharing enforces owner, member and read/write permissions",()=>{
 const migration=read("packages/database/1026.sql"),api=read("apps/api/life.ts"),js=read("apps/web/life.js"),html=read("apps/web/life.html");
 assert.match(migration,/CREATE TABLE IF NOT EXISTS life_shares/);
 assert.match(migration,/CHECK\(permission IN \('read','write'\)\)/);
 assert.match(api,/SELECT permission FROM life_shares WHERE owner_id=\$1 AND member_id=\$2 AND status='active'/);
 assert.match(api,/This shared Life workspace is read-only/);
 assert.match(api,/action==="shares"/);
 assert.match(api,/DELETE FROM life_shares WHERE owner_id=\$1 AND member_id=\$2/);
 assert.match(js,/lifeWorkspaceId/);
 assert.match(js,/life-workspace-picker/);
 assert.match(html,/life-share-form/);
 assert.match(html,/Read only/);
});

test("Shared Life recipients can list incoming workspaces without buying their own Premium plan",()=>{
 const api=read("apps/api/life.ts");
 const route=api.slice(api.indexOf('if(action==="shares")'),api.indexOf('if(action==="premium-entitlement"'));
 assert.ok(route.indexOf('if(req.method==="GET")')<route.indexOf('Managing family sharing requires Life Premium'));
 assert.match(route,/WHERE s\.member_id=\$1 AND s\.status='active'/);
 assert.match(route,/if\(!\(await hasLifePremium\(\)\)\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("OneDock Booking is registered as an application and routed through the shared workspace shell",()=>{
 const nav=read("apps/api/navigation.ts"),server=read("apps/api/server.ts"),admin=read("apps/api/admin.ts");
 assert.match(nav,/\["\/booking","Booking"\]/);
 assert.match(nav,/href==="\/booking"\?"Applications":"More"/);
 assert.match(admin,/booking:"Booking"/);
 assert.match(admin,/"\/booking":\["booking"\]/);
 assert.match(server,/\["\/booking",\s*webFile\("booking\.html"\)\]/);
 assert.match(server,/\["\/booking\.js",\s*webFile\("booking\.js"\)\]/);
 assert.match(server,/\["\/booking\.css",\s*"text\/css; charset=utf-8"\]/);
 assert.match(server,/pathname\.startsWith\("\/api\/booking"\)/);
 assert.match(server,/pathname === "\/book" \|\| pathname\.startsWith\("\/book\/"\)/);
});

test("Booking migration creates owner-scoped services, team, availability and appointments",()=>{
 const sql=read("packages/database/2011.sql");
 for(const table of ["booking_settings","booking_services","booking_staff","booking_hours","booking_appointments"])assert.match(sql,new RegExp("CREATE TABLE IF NOT EXISTS "+table));
 assert.match(sql,/slug text NOT NULL UNIQUE/);
 assert.match(sql,/FOREIGN KEY\(owner_id,service_id\) REFERENCES booking_services\(owner_id,id\)/);
 assert.match(sql,/FOREIGN KEY\(owner_id,staff_id\) REFERENCES booking_staff\(owner_id,id\)/);
 assert.match(sql,/CHECK \(status IN \('pending','confirmed','cancelled','completed','no_show'\)\)/);
 assert.match(sql,/cancel_token text NOT NULL UNIQUE/);
 assert.match(sql,/booking_appointments_staff_date/);
});

test("Booking API authenticates management, exposes a public catalogue and checks scheduling conflicts",()=>{
 const api=read("apps/api/booking.ts");
 assert.match(api,/requestSessionHash/);
 assert.match(api,/sessions\.expires_at>now\(\)/);
 assert.match(api,/pathname==="\/api\/booking\/public"/);
 assert.match(api,/pathname==="\/api\/booking\/slots"/);
 assert.match(api,/pathname==="\/api\/booking\/book"/);
 assert.match(api,/pg_advisory_xact_lock/);
 assert.match(api,/That time was just taken/);
 assert.match(api,/pathname==="\/api\/booking\/appointments\/status"/);
 assert.match(api,/pathname==="\/api\/booking\/hours"/);
 assert.match(api,/cancel_token/);
});

test("Booking workspace includes calendar, appointments, service catalogue, team and working hours",()=>{
 const html=read("apps/web/booking.html"),js=read("apps/web/booking.js"),css=read("apps/web/booking.css");
 for(const id of ["booking-view-overview","booking-view-calendar","booking-view-appointments","booking-view-services","booking-view-team","booking-view-availability","booking-view-settings","booking-appointments-table","booking-calendar-grid","booking-new-form"])assert.ok(html.includes('id="'+id+'"'),id);
 for(const action of ["/api/booking","/api/booking/setup","/api/booking/services","/api/booking/staff","/api/booking/hours","/api/booking/appointments","/api/booking/appointments/status"])assert.ok(js.includes(action),action);
 assert.match(css,/\.booking-calendar-grid/);
 assert.match(css,/\.booking-hours-row/);
 assert.match(css,/@media\(max-width:760px\)/);
});

test("Public booking page offers a guided service, time and customer-details flow",()=>{
 const html=read("apps/web/book.html"),js=read("apps/web/book.js");
 for(const id of ["book-service","book-staff","book-date","book-slots","book-name","book-email","book-phone","book-notes","book-done","book-cancel"])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(js,/\/api\/booking\/public/);
 assert.match(js,/\/api\/booking\/slots/);
 assert.match(js,/\/api\/booking\/book/);
 assert.match(js,/\/api\/booking\/cancel/);
 assert.match(js,/sessionStorage\.setItem/);
});

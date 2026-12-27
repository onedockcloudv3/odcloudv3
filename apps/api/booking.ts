import {randomBytes} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
import {requestSessionHash} from "./accounts.ts";

type Options={pool:Pool;origin:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailRe=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const currencies=new Set(["GBP","USD","EUR","CAD","AUD","NZD","INR","AED","ZAR"]);
function fail(status:number,message:string):never{throw new DriveError(status,message);}
function reply(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function readBody(req:IncomingMessage){
 const chunks:Buffer[]=[];let size=0;
 for await(const chunk of req){const part=Buffer.from(chunk);size+=part.length;if(size>65536)fail(413,"Booking request is too large.");chunks.push(part);}
 const raw=Buffer.concat(chunks).toString("utf8");if(!raw)return {};
 try{return JSON.parse(raw) as Record<string,unknown>;}catch{fail(400,"Send valid JSON.");}
}
function slugify(value:string){return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40)||"booking";}
function validTimezone(value:string){try{new Intl.DateTimeFormat("en-GB",{timeZone:value}).format();return true;}catch{return false;}}
function localParts(date:Date,timeZone:string){
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
 return Object.fromEntries(parts.filter(x=>x.type!=="literal").map(x=>[x.type,Number(x.value)])) as Record<string,number>;
}
function zonedDate(date:string,minute:number,timeZone:string){
 const [year,month,day]=date.split("-").map(Number);
 const target=Date.UTC(year!,month!-1,day!,Math.floor(minute/60),minute%60);
 let guess=target;
 for(let i=0;i<3;i++){const p=localParts(new Date(guess),timeZone);const represented=Date.UTC(p.year!,p.month!-1,p.day!,p.hour!,p.minute!);guess+=target-represented;}
 return new Date(guess);
}
function weekdayFor(date:string){return new Date(date+"T12:00:00Z").getUTCDay();}
async function ownerFor(pool:Pool,req:IncomingMessage,origin:string){
 const hash=requestSessionHash(req,origin);if(!hash)return null;
 const {rows:[user]}=await pool.query("SELECT users.id FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[hash]);
 return user?.id as string|undefined??null;
}
function price(cents:number,currency:string){return new Intl.NumberFormat("en",{style:"currency",currency}).format(cents/100);}
async function settingsForSlug(pool:Pool,slug:string){
 const {rows:[settings]}=await pool.query("SELECT owner_id,slug,business_name,timezone,currency,public_enabled FROM booking_settings WHERE slug=$1",[slug]);
 return settings;
}

export async function handleBookingRequest(req:IncomingMessage,res:ServerResponse,pathname:string,options:Options){
 try{
  const owner=await ownerFor(options.pool,req,options.origin);
  if(req.method==="GET"&&pathname==="/api/booking/public"){
   const url=new URL(req.url??"",options.origin),slug=String(url.searchParams.get("slug")??"").trim().toLowerCase();
   if(!/^[a-z0-9-]{3,40}$/.test(slug))fail(404,"Booking page not found.");
   const settings=await settingsForSlug(options.pool,slug);
   if(!settings||!settings.public_enabled)fail(404,"This booking page is not available.");
   const services=(await options.pool.query("SELECT id,name,description,duration_minutes,price_cents FROM booking_services WHERE owner_id=$1 AND active ORDER BY name",[settings.owner_id])).rows;
   const staff=(await options.pool.query("SELECT id,name FROM booking_staff WHERE owner_id=$1 AND active ORDER BY name",[settings.owner_id])).rows;
   reply(res,200,{business:settings.business_name,slug:settings.slug,timezone:settings.timezone,currency:settings.currency,services,staff});return;
  }
  if(req.method==="GET"&&pathname==="/api/booking/slots"){
   const url=new URL(req.url??"",options.origin),slug=String(url.searchParams.get("slug")??""),serviceId=String(url.searchParams.get("service")??""),staffId=String(url.searchParams.get("staff")??""),date=String(url.searchParams.get("date")??"");
   if(!uuid.test(serviceId)||!uuid.test(staffId)||! /^\d{4}-\d{2}-\d{2}$/.test(date))fail(400,"Choose a service, team member and date.");
   const settings=await settingsForSlug(options.pool,slug);if(!settings||!settings.public_enabled)fail(404,"Booking page not found.");
   const {rows:[service]}=await options.pool.query("SELECT duration_minutes FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
   const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2 AND active",[staffId,settings.owner_id]);
   if(!service||!person)fail(404,"That service or team member is unavailable.");
   const weekday=weekdayFor(date),hours=(await options.pool.query("SELECT start_minute,end_minute FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3 ORDER BY start_minute",[settings.owner_id,staffId,weekday])).rows;
   const dayStart=zonedDate(date,0,settings.timezone),dayEnd=zonedDate(date,1440,settings.timezone);
   const taken=(await options.pool.query("SELECT starts_at,ends_at FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status IN ('pending','confirmed') AND starts_at<$4 AND ends_at>$3",[settings.owner_id,staffId,dayStart.toISOString(),dayEnd.toISOString()])).rows;
   const duration=Number(service.duration_minutes),slots:string[]=[];
   for(const block of hours){for(let minute=Number(block.start_minute);minute+duration<=Number(block.end_minute);minute+=15){
    const start=zonedDate(date,minute,settings.timezone),end=new Date(start.getTime()+duration*60000);
    if(start.getTime()<=Date.now()||taken.some(row=>start<new Date(row.ends_at)&&end>new Date(row.starts_at)))continue;
    slots.push(start.toISOString());
   }}
   reply(res,200,{slots,timezone:settings.timezone});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/book"){
   const body=await readBody(req),slug=String(body.slug??"").trim().toLowerCase(),serviceId=String(body.service??""),staffId=String(body.staff??""),startsAt=String(body.startsAt??"");
   const name=String(body.name??"").trim().slice(0,80),email=String(body.email??"").trim().toLowerCase(),phone=String(body.phone??"").trim().slice(0,32),notes=String(body.notes??"").trim().slice(0,1000);
   if(name.length<2||!emailRe.test(email)||email.length>254||!uuid.test(serviceId)||!uuid.test(staffId)||Number.isNaN(Date.parse(startsAt)))fail(400,"Complete your name, valid email, service, team member and time.");
   const settings=await settingsForSlug(options.pool,slug);if(!settings||!settings.public_enabled)fail(404,"Booking page not found.");
   const {rows:[service]}=await options.pool.query("SELECT duration_minutes,price_cents,name FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
   const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2 AND active",[staffId,settings.owner_id]);
   if(!service||!person)fail(404,"That service or team member is unavailable.");
   const start=new Date(startsAt);if(start.getTime()<=Date.now()||!Number.isFinite(start.getTime()))fail(400,"Choose a future appointment time.");
   const local=localParts(start,settings.timezone),date=String(local.year).padStart(4,"0")+"-"+String(local.month).padStart(2,"0")+"-"+String(local.day).padStart(2,"0"),minute=local.hour*60+local.minute;
   const weekday=weekdayFor(date),duration=Number(service.duration_minutes),end=new Date(start.getTime()+duration*60000);
   const {rows:hours}=await options.pool.query("SELECT start_minute,end_minute FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3",[settings.owner_id,staffId,weekday]);
   if(minute%15!==0||start.getSeconds()!==0||start.getMilliseconds()!==0||!hours.some(h=>minute>=Number(h.start_minute)&&minute+duration<=Number(h.end_minute)))fail(400,"That time is outside the team's working hours.");
   const client=await options.pool.connect();
   try{
    await client.query("BEGIN");await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[settings.owner_id+":"+staffId]);
    const clash=await client.query("SELECT 1 FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status IN ('pending','confirmed') AND starts_at<$4 AND ends_at>$3",[settings.owner_id,staffId,start.toISOString(),end.toISOString()]);
    if(clash.rowCount)fail(409,"That time was just taken. Choose another.");
    const token=randomBytes(18).toString("hex");
    const {rows:[saved]}=await client.query("INSERT INTO booking_appointments(owner_id,service_id,staff_id,starts_at,ends_at,customer_name,customer_email,customer_phone,notes,cancel_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,starts_at",[settings.owner_id,serviceId,staffId,start.toISOString(),end.toISOString(),name,email,phone,notes,token]);
    await client.query("COMMIT");reply(res,201,{id:saved.id,startsAt:saved.starts_at,service:service.name,price:price(Number(service.price_cents),settings.currency),currency:settings.currency,cancelToken:token});return;
   }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  if(req.method==="POST"&&pathname==="/api/booking/cancel"){
   const body=await readBody(req),id=String(body.id??""),token=String(body.token??"");
   if(!uuid.test(id)||!/^[a-f0-9]{36}$/.test(token))fail(400,"Cancellation link is not valid.");
   const updated=await options.pool.query("UPDATE booking_appointments SET status='cancelled',updated_at=now() WHERE id=$1 AND cancel_token=$2 AND status IN ('pending','confirmed')",[id,token]);
   if(!updated.rowCount)fail(404,"Appointment not found or already cancelled.");reply(res,200,{cancelled:true});return;
  }
  if(!owner)fail(401,"Sign in to manage bookings.");
  if(req.method==="POST"&&pathname==="/api/booking/appointments"){
   const body=await readBody(req),serviceId=String(body.service??""),staffId=String(body.staff??""),startsAt=String(body.startsAt??"");
   const name=String(body.name??"").trim().slice(0,80),email=String(body.email??"").trim().toLowerCase(),phone=String(body.phone??"").trim().slice(0,32),notes=String(body.notes??"").trim().slice(0,1000);
   if(!uuid.test(serviceId)||!uuid.test(staffId)||name.length<2||!emailRe.test(email)||email.length>254||!Number.isFinite(Date.parse(startsAt)))fail(400,"Complete the service, team member, date, customer name and email.");
   const {rows:[settings]}=await options.pool.query("SELECT timezone FROM booking_settings WHERE owner_id=$1",[owner]);
   if(!settings)fail(400,"Set up your business before adding appointments.");
   const {rows:[service]}=await options.pool.query("SELECT id,name,duration_minutes FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,owner]);
   const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2 AND active",[staffId,owner]);
   if(!service||!person)fail(404,"Choose an active service and team member.");
   const start=new Date(startsAt);if(start.getTime()<=Date.now())fail(400,"Choose a future appointment time.");
   const local=localParts(start,settings.timezone),date=String(local.year).padStart(4,"0")+"-"+String(local.month).padStart(2,"0")+"-"+String(local.day).padStart(2,"0"),minute=local.hour*60+local.minute;
   const duration=Number(service.duration_minutes),end=new Date(start.getTime()+duration*60000),weekday=weekdayFor(date);
   const {rows:hours}=await options.pool.query("SELECT start_minute,end_minute FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3",[owner,staffId,weekday]);
   if(minute%15!==0||start.getSeconds()!==0||start.getMilliseconds()!==0||!hours.some(h=>minute>=Number(h.start_minute)&&minute+duration<=Number(h.end_minute)))fail(400,"That time is outside the team's working hours.");
   const client=await options.pool.connect();
   try{
    await client.query("BEGIN");await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[owner+":"+staffId]);
    const clash=await client.query("SELECT 1 FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status IN ('pending','confirmed') AND starts_at<$4 AND ends_at>$3",[owner,staffId,start.toISOString(),end.toISOString()]);
    if(clash.rowCount)fail(409,"That time is already booked.");
    const token=randomBytes(18).toString("hex");
    const {rows:[saved]}=await client.query("INSERT INTO booking_appointments(owner_id,service_id,staff_id,starts_at,ends_at,customer_name,customer_email,customer_phone,notes,cancel_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",[owner,serviceId,staffId,start.toISOString(),end.toISOString(),name,email,phone,notes,token]);
    await client.query("COMMIT");reply(res,201,{saved:true,id:saved.id});return;
   }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
  if(req.method==="GET"&&pathname==="/api/booking"){
   const {rows:[settings]}=await options.pool.query("SELECT slug,business_name,timezone,currency,public_enabled FROM booking_settings WHERE owner_id=$1",[owner]);
   const services=(await options.pool.query("SELECT id,name,description,duration_minutes,price_cents,active FROM booking_services WHERE owner_id=$1 ORDER BY created_at DESC",[owner])).rows;
   const staff=(await options.pool.query("SELECT id,name,email,active FROM booking_staff WHERE owner_id=$1 ORDER BY created_at DESC",[owner])).rows;
   const hours=(await options.pool.query("SELECT id,staff_id,weekday,start_minute,end_minute FROM booking_hours WHERE owner_id=$1 ORDER BY weekday,start_minute",[owner])).rows;
   const appointments=(await options.pool.query("SELECT a.id,a.starts_at,a.ends_at,a.customer_name,a.customer_email,a.customer_phone,a.notes,a.status,s.name AS service,s.price_cents,t.name AS staff FROM booking_appointments a JOIN booking_services s ON s.id=a.service_id JOIN booking_staff t ON t.id=a.staff_id WHERE a.owner_id=$1 ORDER BY a.starts_at DESC LIMIT 250",[owner])).rows;
   const stats=await options.pool.query("SELECT count(*) FILTER(WHERE (starts_at AT TIME ZONE COALESCE((SELECT timezone FROM booking_settings WHERE owner_id=$1),'UTC'))::date=(now() AT TIME ZONE COALESCE((SELECT timezone FROM booking_settings WHERE owner_id=$1),'UTC'))::date AND status IN ('pending','confirmed'))::int AS today,count(*) FILTER(WHERE starts_at>=now() AND status IN ('pending','confirmed'))::int AS upcoming,count(*) FILTER(WHERE status='pending')::int AS pending,count(*) FILTER(WHERE status='completed')::int AS completed FROM booking_appointments WHERE owner_id=$1",[owner]);
   reply(res,200,{settings:settings??null,services,staff,hours,appointments,stats:stats.rows[0],publicPath:settings?"/book/"+settings.slug:null});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/setup"){
   const body=await readBody(req),business=String(body.business??"").trim().slice(0,80),timezone=String(body.timezone??"Europe/London"),currency=String(body.currency??"GBP").toUpperCase(),enabled=body.publicEnabled!==false;
   if(business.length<2)fail(400,"Enter a business name.");if(!validTimezone(timezone))fail(400,"Choose a valid time zone.");if(!currencies.has(currency))fail(400,"Choose a supported currency.");
   const requested=slugify(String(body.slug??business)),{rows:[existing]}=await options.pool.query("SELECT slug FROM booking_settings WHERE owner_id=$1",[owner]);
   if(existing){const slug=body.slug?requested:existing.slug;await options.pool.query("UPDATE booking_settings SET business_name=$2,slug=$3,timezone=$4,currency=$5,public_enabled=$6,updated_at=now() WHERE owner_id=$1",[owner,business,slug,timezone,currency,enabled]);reply(res,200,{saved:true,slug});return;}
   let slug=requested;
   for(let i=2;i<100;i++){const taken=await options.pool.query("SELECT 1 FROM booking_settings WHERE slug=$1",[slug]);if(!taken.rowCount)break;slug=requested.slice(0,35)+"-"+i;}
   const {rows:[saved]}=await options.pool.query("INSERT INTO booking_settings(owner_id,slug,business_name,timezone,currency,public_enabled) VALUES($1,$2,$3,$4,$5,$6) RETURNING slug",[owner,slug,business,timezone,currency,enabled]);
   reply(res,200,{saved:true,slug:saved.slug});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/services"){
   const body=await readBody(req),name=String(body.name??"").trim().slice(0,80),description=String(body.description??"").trim().slice(0,500),duration=Number(body.duration),amount=Number(body.price??0),cents=Math.round(amount*100);
   if(name.length<2||!Number.isInteger(duration)||duration<5||duration>480||!Number.isFinite(amount)||amount<0||cents>100000000)fail(400,"Enter a service name, duration and valid price.");
   await options.pool.query("INSERT INTO booking_services(owner_id,name,description,duration_minutes,price_cents) VALUES($1,$2,$3,$4,$5)",[owner,name,description,duration,cents]);reply(res,201,{saved:true});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/services/toggle"){
   const body=await readBody(req),id=String(body.id??"");if(!uuid.test(id))fail(400,"Choose a service.");
   const updated=await options.pool.query("UPDATE booking_services SET active=NOT active WHERE id=$1 AND owner_id=$2 RETURNING active",[id,owner]);
   if(!updated.rowCount)fail(404,"Service not found.");reply(res,200,{active:updated.rows[0].active});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/staff"){
   const body=await readBody(req),name=String(body.name??"").trim().slice(0,80),email=String(body.email??"").trim().toLowerCase();
   if(name.length<2||email&&(!emailRe.test(email)||email.length>254))fail(400,"Enter a name and valid email address.");
   const {rows:[person]}=await options.pool.query("INSERT INTO booking_staff(owner_id,name,email) VALUES($1,$2,$3) RETURNING id",[owner,name,email]);
   for(const day of [1,2,3,4,5])await options.pool.query("INSERT INTO booking_hours(owner_id,staff_id,weekday,start_minute,end_minute) VALUES($1,$2,$3,540,1020)",[owner,person.id,day]);
   reply(res,201,{saved:true});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/staff/toggle"){
   const body=await readBody(req),id=String(body.id??"");if(!uuid.test(id))fail(400,"Choose a team member.");
   const updated=await options.pool.query("UPDATE booking_staff SET active=NOT active WHERE id=$1 AND owner_id=$2 RETURNING active",[id,owner]);
   if(!updated.rowCount)fail(404,"Team member not found.");reply(res,200,{active:updated.rows[0].active});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/hours"){
   const body=await readBody(req),staffId=String(body.staffId??""),weekday=Number(body.weekday),start=Number(body.start),end=Number(body.end);
   if(!uuid.test(staffId)||!Number.isInteger(weekday)||weekday<0||weekday>6||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>1440||end<=start||end-start<15)fail(400,"Check the working day and times.");
   const person=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2",[staffId,owner]);if(!person.rowCount)fail(404,"Team member not found.");
   await options.pool.query("DELETE FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3",[owner,staffId,weekday]);
   if(body.closed!==true)await options.pool.query("INSERT INTO booking_hours(owner_id,staff_id,weekday,start_minute,end_minute) VALUES($1,$2,$3,$4,$5)",[owner,staffId,weekday,start,end]);
   reply(res,200,{saved:true});return;
  }
  if(req.method==="POST"&&pathname==="/api/booking/appointments/status"){
   const body=await readBody(req),id=String(body.id??""),status=String(body.status??"");
   if(!uuid.test(id)||!["pending","confirmed","cancelled","completed","no_show"].includes(status))fail(400,"Choose a valid appointment status.");
   const updated=await options.pool.query("UPDATE booking_appointments SET status=$3,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id",[id,owner,status]);
   if(!updated.rowCount)fail(404,"Appointment not found.");reply(res,200,{saved:true});return;
  }
  fail(404,"Booking action not found.");
 }catch(error){
  const status=error instanceof DriveError?error.status:((error as {code?:string})?.code==="23505"?409:500);
  const message=status===409?"That booking link or time is already in use.":error instanceof Error?error.message:"Booking is unavailable.";
  reply(res,status,{error:message});
 }
}

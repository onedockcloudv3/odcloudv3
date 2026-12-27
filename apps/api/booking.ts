import {randomBytes} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
import {requestSessionHash} from "./accounts.ts";

type Options={pool:Pool;origin:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailRe=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const statuses=["confirmed","cancelled","completed","no_show"] as const;
function fail(status:number,message:string):never{throw new DriveError(status,message);}
function reply(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function readBody(req:IncomingMessage){
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req){const part=Buffer.from(chunk);size+=part.length;if(size>16384)fail(413,"Booking request is too large.");chunks.push(part);}
  const raw=Buffer.concat(chunks).toString("utf8");if(!raw)return {};
  try{return JSON.parse(raw) as Record<string,unknown>;}catch{fail(400,"Send valid JSON.");}
}
function slugify(value:string){return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40)||"booking";}
async function ownerFor(pool:Pool,req:IncomingMessage,origin:string){
  const hash=requestSessionHash(req,origin);if(!hash)return null;
  const {rows:[user]}=await pool.query("SELECT users.id FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[hash]);
  return (user?.id as string|undefined)??null;
}
function price(cents:number){return `£${(cents/100).toFixed(2)}`;}
function dateOnly(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+"T00:00:00Z"));}
function localParts(date:Date,timezone:string){
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const get=(name:string)=>parts.find(p=>p.type===name)?.value??"0";
  return {year:Number(get("year")),month:Number(get("month")),day:Number(get("day")),weekday:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(get("weekday")),hour:Number(get("hour")),minute:Number(get("minute"))};
}
function localToUtc(date:string,minute:number,timezone:string){
  const [year,month,day]=date.split("-").map(Number),target=new Date(Date.UTC(year,month-1,day,0,minute));let guess=target.getTime();
  for(let i=0;i<4;i++){const p=localParts(new Date(guess),timezone),represented=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute),delta=target.getTime()-represented;if(!delta)break;guess+=delta;}
  const result=new Date(guess),p=localParts(result,timezone);
  if(p.year!==year||p.month!==month||p.day!==day||p.hour!==Math.floor(minute/60)||p.minute!==minute%60)return null;
  return result;
}
function nextDate(date:string){const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
function safeSlug(value:string){const slug=slugify(value);if(!/^[a-z0-9-]{3,40}$/.test(slug))fail(400,"Choose a booking page name with at least three letters or numbers.");return slug;}

export async function handleBookingRequest(req:IncomingMessage,res:ServerResponse,pathname:string,options:Options){
  try{
    const owner=await ownerFor(options.pool,req,options.origin);
    if(req.method==="GET"&&pathname==="/api/booking/public"){
      const url=new URL(req.url??"",options.origin),slug=String(url.searchParams.get("slug")??"").trim().toLowerCase();
      if(!/^[a-z0-9-]{3,40}$/.test(slug))fail(400,"Booking page not found.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id,slug,business_name,timezone FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const [services,staff]=await Promise.all([
        options.pool.query("SELECT id,name,category,description,duration_minutes,price_cents FROM booking_services WHERE owner_id=$1 AND active ORDER BY category,name",[settings.owner_id]),
        options.pool.query("SELECT id,name,role FROM booking_staff WHERE owner_id=$1 AND active ORDER BY name",[settings.owner_id])
      ]);
      reply(res,200,{business:settings.business_name,slug:settings.slug,timezone:settings.timezone,services:services.rows,staff:staff.rows});return;
    }
    if(req.method==="GET"&&pathname==="/api/booking/slots"){
      const url=new URL(req.url??"",options.origin),slug=String(url.searchParams.get("slug")??"");
      const serviceId=String(url.searchParams.get("service")??""),staffId=String(url.searchParams.get("staff")??""),date=String(url.searchParams.get("date")??"");
      if(!uuid.test(serviceId)||!uuid.test(staffId)||!dateOnly(date))fail(400,"Choose a service, team member and date.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id,timezone FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const {rows:[service]}=await options.pool.query("SELECT duration_minutes FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
      const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2 AND active",[staffId,settings.owner_id]);
      if(!service||!person)fail(404,"That service or team member is unavailable.");
      const weekday=new Date(date+"T00:00:00Z").getUTCDay(),dayStart=localToUtc(date,0,String(settings.timezone??"UTC")),dayEnd=localToUtc(nextDate(date),0,String(settings.timezone??"UTC"));
      if(!dayStart||!dayEnd)fail(400,"The selected date is not available in this time zone.");
      const [hours,taken]=await Promise.all([
        options.pool.query("SELECT start_minute,end_minute FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3 ORDER BY start_minute",[settings.owner_id,staffId,weekday]),
        options.pool.query("SELECT starts_at,ends_at FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status='confirmed' AND starts_at<$4 AND ends_at>$3",[settings.owner_id,staffId,dayStart.toISOString(),dayEnd.toISOString()])
      ]);
      const slots:string[]=[];
      for(const block of hours.rows){
        for(let minute=Number(block.start_minute);minute+Number(service.duration_minutes)<=Number(block.end_minute);minute+=15){
          const start=localToUtc(date,minute,String(settings.timezone??"UTC"));if(!start)continue;
          const end=new Date(start.getTime()+Number(service.duration_minutes)*60000);
          if(start.getTime()<=Date.now())continue;
          if(taken.rows.some(row=>start<new Date(row.ends_at)&&end>new Date(row.starts_at)))continue;
          slots.push(start.toISOString());
        }
      }
      reply(res,200,{slots});return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/book"){
      const body=await readBody(req),slug=String(body.slug??"").trim().toLowerCase();
      const serviceId=String(body.service??""),staffId=String(body.staff??""),startsAt=String(body.startsAt??"");
      const name=String(body.name??"").trim().slice(0,80),email=String(body.email??"").trim().toLowerCase();
      const phone=String(body.phone??"").trim().slice(0,40),notes=String(body.notes??"").trim().slice(0,1000);
      const start=new Date(startsAt);
      if(!name||!emailRe.test(email)||email.length>254||!uuid.test(serviceId)||!uuid.test(staffId)||Number.isNaN(start.getTime())||!startsAt.endsWith("Z")||start.getTime()<=Date.now())fail(400,"Complete your details and choose a future appointment time.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id,timezone FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const {rows:[service]}=await options.pool.query("SELECT duration_minutes,price_cents,name FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
      const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2 AND active",[staffId,settings.owner_id]);
      if(!service||!person)fail(404,"That service or team member is no longer available.");
      const local=localParts(start,String(settings.timezone??"UTC")),weekday=local.weekday,minute=local.hour*60+local.minute,end=new Date(start.getTime()+Number(service.duration_minutes)*60000);
      if(minute%15!==0)fail(400,"Choose one of the available appointment times.");
      const allowed=await options.pool.query("SELECT 1 FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3 AND start_minute<=$4 AND end_minute>=$5 LIMIT 1",[settings.owner_id,staffId,weekday,minute,minute+Number(service.duration_minutes)]);
      if(!allowed.rowCount)fail(409,"That time is outside the team member's working hours.");
      const client=await options.pool.connect();
      try{
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[`booking:${settings.owner_id}:${staffId}:${start.toISOString().slice(0,10)}`]);
        const clash=await client.query("SELECT 1 FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status='confirmed' AND starts_at<$4 AND ends_at>$3 LIMIT 1",[settings.owner_id,staffId,start.toISOString(),end.toISOString()]);
        if(clash.rowCount)fail(409,"That time was just taken. Choose another.");
        const customer=await client.query("INSERT INTO booking_customers(owner_id,name,email,phone) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,email) DO UPDATE SET name=EXCLUDED.name,phone=CASE WHEN EXCLUDED.phone='' THEN booking_customers.phone ELSE EXCLUDED.phone END,updated_at=now() RETURNING id",[settings.owner_id,name,email,phone]);
        const token=randomBytes(18).toString("hex");
        const saved=await client.query("INSERT INTO booking_appointments(owner_id,service_id,staff_id,customer_id,starts_at,ends_at,customer_name,customer_email,customer_phone,notes,cancel_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,starts_at",[settings.owner_id,serviceId,staffId,customer.rows[0].id,start.toISOString(),end.toISOString(),name,email,phone,notes,token]);
        await client.query("COMMIT");
        reply(res,201,{id:saved.rows[0].id,startsAt:saved.rows[0].starts_at,service:service.name,price:price(Number(service.price_cents)),cancelToken:token});return;
      }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
    }
    if(req.method==="POST"&&pathname==="/api/booking/cancel"){
      const body=await readBody(req),id=String(body.id??""),token=String(body.token??"");
      if(!uuid.test(id)||!/^[a-f0-9]{36}$/.test(token))fail(400,"Cancellation link is not valid.");
      const updated=await options.pool.query("UPDATE booking_appointments SET status='cancelled',updated_at=now() WHERE id=$1 AND cancel_token=$2 AND status='confirmed' RETURNING id",[id,token]);
      if(!updated.rowCount)fail(404,"Appointment not found or already cancelled.");
      reply(res,200,{cancelled:true});return;
    }
    if(!owner)fail(401,"Sign in to manage bookings.");
    if(req.method==="GET"&&pathname==="/api/booking"){
      const [settings,services,staff,hours,appointments,customers,stats]=await Promise.all([
        options.pool.query("SELECT slug,business_name,timezone FROM booking_settings WHERE owner_id=$1",[owner]),
        options.pool.query("SELECT id,name,category,description,duration_minutes,price_cents,active FROM booking_services WHERE owner_id=$1 ORDER BY created_at DESC",[owner]),
        options.pool.query("SELECT id,name,email,role,active FROM booking_staff WHERE owner_id=$1 ORDER BY created_at DESC",[owner]),
        options.pool.query("SELECT id,staff_id,weekday,start_minute,end_minute FROM booking_hours WHERE owner_id=$1 ORDER BY staff_id,weekday,start_minute",[owner]),
        options.pool.query("SELECT a.id,a.starts_at,a.ends_at,a.customer_name,a.customer_email,a.customer_phone,a.notes,a.status,s.name AS service,s.price_cents,t.name AS staff FROM booking_appointments a JOIN booking_services s ON s.id=a.service_id JOIN booking_staff t ON t.id=a.staff_id WHERE a.owner_id=$1 ORDER BY a.starts_at DESC LIMIT 200",[owner]),
        options.pool.query("SELECT c.id,c.name,c.email,c.phone,c.notes,c.updated_at,count(a.id)::int AS bookings,max(a.starts_at) AS last_booking FROM booking_customers c LEFT JOIN booking_appointments a ON a.owner_id=c.owner_id AND a.customer_id=c.id WHERE c.owner_id=$1 GROUP BY c.id ORDER BY max(a.starts_at) DESC NULLS LAST,c.name LIMIT 200",[owner]),
        options.pool.query("SELECT count(*) FILTER(WHERE status='confirmed' AND starts_at>=now())::int AS upcoming,count(*) FILTER(WHERE status='confirmed' AND (starts_at AT TIME ZONE COALESCE((SELECT timezone FROM booking_settings WHERE owner_id=$1),'UTC'))::date=(now() AT TIME ZONE COALESCE((SELECT timezone FROM booking_settings WHERE owner_id=$1),'UTC'))::date)::int AS today,count(*) FILTER(WHERE status='completed')::int AS completed,count(*) FILTER(WHERE status='confirmed')::int AS confirmed FROM booking_appointments WHERE owner_id=$1",[owner])
      ]);
      const setting=settings.rows[0]??null;
      reply(res,200,{settings:setting,services:services.rows,staff:staff.rows,hours:hours.rows,appointments:appointments.rows,customers:customers.rows,stats:stats.rows[0],publicPath:setting?`/book/${setting.slug}`:null});return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/setup"){
      const body=await readBody(req),business=String(body.business??"").trim().slice(0,80);
      if(business.length<2)fail(400,"Enter a business name.");
      let slug=safeSlug(String(body.slug||business));
      const timezone=String(body.timezone??"UTC");
      try{new Intl.DateTimeFormat("en",{timeZone:timezone});}catch{fail(400,"Choose a valid time zone.");}
      const existing=await options.pool.query("SELECT slug FROM booking_settings WHERE owner_id=$1",[owner]);
      if(existing.rowCount){
        const collision=await options.pool.query("SELECT 1 FROM booking_settings WHERE slug=$1 AND owner_id<>$2",[slug,owner]);
        if(collision.rowCount)fail(409,"That booking page address is already in use.");
        await options.pool.query("UPDATE booking_settings SET slug=$2,business_name=$3,timezone=$4,updated_at=now() WHERE owner_id=$1",[owner,slug,business,timezone]);
      }else{
        for(let i=0;i<10;i++){const taken=await options.pool.query("SELECT 1 FROM booking_settings WHERE slug=$1",[slug]);if(!taken.rowCount)break;slug=`${safeSlug(business).slice(0,36)}-${i+2}`;}
        await options.pool.query("INSERT INTO booking_settings(owner_id,slug,business_name,timezone) VALUES($1,$2,$3,$4)",[owner,slug,business,timezone]);
      }
      reply(res,200,{saved:true,slug});return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/services"){
      const body=await readBody(req),name=String(body.name??"").trim().slice(0,80),category=String(body.category??"General").trim().slice(0,50)||"General",description=String(body.description??"").trim().slice(0,500);
      const duration=Number(body.duration),cents=Math.round(Number(body.price||0)*100);
      if(name.length<2||!Number.isInteger(duration)||duration<5||duration>480||!Number.isSafeInteger(cents)||cents<0||cents>100000000)fail(400,"Enter a valid service name, duration and price.");
      await options.pool.query("INSERT INTO booking_services(owner_id,name,category,description,duration_minutes,price_cents) VALUES($1,$2,$3,$4,$5,$6)",[owner,name,category,description,duration,cents]);
      reply(res,201,{saved:true});return;
    }
    const serviceMatch=/^\/api\/booking\/services\/([0-9a-f-]{36})$/.exec(pathname);
    if(serviceMatch&&req.method==="PATCH"){
      if(!uuid.test(serviceMatch[1]))fail(400,"Invalid service.");
      const body=await readBody(req);
      if(typeof body.active!=="boolean")fail(400,"Choose whether this service is active.");
      const result=await options.pool.query("UPDATE booking_services SET active=$3 WHERE id=$1 AND owner_id=$2 RETURNING id",[serviceMatch[1],owner,body.active]);
      if(!result.rowCount)fail(404,"Service not found.");reply(res,200,{saved:true});return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/staff"){
      const body=await readBody(req),name=String(body.name??"").trim().slice(0,80),email=String(body.email??"").trim().toLowerCase().slice(0,254),role=String(body.role??"Staff").trim().slice(0,50)||"Staff";
      if(name.length<2||(email&&!emailRe.test(email)))fail(400,"Enter a valid team member name and email.");
      const {rows:[person]}=await options.pool.query("INSERT INTO booking_staff(owner_id,name,email,role) VALUES($1,$2,$3,$4) RETURNING id",[owner,name,email||null,role]);
      for(const day of [1,2,3,4,5])await options.pool.query("INSERT INTO booking_hours(owner_id,staff_id,weekday,start_minute,end_minute) VALUES($1,$2,$3,540,1020)",[owner,person.id,day]);
      reply(res,201,{saved:true});return;
    }
    const staffMatch=/^\/api\/booking\/staff\/([0-9a-f-]{36})$/.exec(pathname);
    if(staffMatch&&req.method==="PATCH"){
      if(!uuid.test(staffMatch[1]))fail(400,"Invalid team member.");
      const body=await readBody(req);
      if(typeof body.active!=="boolean")fail(400,"Choose whether this team member is active.");
      const result=await options.pool.query("UPDATE booking_staff SET active=$3 WHERE id=$1 AND owner_id=$2 RETURNING id",[staffMatch[1],owner,body.active]);
      if(!result.rowCount)fail(404,"Team member not found.");reply(res,200,{saved:true});return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/hours"){
      const body=await readBody(req),staffId=String(body.staff??""),entries=body.hours;
      if(!uuid.test(staffId)||!Array.isArray(entries)||entries.length>14)fail(400,"Choose a team member and valid weekly hours.");
      const {rows:[person]}=await options.pool.query("SELECT id FROM booking_staff WHERE id=$1 AND owner_id=$2",[staffId,owner]);
      if(!person)fail(404,"Team member not found.");
      const normalized=entries.map((entry:Record<string,unknown>)=>({day:Number(entry.day),start:Number(entry.start),end:Number(entry.end)}));
      if(normalized.some(h=>!Number.isInteger(h.day)||h.day<0||h.day>6||!Number.isInteger(h.start)||!Number.isInteger(h.end)||h.start<0||h.end>1440||h.end<=h.start))fail(400,"Check the weekly working hours.");
      for(let day=0;day<7;day++){const ranges=normalized.filter(h=>h.day===day).sort((a,b)=>a.start-b.start);for(let i=1;i<ranges.length;i++)if(ranges[i].start<ranges[i-1].end)fail(400,"Working-hour ranges cannot overlap.");}
      const client=await options.pool.connect();try{await client.query("BEGIN");await client.query("DELETE FROM booking_hours WHERE owner_id=$1 AND staff_id=$2",[owner,staffId]);for(const h of normalized)await client.query("INSERT INTO booking_hours(owner_id,staff_id,weekday,start_minute,end_minute) VALUES($1,$2,$3,$4,$5)",[owner,staffId,h.day,h.start,h.end]);await client.query("COMMIT");}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
      reply(res,200,{saved:true});return;
    }
    const appointmentMatch=/^\/api\/booking\/appointments\/([0-9a-f-]{36})$/.exec(pathname);
    if(appointmentMatch&&req.method==="PATCH"){
      if(!uuid.test(appointmentMatch[1]))fail(400,"Invalid appointment.");
      const body=await readBody(req),status=String(body.status??"");
      if(!statuses.includes(status as typeof statuses[number]))fail(400,"Choose a valid appointment status.");
      const result=await options.pool.query("UPDATE booking_appointments SET status=$3,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id",[appointmentMatch[1],owner,status]);
      if(!result.rowCount)fail(404,"Appointment not found.");reply(res,200,{saved:true});return;
    }
    fail(404,"Booking action not found.");
  }catch(error){
    const status=error instanceof DriveError?error.status:500;
    reply(res,status,{error:error instanceof Error?error.message:"Booking is unavailable."});
  }
  fail(404,"Booking action not found.");
 }catch(error){
  const status=error instanceof DriveError?error.status:((error as {code?:string})?.code==="23505"?409:500);
  const message=status===409?"That booking link or time is already in use.":error instanceof Error?error.message:"Booking is unavailable.";
  reply(res,status,{error:message});
 }
}

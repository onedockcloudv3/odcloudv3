import {randomBytes} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
import {requestSessionHash} from "./accounts.ts";

type Options={pool:Pool;origin:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailRe=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function fail(status:number,message:string):never{throw new DriveError(status,message);}
function reply(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function readBody(req:IncomingMessage){const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const raw=Buffer.concat(chunks).toString("utf8");if(!raw)return {};try{return JSON.parse(raw) as Record<string,unknown>;}catch{fail(400,"Send JSON.");}}
function slugify(value:string){return value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40)||"booking";}
async function ownerFor(pool:Pool,req:IncomingMessage,origin:string){
  const hash=requestSessionHash(req,origin);
  if(!hash)return null;
  const {rows:[user]}=await pool.query("SELECT users.id FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[hash]);
  return user?.id as string|undefined??null;
}
function price(cents:number){return `$${(cents/100).toFixed(2)}`;}

export async function handleBookingRequest(req:IncomingMessage,res:ServerResponse,pathname:string,options:Options){
  try{
    const owner=await ownerFor(options.pool,req,options.origin);
    if(req.method==="GET"&&pathname==="/api/booking/public"){
      const url=new URL(req.url??"",options.origin);
      const slug=String(url.searchParams.get("slug")??"").trim().toLowerCase();
      if(!/^[a-z0-9-]{3,40}$/.test(slug))fail(400,"Booking page not found.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id,slug,business_name,timezone FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const services=(await options.pool.query("SELECT id,name,duration_minutes,price_cents FROM booking_services WHERE owner_id=$1 AND active ORDER BY name",[settings.owner_id])).rows;
      const staff=(await options.pool.query("SELECT id,name FROM booking_staff WHERE owner_id=$1 AND active ORDER BY name",[settings.owner_id])).rows;
      reply(res,200,{business:settings.business_name,slug:settings.slug,timezone:settings.timezone,services,staff});
      return;
    }
    if(req.method==="GET"&&pathname==="/api/booking/slots"){
      const url=new URL(req.url??"",options.origin);
      const slug=String(url.searchParams.get("slug")??"");
      const serviceId=String(url.searchParams.get("service")??"");
      const staffId=String(url.searchParams.get("staff")??"");
      const date=String(url.searchParams.get("date")??"");
      if(!uuid.test(serviceId)||!uuid.test(staffId)||!/^\d{4}-\d{2}-\d{2}$/.test(date))fail(400,"Choose a service, staff member and date.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const {rows:[service]}=await options.pool.query("SELECT duration_minutes FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
      if(!service)fail(404,"Service not found.");
      const weekday=new Date(`${date}T00:00:00Z`).getUTCDay();
      const hours=(await options.pool.query("SELECT start_minute,end_minute FROM booking_hours WHERE owner_id=$1 AND staff_id=$2 AND weekday=$3 ORDER BY start_minute",[settings.owner_id,staffId,weekday])).rows;
      const taken=(await options.pool.query("SELECT starts_at,ends_at FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status='confirmed' AND starts_at::date=$3",[settings.owner_id,staffId,date])).rows;
      const slots:string[]=[];
      for(const block of hours){
        for(let minute=Number(block.start_minute);minute+Number(service.duration_minutes)<=Number(block.end_minute);minute+=Number(service.duration_minutes)){
          const start=new Date(`${date}T00:00:00Z`);
          start.setUTCMinutes(minute);
          const end=new Date(start.getTime()+Number(service.duration_minutes)*60000);
          const overlaps=taken.some(row=>start<new Date(row.ends_at)&&end>new Date(row.starts_at));
          if(!overlaps&&start.getTime()>Date.now())slots.push(start.toISOString());
        }
      }
      reply(res,200,{slots});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/book"){
      const body=await readBody(req);
      const slug=String(body.slug??"").trim().toLowerCase();
      const serviceId=String(body.service??"");
      const staffId=String(body.staff??"");
      const startsAt=String(body.startsAt??"");
      const name=String(body.name??"").trim().slice(0,80);
      const email=String(body.email??"").trim().toLowerCase();
      if(!name||!emailRe.test(email)||!uuid.test(serviceId)||!uuid.test(staffId)||Number.isNaN(Date.parse(startsAt)))fail(400,"Complete every booking field.");
      const {rows:[settings]}=await options.pool.query("SELECT owner_id FROM booking_settings WHERE slug=$1",[slug]);
      if(!settings)fail(404,"Booking page not found.");
      const {rows:[service]}=await options.pool.query("SELECT duration_minutes,price_cents,name FROM booking_services WHERE id=$1 AND owner_id=$2 AND active",[serviceId,settings.owner_id]);
      if(!service)fail(404,"Service not found.");
      const start=new Date(startsAt);
      const end=new Date(start.getTime()+Number(service.duration_minutes)*60000);
      const clash=await options.pool.query("SELECT 1 FROM booking_appointments WHERE owner_id=$1 AND staff_id=$2 AND status='confirmed' AND starts_at<$4 AND ends_at>$3",[settings.owner_id,staffId,start.toISOString(),end.toISOString()]);
      if(clash.rowCount)fail(409,"That time was just taken. Choose another.");
      const token=randomBytes(18).toString("hex");
      const {rows:[saved]}=await options.pool.query("INSERT INTO booking_appointments(owner_id,service_id,staff_id,starts_at,ends_at,customer_name,customer_email,cancel_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,starts_at",[settings.owner_id,serviceId,staffId,start.toISOString(),end.toISOString(),name,email,token]);
      reply(res,201,{id:saved.id,startsAt:saved.starts_at,service:service.name,price:price(Number(service.price_cents)),cancelToken:token});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/cancel"){
      const body=await readBody(req);
      const id=String(body.id??"");
      const token=String(body.token??"");
      if(!uuid.test(id)||!/^[a-f0-9]{36}$/.test(token))fail(400,"Cancellation link is not valid.");
      const updated=await options.pool.query("UPDATE booking_appointments SET status='cancelled' WHERE id=$1 AND cancel_token=$2 AND status='confirmed'",[id,token]);
      if(!updated.rowCount)fail(404,"Appointment not found or already cancelled.");
      reply(res,200,{cancelled:true});
      return;
    }
    if(!owner)fail(401,"Sign in to manage bookings.");
    if(req.method==="GET"&&pathname==="/api/booking"){
      const {rows:[settings]}=await options.pool.query("SELECT slug,business_name,timezone FROM booking_settings WHERE owner_id=$1",[owner]);
      const services=(await options.pool.query("SELECT id,name,duration_minutes,price_cents,active FROM booking_services WHERE owner_id=$1 ORDER BY created_at",[owner])).rows;
      const staff=(await options.pool.query("SELECT id,name,active FROM booking_staff WHERE owner_id=$1 ORDER BY created_at",[owner])).rows;
      const hours=(await options.pool.query("SELECT id,staff_id,weekday,start_minute,end_minute FROM booking_hours WHERE owner_id=$1 ORDER BY weekday,start_minute",[owner])).rows;
      const appointments=(await options.pool.query("SELECT a.id,a.starts_at,a.ends_at,a.customer_name,a.customer_email,a.status,s.name AS service,t.name AS staff FROM booking_appointments a JOIN booking_services s ON s.id=a.service_id JOIN booking_staff t ON t.id=a.staff_id WHERE a.owner_id=$1 ORDER BY a.starts_at DESC LIMIT 100",[owner])).rows;
      reply(res,200,{settings:settings??null,services,staff,hours,appointments,publicPath:settings?`/book/${settings.slug}`:null});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/setup"){
      const body=await readBody(req);
      const business=String(body.business??"").trim().slice(0,80);
      if(business.length<2)fail(400,"Enter a business name.");
      let slug=slugify(String(body.slug??business));
      const existing=await options.pool.query("SELECT slug FROM booking_settings WHERE owner_id=$1",[owner]);
      if(existing.rowCount){
        await options.pool.query("UPDATE booking_settings SET business_name=$2 WHERE owner_id=$1",[owner,business]);
      }else{
        for(let i=0;i<5;i++){
          const taken=await options.pool.query("SELECT 1 FROM booking_settings WHERE slug=$1",[slug]);
          if(!taken.rowCount)break;
          slug=`${slugify(business)}-${i+2}`;
        }
        await options.pool.query("INSERT INTO booking_settings(owner_id,slug,business_name) VALUES($1,$2,$3)",[owner,slug,business]);
      }
      reply(res,200,{saved:true,slug});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/services"){
      const body=await readBody(req);
      const name=String(body.name??"").trim().slice(0,80);
      const duration=Number(body.duration);
      const cents=Math.round(Number(body.price||0)*100);
      if(name.length<2||!Number.isInteger(duration)||duration<5||duration>480||cents<0)fail(400,"Enter a service name, duration and price.");
      await options.pool.query("INSERT INTO booking_services(owner_id,name,duration_minutes,price_cents) VALUES($1,$2,$3,$4)",[owner,name,duration,cents]);
      reply(res,201,{saved:true});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/booking/staff"){
      const body=await readBody(req);
      const name=String(body.name??"").trim().slice(0,80);
      if(name.length<2)fail(400,"Enter a staff name.");
      const {rows:[person]}=await options.pool.query("INSERT INTO booking_staff(owner_id,name) VALUES($1,$2) RETURNING id",[owner,name]);
      for(const day of [1,2,3,4,5])await options.pool.query("INSERT INTO booking_hours(owner_id,staff_id,weekday,start_minute,end_minute) VALUES($1,$2,$3,540,1020)",[owner,person.id,day]);
      reply(res,201,{saved:true});
      return;
    }
    fail(404,"Booking action not found.");
  }catch(error){
    const status=error instanceof DriveError?error.status:500;
    reply(res,status,{error:error instanceof Error?error.message:"Booking is unavailable."});
  }
}

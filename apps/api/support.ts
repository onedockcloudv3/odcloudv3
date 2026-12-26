import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {DriveError} from "./drive.ts";
import {requestSessionHash} from "./accounts.ts";
import {ownerEmail} from "./permissions.ts";

type Options={pool:Pool;origin:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const categories=["Account","Billing","Drive","Music","Booking","Other"];
function fail(status:number,message:string):never{throw new DriveError(status,message);}
function reply(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function readBody(req:IncomingMessage){const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const raw=Buffer.concat(chunks).toString("utf8");if(!raw)return {};try{return JSON.parse(raw) as Record<string,unknown>;}catch{fail(400,"Send JSON.");}}
async function actor(pool:Pool,req:IncomingMessage,origin:string){
  const hash=requestSessionHash(req,origin);
  if(!hash)return null;
  const {rows:[user]}=await pool.query("SELECT users.id,users.email FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[hash]);
  return user?{id:user.id as string,email:user.email as string,staff:ownerEmail(user.email as string)}:null;
}

export async function handleSupportRequest(req:IncomingMessage,res:ServerResponse,pathname:string,options:Options){
  try{
    const user=await actor(options.pool,req,options.origin);
    if(!user)fail(401,"Sign in to use support tickets.");
    if(req.method==="GET"&&pathname==="/api/support/tickets"){
      const rows=user.staff
        ?(await options.pool.query("SELECT t.id,t.subject,t.category,t.priority,t.status,t.updated_at,u.email FROM support_tickets t JOIN users u ON u.id=t.owner_id ORDER BY t.updated_at DESC LIMIT 100")).rows
        :(await options.pool.query("SELECT id,subject,category,priority,status,updated_at FROM support_tickets WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 100",[user.id])).rows;
      reply(res,200,{tickets:rows,staff:user.staff});
      return;
    }
    if(req.method==="GET"&&pathname.startsWith("/api/support/tickets/")){
      const id=pathname.split("/").pop()||"";
      if(!uuid.test(id))fail(400,"Ticket not found.");
      const {rows:[ticket]}=await options.pool.query("SELECT t.*,u.email FROM support_tickets t JOIN users u ON u.id=t.owner_id WHERE t.id=$1 AND ($2 OR t.owner_id=$3)",[id,user.staff,user.id]);
      if(!ticket)fail(404,"Ticket not found.");
      const replies=(await options.pool.query("SELECT r.body,r.staff,r.created_at,u.email FROM support_ticket_replies r JOIN users u ON u.id=r.author_id WHERE r.ticket_id=$1 ORDER BY r.created_at",[id])).rows;
      reply(res,200,{ticket,replies});
      return;
    }
    if(req.method==="POST"&&pathname==="/api/support/tickets"){
      const body=await readBody(req);
      const subject=String(body.subject??"").trim().slice(0,120);
      const category=String(body.category??"Other");
      const priority=["low","normal","high"].includes(String(body.priority))?String(body.priority):"normal";
      const message=String(body.message??"").trim().slice(0,4000);
      const name=String(body.name??"").trim().slice(0,80);
      const email=String(body.email??"").trim().toLowerCase().slice(0,120);
      const app=String(body.app??"General").trim().slice(0,40);
      const reference=String(body.reference??"").trim().slice(0,80);
      const contact=["email","ticket"].includes(String(body.contact))?String(body.contact):"ticket";
      if(subject.length<4||message.length<8||name.length<2||!email.includes("@")||!categories.includes(category))fail(400,"Complete the required ticket fields.");
      const {rows:[ticket]}=await options.pool.query("INSERT INTO support_tickets(owner_id,subject,category,priority,contact_name,contact_email,app,reference,contact_method) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",[user.id,subject,category,priority,name,email,app,reference,contact]);
      await options.pool.query("INSERT INTO support_ticket_replies(ticket_id,author_id,body,staff) VALUES($1,$2,$3,false)",[ticket.id,user.id,message]);
      reply(res,201,{id:ticket.id});
      return;
    }
    if(req.method==="POST"&&pathname.endsWith("/reply")){
      const id=pathname.split("/")[4]||"";
      const body=await readBody(req);
      const message=String(body.message??"").trim().slice(0,4000);
      if(!uuid.test(id)||message.length<2)fail(400,"Write a reply.");
      const {rows:[ticket]}=await options.pool.query("SELECT id,owner_id FROM support_tickets WHERE id=$1 AND ($2 OR owner_id=$3)",[id,user.staff,user.id]);
      if(!ticket)fail(404,"Ticket not found.");
      await options.pool.query("INSERT INTO support_ticket_replies(ticket_id,author_id,body,staff) VALUES($1,$2,$3,$4)",[id,user.id,message,user.staff]);
      await options.pool.query("UPDATE support_tickets SET status=$2,updated_at=now() WHERE id=$1",[id,user.staff?"waiting":"open"]);
      reply(res,201,{saved:true});
      return;
    }
    if(req.method==="POST"&&pathname.endsWith("/status")&&user.staff){
      const id=pathname.split("/")[4]||"";
      const body=await readBody(req);
      const status=String(body.status??"");
      if(!uuid.test(id)||!["open","waiting","resolved","closed"].includes(status))fail(400,"Choose a valid status.");
      await options.pool.query("UPDATE support_tickets SET status=$2,updated_at=now() WHERE id=$1",[id,status]);
      reply(res,200,{saved:true});
      return;
    }
    fail(404,"Support action not found.");
  }catch(error){
    reply(res,error instanceof DriveError?error.status:500,{error:error instanceof Error?error.message:"Support is unavailable."});
  }
}

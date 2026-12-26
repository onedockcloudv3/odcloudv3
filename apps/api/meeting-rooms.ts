import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool} from "pg";
import {randomBytes,createHash} from "node:crypto";
import {requestSessionHash} from "./accounts.ts";
import {connectIceConfig} from "./connect-ice.ts";
type Options={pool:Pool;origin:string};
const send=(res:ServerResponse,status:number,value:unknown)=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(value));};
async function readBody(req:IncomingMessage){const chunks:Buffer[]=[];let size=0;for await(const c of req){size+=c.length;if(size>120000)throw Object.assign(new Error("Request too large"),{status:413});chunks.push(Buffer.from(c));}try{return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string,unknown>}catch{throw Object.assign(new Error("Invalid JSON"),{status:400});}}
const clean=(v:unknown,n:number)=>typeof v==="string"?v.trim().normalize("NFC").slice(0,n):"";
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
export async function handleMeetingRequest(req:IncomingMessage,res:ServerResponse,pathname:string,o:Options){
 try{
  const token=requestSessionHash(req,o.origin);
  const {rows:[session]}=await o.pool.query("SELECT users.id FROM sessions JOIN users ON users.id=sessions.owner_id WHERE sessions.token_hash=$1 AND sessions.expires_at>now() AND users.suspended_at IS NULL",[token]);
  if(!session){send(res,401,{error:"Sign in to use OneDock Meetings."});return;}
  if(req.method!=="GET"&&req.headers.origin!==o.origin){send(res,403,{error:"Same-origin request required."});return;}
  const user=String(session.id),url=new URL(req.url??"/",o.origin),action=pathname.slice("/api/connect/meetings".length);
  if(action==="/ice-servers"&&req.method==="GET"){
   const ice=connectIceConfig();
   send(res,ice.status,ice.body);return;
  }
  if(action==="/rooms"&&req.method==="GET"){
   const {rows}=await o.pool.query("SELECT r.id,r.title,r.room_code,r.scheduled_at,r.status,r.host_id,(r.password_hash IS NOT NULL) AS requires_password,m.role FROM connect_meeting_rooms r JOIN connect_meeting_members m ON m.room_id=r.id AND m.user_id=$1 WHERE r.status<>'ended' AND (r.scheduled_at IS NULL OR r.scheduled_at>now()-interval '1 day') ORDER BY r.scheduled_at NULLS FIRST,r.created_at DESC LIMIT 100",[user]);
   send(res,200,{rooms:rows,userId:user});return;
  }
  if(action==="/rooms"&&req.method==="POST"){
   const b=await readBody(req),title=clean(b.title,120),scheduled=clean(b.scheduledAt,40),password=clean(b.password,128);
   if(!title){send(res,400,{error:"Enter a meeting title."});return;}
   const code=randomBytes(5).toString("hex").toUpperCase();
   const {rows:[room]}=await o.pool.query("INSERT INTO connect_meeting_rooms(host_id,title,room_code,password_hash,scheduled_at,status) VALUES($1,$2,$3,$4,$5,CASE WHEN $5::timestamptz IS NULL THEN 'live' ELSE 'scheduled' END) RETURNING id,title,room_code,scheduled_at,status",[user,title,code,password?hash(password):null,scheduled||null]);
   await o.pool.query("INSERT INTO connect_meeting_members(room_id,user_id,role) VALUES($1,$2,'host')",[room.id,user]);
   send(res,201,{room});return;
  }
  const join=action.match(/^\/([^/]+)\/join$/);
  if(join&&req.method==="POST"){
   const b=await readBody(req),code=clean(b.code,20).toUpperCase(),password=clean(b.password,128);
   const {rows:[room]}=await o.pool.query("SELECT id,host_id,status,password_hash FROM connect_meeting_rooms WHERE id=$1",[join[1]]);
   if(!room||room.status==="ended"){send(res,404,{error:"Meeting not found or has ended."});return;}
   if(room.password_hash&&room.password_hash!==hash(password)){send(res,403,{error:"Meeting password is incorrect."});return;}
   if(code&&code!==String((await o.pool.query("SELECT room_code FROM connect_meeting_rooms WHERE id=$1",[room.id])).rows[0]?.room_code)){send(res,403,{error:"Meeting code is incorrect."});return;}
   await o.pool.query("INSERT INTO connect_meeting_members(room_id,user_id,role,last_seen_at,left_at) VALUES($1,$2,CASE WHEN $2=$3 THEN 'host' ELSE 'participant' END,now(),NULL) ON CONFLICT(room_id,user_id) DO UPDATE SET last_seen_at=now(),left_at=NULL",[room.id,user,room.host_id]);
   await o.pool.query("UPDATE connect_meeting_rooms SET status='live',started_at=COALESCE(started_at,now()) WHERE id=$1",[room.id]);
   send(res,200,{joined:true,roomId:room.id,userId:user});return;
  }
  const roomAction=action.match(/^\/([^/]+)\/(participants|signals|heartbeat|end)$/);
  if(roomAction){const roomId=roomAction[1],op=roomAction[2];
   const {rows:[membership]}=await o.pool.query("SELECT m.role,r.host_id,r.status FROM connect_meeting_members m JOIN connect_meeting_rooms r ON r.id=m.room_id WHERE m.room_id=$1 AND m.user_id=$2 AND m.left_at IS NULL",[roomId,user]);
   if(!membership){send(res,404,{error:"Join this meeting first."});return;}
   if(op==="participants"&&req.method==="GET"){const {rows}=await o.pool.query("SELECT m.user_id,m.role,m.joined_at,m.last_seen_at,u.email AS display_name FROM connect_meeting_members m JOIN users u ON u.id=m.user_id WHERE m.room_id=$1 AND m.left_at IS NULL AND m.last_seen_at>now()-interval '45 seconds' ORDER BY m.role DESC,m.joined_at",[roomId]);send(res,200,{participants:rows});return;}
   if(op==="heartbeat"&&req.method==="POST"){await o.pool.query("UPDATE connect_meeting_members SET last_seen_at=now() WHERE room_id=$1 AND user_id=$2",[roomId,user]);send(res,200,{ok:true});return;}
   if(op==="end"&&req.method==="POST"){if(membership.host_id!==user){send(res,403,{error:"Only the host can end the meeting for everyone."});return;}await o.pool.query("UPDATE connect_meeting_rooms SET status='ended',ended_at=now() WHERE id=$1",[roomId]);await o.pool.query("UPDATE connect_meeting_members SET left_at=now() WHERE room_id=$1 AND left_at IS NULL",[roomId]);send(res,200,{ended:true});return;}
   if(op==="signals"&&req.method==="GET"){const after=Math.max(0,Number(url.searchParams.get("after")||0));const {rows}=await o.pool.query("SELECT id,sender_id,recipient_id,kind,payload,created_at FROM connect_meeting_signals WHERE room_id=$1 AND id>$2 AND created_at>now()-interval '30 minutes' AND (recipient_id IS NULL OR recipient_id=$3) ORDER BY id LIMIT 100",[roomId,after,user]);send(res,200,{signals:rows});return;}
   if(op==="signals"&&req.method==="POST"){const b=await readBody(req),kind=clean(b.kind,12),recipient=clean(b.to,64),payload=b.payload&&typeof b.payload==="object"?JSON.stringify(b.payload):"{}";if(!["offer","answer","ice","chat","leave","mute","screen"].includes(kind)||payload.length>30000){send(res,400,{error:"Invalid meeting signal."});return;}if(recipient){const {rowCount}=await o.pool.query("SELECT 1 FROM connect_meeting_members WHERE room_id=$1 AND user_id=$2 AND left_at IS NULL",[roomId,recipient]);if(!rowCount){send(res,404,{error:"Participant not found."});return;}}await o.pool.query("INSERT INTO connect_meeting_signals(room_id,sender_id,recipient_id,kind,payload) VALUES($1,$2,$3,$4,$5::jsonb)",[roomId,user,recipient||null,kind,payload]);if(kind==="leave")await o.pool.query("UPDATE connect_meeting_members SET left_at=now() WHERE room_id=$1 AND user_id=$2",[roomId,user]);send(res,201,{sent:true});return;}
  }
  send(res,405,{error:"Method not allowed."});
 }catch(error){const status=Number((error as any)?.status)||500;if(status>=500)console.error("OneDock Meetings request failed",error);send(res,status,{error:status===500?"Meetings are temporarily unavailable.":String((error as any)?.message||"Request failed.")});}
}

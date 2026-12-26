import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {Pool,PoolClient} from "pg";
import type {FileStorage} from "./drive-files.ts";
import type {AccountOptions} from "./accounts.ts";
import {requestSessionHash,MailDeliveryError} from "./accounts.ts";
import {sessionPolicy,enforceAccount} from "./account-controls.ts";
import {DriveError,folderId,listFolders} from "./drive.ts";


const MAX_PDF=25*1024*1024,MAX_RECIPIENTS=100,ZERO="0".repeat(64);
type SignStorage=FileStorage & {download(key:string):Promise<Uint8Array>};
function hasSignDownload(storage:FileStorage|undefined):storage is SignStorage{return typeof storage?.download==="function";}
type Options={pool:Pool;storage?:FileStorage;origin:string;auditKey:Buffer;sendSignInvitation?:AccountOptions["sendSignInvitation"]};
type AuditEvent={envelope_id:string;sequence:string|number;event_type:string;actor_type:string;actor_id:string|null;occurred_at:string|Date;ip_hash:string|null;user_agent:string|null;metadata:Record<string,unknown>;previous_hash:string;event_hash:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailRe=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
function fail(status:number,message:string):never{throw new DriveError(status,message);}
function reply(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
function recipientCookie(req:IncomingMessage,origin:string){const name=origin.startsWith("https:")?"__Host-onedock_sign":"onedock_sign";return req.headers.cookie?.split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="))?.slice(name.length+1)??"";}
async function appendRecipientEvent(db:PoolClient,owner:string,envelope:string,recipient:string,event:string,req:IncomingMessage,metadata:Record<string,unknown>,key:Buffer){
 const {rows:[last]}=await db.query("SELECT sequence,event_hash FROM sign_events WHERE envelope_id=$1 ORDER BY sequence DESC LIMIT 1",[envelope]);
 const seq=Number(last?.sequence??0)+1,previous=last?.event_hash??ZERO,at=new Date().toISOString();
 const ip=req.socket.remoteAddress??"",ipHash=ip?digest(ip):null,agent=typeof req.headers["user-agent"]==="string"?req.headers["user-agent"].slice(0,500):null;
 const hash=auditHash(key,previous,envelope,seq,event,"recipient",recipient,at,ipHash,agent,metadata);
 await db.query("INSERT INTO sign_events(owner_id,envelope_id,sequence,event_type,actor_type,actor_id,occurred_at,ip_hash,user_agent,metadata,previous_hash,event_hash) VALUES($1,$2,$3,$4,'recipient',$5,$6,$7,$8,$9::jsonb,$10,$11)",
 [owner,envelope,seq,event,recipient,at,ipHash,agent,JSON.stringify(metadata),previous,hash]);
}
async function jsonBody(req:IncomingMessage,max=32768){
 const chunks:Buffer[]=[];let size=0;
 for await(const c of req){const b=Buffer.from(c);size+=b.length;if(size>max)fail(413,"Request too large.");chunks.push(b);}
 try{const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(!v||typeof v!=="object"||Array.isArray(v))fail(400,"Invalid request.");return v as Record<string,unknown>;}
 catch(e){if(e instanceof DriveError)throw e;fail(400,"Invalid JSON.");}
}
async function pdfBody(req:IncomingMessage){
 if(req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase()!=="application/pdf")fail(415,"Upload a PDF document.");
 const expected=Number(req.headers["content-length"]);if(!Number.isSafeInteger(expected)||expected<1)fail(411,"Document size is required.");
 if(expected>MAX_PDF)fail(413,"PDF documents must be 25 MB or smaller.");
 const chunks:Buffer[]=[];let size=0;for await(const c of req){const b=Buffer.from(c);size+=b.length;if(size>MAX_PDF)fail(413,"PDF documents must be 25 MB or smaller.");chunks.push(b);}
 if(size!==expected)fail(400,"Upload size mismatch.");const bytes=Buffer.concat(chunks);
 if(bytes.length<8||bytes.subarray(0,5).toString()!=="%PDF-")fail(415,"The file is not a PDF.");
 return bytes;
}
function stableJson(value:unknown):string{
 if(Array.isArray(value))return "["+value.map(stableJson).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.keys(value as object).sort().map(k=>JSON.stringify(k)+":"+stableJson((value as Record<string,unknown>)[k])).join(",")+"}";
 return JSON.stringify(value)??"null";
}
export function signAuditHash(key:Buffer,previous:string,envelope:string,sequence:number,event:string,actor:string,actorId:string|null,at:string,ip:string|null,agent:string|null,metadata:Record<string,unknown>){
 const auditKey=createHmac("sha256",key).update("onedock-sign-audit-v1").digest();
 return createHmac("sha256",auditKey).update([previous,envelope,String(sequence),event,actor,actorId??"",at,ip??"",agent??"",stableJson(metadata)].join("\n")).digest("hex");
}
const auditHash=signAuditHash;
export function verifySignAuditChain(events:AuditEvent[],key:Buffer){
 let previous=ZERO;
 for(let i=0;i<events.length;i++){
  const e=events[i],at=new Date(e.occurred_at).toISOString();
  if(Number(e.sequence)!==i+1||e.previous_hash!==previous)return false;
  const expected=auditHash(key,previous,e.envelope_id,i+1,e.event_type,e.actor_type,e.actor_id,at,e.ip_hash,e.user_agent,e.metadata??{});
  const a=Buffer.from(expected,"hex"),b=Buffer.from(e.event_hash,"hex");if(a.length!==b.length||!timingSafeEqual(a,b))return false;previous=e.event_hash;
 }
 return true;
}
async function tx<T>(pool:Pool,fn:(db:PoolClient)=>Promise<T>){const db=await pool.connect();try{await db.query("BEGIN");const v=await fn(db);await db.query("COMMIT");return v;}catch(e){await db.query("ROLLBACK").catch(()=>{});throw e;}finally{db.release();}}
async function appendEvent(db:PoolClient,owner:string,envelope:string,event:string,req:IncomingMessage,metadata:Record<string,unknown>,key:Buffer){
 const {rows:[last]}=await db.query("SELECT sequence,event_hash FROM sign_events WHERE envelope_id=$1 ORDER BY sequence DESC LIMIT 1",[envelope]);
 const seq=Number(last?.sequence??0)+1,previous=last?.event_hash??ZERO,at=new Date().toISOString();
 const ip=req.socket.remoteAddress??"",ipHash=ip?digest(ip):null,agent=typeof req.headers["user-agent"]==="string"?req.headers["user-agent"].slice(0,500):null;
 const hash=auditHash(key,previous,envelope,seq,event,"account",owner,at,ipHash,agent,metadata);
 await db.query("INSERT INTO sign_events(owner_id,envelope_id,sequence,event_type,actor_type,actor_id,occurred_at,ip_hash,user_agent,metadata,previous_hash,event_hash) VALUES($1,$2,$3,$4,'account',$1,$5,$6,$7,$8::jsonb,$9,$10)",
 [owner,envelope,seq,event,at,ipHash,agent,JSON.stringify(metadata),previous,hash]);
}
export function issueSignRecipientToken(){return randomBytes(32).toString("base64url");}
export async function storeSignRecipientToken(db:PoolClient,recipientId:string,token:string,expiresAt:Date){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(token))throw new Error("Invalid recipient credential.");
 const result=await db.query("UPDATE sign_recipients SET token_hash=$1,token_expires_at=$2 WHERE id=$3 AND status IN ('pending','ready')",[digest(token),expiresAt,recipientId]);if(!result.rowCount)throw new Error("Recipient cannot receive an access token.");
}
export async function authenticateSignRecipient(pool:Pool,token:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(token))return null;
 const {rows:[r]}=await pool.query("SELECT r.id,r.owner_id,r.envelope_id,r.name,r.email,r.role,r.signing_order,r.status,e.status AS envelope_status,e.signing_mode,e.expires_at FROM sign_recipients r JOIN sign_envelopes e ON e.id=r.envelope_id AND e.owner_id=r.owner_id WHERE r.token_hash=$1 AND r.token_expires_at>now() AND (e.expires_at IS NULL OR e.expires_at>now())",[digest(token)]);
 if(!r||!["sent","viewed","partially_signed"].includes(r.envelope_status))return null;return r;
}
export async function createSignRecipientSession(pool:Pool,credential:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(credential))return null;
 const session=randomBytes(32).toString("base64url"),tokenHash=digest(credential);
 return tx(pool,async db=>{
  const {rows:[recipient]}=await db.query("SELECT r.id,r.name,r.role,r.status,r.signing_order,r.token_expires_at,r.envelope_id,e.status AS envelope_status,e.signing_mode,e.expires_at FROM sign_recipients r JOIN sign_envelopes e ON e.id=r.envelope_id AND e.owner_id=r.owner_id WHERE r.token_hash=$1 AND r.token_expires_at>now() AND (e.expires_at IS NULL OR e.expires_at>now()) AND e.status IN ('sent','viewed','partially_signed') FOR UPDATE OF r",[tokenHash]);
  if(!recipient)return null;
  await db.query("UPDATE sign_recipients SET token_hash=NULL,token_expires_at=NULL,authenticated_at=now() WHERE id=$1",[recipient.id]);
  const {rows:[saved]}=await db.query("INSERT INTO sign_recipient_sessions(recipient_id,token_hash,expires_at) VALUES($1,$2,LEAST(now()+interval '1 hour',$3)) RETURNING expires_at",[recipient.id,digest(session),recipient.token_expires_at]);
  return saved?{session,recipient,expiresAt:saved.expires_at}:null;
 });
}

export async function readSignRecipientSession(pool:Pool,session:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(session))return null;
 const hash=digest(session);
 const {rows:[recipient]}=await pool.query("SELECT r.id,r.name,r.email,r.role,r.status,r.signing_order,e.id AS envelope_id,e.title,e.message,e.status AS envelope_status,e.signing_mode,e.created_at,COALESCE(NULLIF(up.display_name,''),NULLIF(u.display_name,''),u.email) AS sender_name,u.email AS sender_email FROM sign_recipient_sessions s JOIN sign_recipients r ON r.id=s.recipient_id JOIN sign_envelopes e ON e.id=r.envelope_id AND e.owner_id=r.owner_id JOIN users u ON u.id=e.owner_id LEFT JOIN user_profiles up ON up.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now() AND (e.expires_at IS NULL OR e.expires_at>now()) AND e.status IN ('sent','viewed','partially_signed','completed')",[hash]);
 if(!recipient)return null;
 await pool.query("UPDATE sign_recipient_sessions SET last_used_at=now() WHERE token_hash=$1",[hash]);
 return recipient;
}

export async function recipientMaySign(pool:Pool,recipientId:string){
 const {rows:[r]}=await pool.query("SELECT r.envelope_id,r.signing_order,r.role,r.status,e.signing_mode,e.status AS envelope_status,(e.expires_at IS NOT NULL AND e.expires_at<=now()) AS expired FROM sign_recipients r JOIN sign_envelopes e ON e.id=r.envelope_id AND e.owner_id=r.owner_id WHERE r.id=$1",[recipientId]);
 if(!r||!["sent","viewed","partially_signed"].includes(r.envelope_status)||r.expired||r.role==="cc"||["signed","declined","skipped"].includes(r.status))return false;
 if(r.signing_mode==="parallel")return true;
 const {rowCount}=await pool.query("SELECT 1 FROM sign_recipients WHERE envelope_id=$1 AND role<>'cc' AND signing_order<$2 AND status NOT IN ('signed','skipped') LIMIT 1",[r.envelope_id,r.signing_order]);return !rowCount;
}
export async function handleSignRequest(req:IncomingMessage,res:ServerResponse,path:string,options:Options){
 const {pool,storage,origin,auditKey,sendSignInvitation}=options
 try{
  if(path==="/api/sign/recipient/authenticate"&&req.method==="POST"){
   if(req.headers.origin&&req.headers.origin!==origin){reply(res,403,{error:"Request origin could not be verified."});return true;}
   const body=await jsonBody(req,4096),credential=typeof body.token==="string"?body.token:"";
   const ipHash=digest(req.socket.remoteAddress??"unknown");
   const {rows:[rate]}=await pool.query("INSERT INTO account_rate_limits(key,hits,expires_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN account_rate_limits.expires_at<=now() THEN 1 ELSE LEAST(account_rate_limits.hits+1,20) END,expires_at=CASE WHEN account_rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE account_rate_limits.expires_at END RETURNING hits",["sign:recipient-auth:"+ipHash]);
   if(Number(rate.hits)>10){reply(res,429,{error:"Too many attempts. Please try again later."});return true;}
   const result=await createSignRecipientSession(pool,credential);if(!result){reply(res,401,{error:"This signing link is invalid or has expired."});return true;}
   const cookie=origin.startsWith("https:")?"__Host-onedock_sign":"onedock_sign";
   res.setHeader("Set-Cookie",cookie+"="+result.session+"; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600"+(origin.startsWith("https:")?"; Secure":""));
   reply(res,200,{ok:true,recipient:{name:result.recipient.name,role:result.recipient.role,status:result.recipient.status,signingOrder:result.recipient.signing_order},envelope:{id:result.recipient.envelope_id,signingMode:result.recipient.signing_mode}});return true;
  }
  if(path==="/api/sign/recipient/session"&&req.method==="GET"){
   const cookie=origin.startsWith("https:")?"__Host-onedock_sign":"onedock_sign",raw=recipientCookie(req,origin);
   const recipient=await readSignRecipientSession(pool,raw);if(!recipient){reply(res,401,{error:"Recipient session has expired."});return true;}
   reply(res,200,{recipient:{name:recipient.name,email:recipient.email,role:recipient.role,status:recipient.status,signingOrder:recipient.signing_order},sender:{name:recipient.sender_name,email:recipient.sender_email},envelope:{id:recipient.envelope_id,title:recipient.title,message:recipient.message,status:recipient.envelope_status,signingMode:recipient.signing_mode,createdAt:recipient.created_at}});return true;
  }
  if(path==="/api/sign/recipient/logout"&&req.method==="POST"){
   const cookie=origin.startsWith("https:")?"__Host-onedock_sign":"onedock_sign",raw=req.headers.cookie?.split(";").map(v=>v.trim()).find(v=>v.startsWith(cookie+"="))?.slice(cookie.length+1)??"";
   if(/^[A-Za-z0-9_-]{40,60}$/.test(raw))await pool.query("DELETE FROM sign_recipient_sessions WHERE token_hash=$1",[digest(raw)]);
   res.setHeader("Set-Cookie",cookie+"=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"+(origin.startsWith("https:")?"; Secure":""));reply(res,200,{ok:true});return true;
  }
  if(path==="/api/sign/recipient/document"&&req.method==="GET"){
   if(!hasSignDownload(storage))fail(503,"Private document storage is not configured.");
   const signStorage=storage;
   const recipient=await readSignRecipientSession(pool,recipientCookie(req,origin));
   if(!recipient){reply(res,401,{error:"Recipient session has expired."});return true;}
   const document=await tx(pool,async db=>{
    const {rows:[e]}=await db.query("SELECT e.id,e.owner_id,e.status,e.document_key,e.document_name,e.expires_at,r.id AS recipient_id,r.status AS recipient_status,r.role FROM sign_envelopes e JOIN sign_recipients r ON r.envelope_id=e.id AND r.owner_id=e.owner_id WHERE e.id=$1 AND r.id=$2 FOR UPDATE OF e,r",[recipient.envelope_id,recipient.id]);
    if(!e||!["sent","viewed","partially_signed","completed"].includes(e.status)||(e.expires_at&&new Date(e.expires_at).getTime()<=Date.now()))fail(410,"This signing request is no longer available.");
    if(!e.document_key)fail(404,"The document is unavailable.");
    if(e.recipient_status!=="viewed"&&e.recipient_status!=="signed"){
     await db.query("UPDATE sign_recipients SET status=CASE WHEN status IN ('pending','ready') THEN 'viewed' ELSE status END,viewed_at=COALESCE(viewed_at,now()) WHERE id=$1",[e.recipient_id]);
     if(e.status==="sent")await db.query("UPDATE sign_envelopes SET status='viewed',updated_at=now() WHERE id=$1",[e.id]);
     await appendRecipientEvent(db,e.owner_id,e.id,e.recipient_id,"recipient.viewed",req,{role:e.role},auditKey);
    }
    const {rows:[latest]}=await db.query("SELECT signed_document_key,signed_sha256 FROM sign_signatures WHERE envelope_id=$1 ORDER BY signed_at DESC,id DESC LIMIT 1",[e.id]);
    return {key:latest?.signed_document_key??e.document_key,expectedSha:latest?.signed_sha256??null};
   });
   const bytes=await signStorage.download(document.key);if(document.expectedSha&&createHash("sha256").update(bytes).digest("hex")!==String(document.expectedSha).trim())fail(409,"The stored signed document failed its integrity check.");res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition",'inline; filename="onedock-document.pdf"');res.setHeader("Cache-Control","no-store, private");res.setHeader("X-Content-Type-Options","nosniff");res.end(Buffer.from(bytes));return true;
  }
  if(path==="/api/sign/recipient/download"&&req.method==="GET"){
   if(!hasSignDownload(storage))fail(503,"Private document storage is not configured.");
   const recipient=await readSignRecipientSession(pool,recipientCookie(req,origin));
   if(!recipient){reply(res,401,{error:"Recipient session has expired."});return true;}
   if(recipient.envelope_status!=="completed")fail(409,"The signed document will be available when every required recipient has completed signing.");
   const {rows:[artifact]}=await pool.query("SELECT s.signed_document_key,s.signed_sha256 FROM sign_signatures s JOIN sign_envelopes e ON e.id=s.envelope_id AND e.owner_id=s.owner_id WHERE e.id=$1 ORDER BY s.signed_at DESC,s.id DESC LIMIT 1",[recipient.envelope_id]);
   if(!artifact)fail(404,"The completed signed document is unavailable.");
   const bytes=await storage.download(artifact.signed_document_key);
   if(createHash("sha256").update(bytes).digest("hex")!==String(artifact.signed_sha256).trim())fail(409,"The signed document failed its integrity check.");
   res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition",'attachment; filename="OneDock-Signed-Document.pdf"');res.setHeader("Cache-Control","no-store, private");res.setHeader("X-Content-Type-Options","nosniff");res.end(Buffer.from(bytes));return true;
  }
  if(path==="/api/sign/recipient/sign"&&req.method==="POST"){
   if(!hasSignDownload(storage))fail(503,"Private document storage is not configured.");
   const signStorage=storage;
   if(req.headers.origin!==origin){reply(res,403,{error:"Request origin could not be verified."});return true;}
   const recipient=await readSignRecipientSession(pool,recipientCookie(req,origin));
   if(!recipient){reply(res,401,{error:"Recipient session has expired."});return true;}
   const body=await jsonBody(req,512*1024),typedName=typeof body.typedName==="string"?body.typedName.trim().normalize("NFC"):"",method=body.method==="drawn"?"drawn":"typed",consent=body.consent===true;
   if(!consent)fail(400,"Confirm that you have reviewed the document and agree to sign electronically.");
   if(!typedName||typedName.length>120||/[\x00-\x1f\x7f]/.test(typedName)||typedName.toLocaleLowerCase("en-GB")!==String(recipient.name).normalize("NFC").toLocaleLowerCase("en-GB"))fail(400,"Enter your name exactly as shown in the invitation to confirm your signature.");
   let signatureImage:Uint8Array|undefined;
   if(method==="drawn"){
    const data=typeof body.signatureDataUrl==="string"?body.signatureDataUrl:"",match=/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    if(!match)fail(400,"Draw your signature before continuing.");
    signatureImage=Buffer.from(match[1],"base64");
    if(signatureImage.length<64||signatureImage.length>180*1024)fail(413,"The drawn signature is too large. Please clear it and sign again.");
   }
   let uploadedKey:string|null=null;
   try{
    const result=await tx(pool,async db=>{
     const {rows:[e]}=await db.query("SELECT e.id,e.owner_id,e.title,e.status,e.document_key,e.document_sha256,e.signing_mode,e.expires_at,r.id AS recipient_id,r.name,r.role,r.status AS recipient_status,r.signing_order FROM sign_envelopes e JOIN sign_recipients r ON r.envelope_id=e.id AND r.owner_id=e.owner_id WHERE e.id=$1 AND r.id=$2 FOR UPDATE OF e,r",[recipient.envelope_id,recipient.id]);
     if(!e||!["sent","viewed","partially_signed"].includes(e.status)||(e.expires_at&&new Date(e.expires_at).getTime()<=Date.now()))fail(410,"This signing request is no longer available.");
     if(!["signer","witness","approver"].includes(e.role)||["signed","declined","skipped"].includes(e.recipient_status))fail(409,"This recipient cannot sign this request.");
     if(!e.document_key||!e.document_sha256)fail(409,"The source document is unavailable.");
     const earlier=await db.query("SELECT 1 FROM sign_recipients WHERE envelope_id=$1 AND role<>'cc' AND signing_order<$2 AND status NOT IN ('signed','skipped') LIMIT 1",[e.id,e.signing_order]);
     if(e.signing_mode==="sequential"&&earlier.rowCount)fail(409,"Another recipient must sign before you.");
     const {rows:[prior]}=await db.query("SELECT signed_document_key,signed_sha256 FROM sign_signatures WHERE envelope_id=$1 ORDER BY signed_at DESC,id DESC LIMIT 1",[e.id]);
     const source=await signStorage.download(prior?.signed_document_key??e.document_key),expectedSource=String(prior?.signed_sha256??e.document_sha256).trim();
     if(createHash("sha256").update(source).digest("hex")!==expectedSource)fail(409,"The stored document failed its integrity check.");
     if(source.byteLength>MAX_PDF)fail(413,"The document is too large to sign.");
     const pdf=await PDFDocument.load(source,{ignoreEncryption:false,throwOnInvalidObject:true}),font=await pdf.embedFont(StandardFonts.Helvetica),page=pdf.addPage([595.28,841.89]);
     page.drawText("OneDock Sign - Signature record",{x:48,y:770,size:18,font,color:rgb(.08,.15,.24)});
     page.drawText("Document: "+String(e.title).slice(0,100),{x:48,y:725,size:11,font});
     page.drawText("Signed by: "+typedName,{x:48,y:680,size:14,font});
     page.drawText("Recipient role: "+e.role,{x:48,y:652,size:11,font});
     page.drawText("Date (UTC): "+new Date().toISOString(),{x:48,y:626,size:10,font});
     page.drawText("Signature method: "+method,{x:48,y:600,size:10,font});
     if(signatureImage){const image=await pdf.embedPng(signatureImage),scale=Math.min(210/image.width,58/image.height,1);page.drawImage(image,{x:48,y:520,width:image.width*scale,height:image.height*scale});}
     else page.drawText(typedName,{x:48,y:548,size:24,font:await pdf.embedFont(StandardFonts.TimesRomanItalic)});
     page.drawText("Envelope reference: "+e.id,{x:48,y:490,size:9,font});
     const signed=Buffer.from(await pdf.save()),sha=createHash("sha256").update(signed).digest("hex");
     if(signed.length>50*1024*1024)fail(413,"The signed document exceeds the storage limit.");
     uploadedKey="sign/"+e.owner_id+"/"+e.id+"/signed-"+randomBytes(16).toString("hex")+".pdf";
     await signStorage.upload(uploadedKey,signed);
     const ip=req.socket.remoteAddress??"",ipHash=ip?digest(ip):null,agent=typeof req.headers["user-agent"]==="string"?req.headers["user-agent"].slice(0,500):null;
     await db.query("INSERT INTO sign_signatures(owner_id,envelope_id,recipient_id,signer_name,signer_role,signature_method,signed_at,source_sha256,signed_document_key,signed_sha256,signed_document_bytes,ip_hash,user_agent) VALUES($1,$2,$3,$4,$5,$6,now(),$7,$8,$9,$10,$11,$12)",
      [e.owner_id,e.id,e.recipient_id,typedName,e.role,method,e.document_sha256,uploadedKey,sha,signed.length,ipHash,agent]);
     await db.query("UPDATE sign_recipients SET status='signed',signed_at=now() WHERE id=$1",[e.recipient_id]);
     const {rows:[remaining]}=await db.query("SELECT count(*)::int AS total FROM sign_recipients WHERE envelope_id=$1 AND role<>'cc' AND status NOT IN ('signed','skipped')",[e.id]);
     const nextStatus=Number(remaining.total)===0?"completed":"partially_signed";
     await db.query("UPDATE sign_envelopes SET status=$1,completed_at=CASE WHEN $1='completed' THEN now() ELSE completed_at END,updated_at=now() WHERE id=$2",[nextStatus,e.id]);
     await appendRecipientEvent(db,e.owner_id,e.id,e.recipient_id,"recipient.signed",req,{role:e.role,method,consent:true,signedSha256:sha,sourceSha256:e.document_sha256},auditKey);
     return {envelopeId:e.id,status:nextStatus,signedSha256:sha,bytes:signed.length};
    });
    reply(res,200,{ok:true,signature:result});
   }catch(error){if(uploadedKey)await storage.remove(uploadedKey).catch(()=>{});throw error;}
   return true;
  }
  const policy=await sessionPolicy(pool,requestSessionHash(req,origin));
  if(!policy?.owner_id){reply(res,401,{error:"Sign in to use OneDock Sign."});return true;}
  const owner=policy.owner_id;
  const {rows:[signSub]}=await pool.query("SELECT 1 FROM life_sign_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[owner]);
  const premium=!!signSub;
  enforceAccount(policy,"sign",req.method,["sign"]);
  if(path==="/api/sign/usage"&&req.method==="GET"){
   const {rows:[usage]}=await pool.query("SELECT count(*)::int AS used FROM sign_envelopes WHERE owner_id=$1 AND status IN ('sent','viewed','partially_signed','completed') AND created_at>=date_trunc('month',now()) AND created_at<date_trunc('month',now())+interval '1 month'",[owner]);
   reply(res,200,{plan:premium?"premium":"free",used:premium?0:Number(usage.used),limit:premium?null:1,remaining:premium?null:Math.max(0,1-Number(usage.used)),periodEndsAt:premium?null:new Date(new Date().getFullYear(),new Date().getMonth()+1,1).toISOString()});return true;
  }
  if(req.method!=="GET"&&req.headers.origin&&req.headers.origin!==origin){reply(res,403,{error:"Request origin could not be verified."});return true;}
  if(path==="/api/sign/drive-folders"&&req.method==="GET"){
   enforceAccount(policy,"drive",req.method,["drive"]);
   const query=new URLSearchParams(req.url?.split("?")[1]);
   reply(res,200,await listFolders(pool,owner,query));return true;
  }
  if(path==="/api/sign/drive-files"&&req.method==="GET"){
   enforceAccount(policy,"drive",req.method,["drive"]);
   const query=new URLSearchParams(req.url?.split("?")[1]);
   const folder=query.has("folder")?folderId(query.get("folder")):null;
   const term=(query.get("q")||"").trim().normalize("NFC");
   if([...term].length>200||term.includes("\0"))fail(400,"Enter a search of up to 200 characters.");
   const result=await pool.query(
    "SELECT f.id,f.name,latest.bytes,latest.updated_at,f.folder_id,COALESCE(parent.name,'My Drive') AS folder_name FROM files f JOIN LATERAL (SELECT o.bytes,o.provider,v.created_at AS updated_at FROM file_versions v JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id WHERE v.owner_id=f.owner_id AND v.file_id=f.id ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1) latest ON true LEFT JOIN folders parent ON parent.owner_id=f.owner_id AND parent.id=f.folder_id WHERE f.owner_id=$1 AND f.deleted_at IS NULL AND latest.provider='r2' AND lower(f.name) LIKE '%'||lower($2)||'%' AND ($3::uuid IS NULL OR f.folder_id=$3) AND right(lower(f.name),4)='.pdf' ORDER BY lower(f.name),f.id LIMIT 100",
    [owner,term,folder]
   );
   reply(res,200,{files:result.rows});return true;
  }
  if(path==="/api/sign/templates"&&req.method==="GET"){
   const {rows}=await pool.query("SELECT id,name,description,message,signing_mode,created_at,updated_at FROM sign_templates WHERE owner_id=$1 ORDER BY updated_at DESC,id LIMIT 100",[owner]);
   reply(res,200,{templates:rows});return true;
  }
  if(path==="/api/sign/templates"&&req.method==="POST"){
   const b=await jsonBody(req),name=typeof b.name==="string"?b.name.trim():"",description=typeof b.description==="string"?b.description.trim():"",message=typeof b.message==="string"?b.message.trim():"",mode=String(b.signingMode??"parallel");
   if(!name||name.length>120||description.length>300||message.length>2000||!["parallel","sequential"].includes(mode))fail(400,"Check the template name, description, message and signing mode.");
   const {rows:[template]}=await pool.query("INSERT INTO sign_templates(owner_id,name,description,message,signing_mode) VALUES($1,$2,$3,$4,$5) RETURNING id,name,description,message,signing_mode,created_at,updated_at",[owner,name,description,message,mode]);
   reply(res,201,{template});return true;
  }
  const templateRoute=/^\/api\/sign\/templates\/([0-9a-f-]{36})$/.exec(path);
  if(templateRoute&&uuid.test(templateRoute[1])){
   const id=templateRoute[1].toLowerCase();
   if(req.method==="PATCH"){
    const b=await jsonBody(req),name=typeof b.name==="string"?b.name.trim():"",description=typeof b.description==="string"?b.description.trim():"",message=typeof b.message==="string"?b.message.trim():"",mode=String(b.signingMode??"parallel");
    if(!name||name.length>120||description.length>300||message.length>2000||!["parallel","sequential"].includes(mode))fail(400,"Check the template name, description, message and signing mode.");
    const {rows:[template]}=await pool.query("UPDATE sign_templates SET name=$1,description=$2,message=$3,signing_mode=$4,updated_at=now() WHERE owner_id=$5 AND id=$6 RETURNING id,name,description,message,signing_mode,created_at,updated_at",[name,description,message,mode,owner,id]);
    if(!template)fail(404,"Template not found.");reply(res,200,{template});return true;
   }
   if(req.method==="DELETE"){
    const {rowCount}=await pool.query("DELETE FROM sign_templates WHERE owner_id=$1 AND id=$2",[owner,id]);if(!rowCount)fail(404,"Template not found.");reply(res,200,{ok:true});return true;
   }
  }
  if(path==="/api/sign/envelopes"&&req.method==="GET"){
   const {rows}=await pool.query("SELECT e.id,e.title,e.status,e.document_name,e.document_sha256,e.document_bytes,e.document_pages,e.signing_mode,e.expires_at,e.created_at,e.updated_at,count(r.id)::int AS recipient_count,count(r.id) FILTER(WHERE r.status='signed')::int AS signed_count FROM sign_envelopes e LEFT JOIN sign_recipients r ON r.owner_id=e.owner_id AND r.envelope_id=e.id WHERE e.owner_id=$1 GROUP BY e.id ORDER BY e.updated_at DESC LIMIT 100",[owner]);
   reply(res,200,{envelopes:rows});return true;
  }
  if(path==="/api/sign/envelopes"&&req.method==="POST"){
   const b=await jsonBody(req),title=typeof b.title==="string"?b.title.trim():"",message=typeof b.message==="string"?b.message.trim():"",mode=b.signingMode??"parallel";
   if(!title||title.length>160||message.length>2000)fail(400,"Enter a title and a message up to 2,000 characters.");
   if(!["parallel","sequential"].includes(String(mode)))fail(400,"Choose a valid signing mode.");
   if(!Array.isArray(b.recipients)||b.recipients.length<1||b.recipients.length>MAX_RECIPIENTS)fail(400,"Add between 1 and 100 recipients.");
   const recipients=b.recipients.map((v,i)=>{if(!v||typeof v!=="object")fail(400,"Invalid recipient.");const x=v as Record<string,unknown>,name=typeof x.name==="string"?x.name.trim():"",email=typeof x.email==="string"?x.email.trim().toLowerCase():"",role=x.role??"signer",order=Number.isSafeInteger(x.order)?Number(x.order):i+1;if(!name||name.length>120||!emailRe.test(email)||email.length>254||!["signer","witness","approver","cc"].includes(String(role))||order<1||order>MAX_RECIPIENTS)fail(400,"Check recipient details and roles.");return {name,email,role:String(role),order};}).sort((a,b)=>a.order-b.order);
   if(new Set(recipients.map(r=>r.order)).size!==recipients.length)fail(400,"Each recipient needs a unique order.");
   const expires=b.expiresAt?new Date(String(b.expiresAt)):null;if(expires&&(!Number.isFinite(expires.getTime())||expires.getTime()<Date.now()+60000||expires.getTime()>Date.now()+365*86400000))fail(400,"Expiry must be between one minute and one year from now.");
   const envelope=await tx(pool,async db=>{
    const {rows:[e]}=await db.query("INSERT INTO sign_envelopes(owner_id,title,signing_mode,message,expires_at) VALUES($1,$2,$3,$4,$5) RETURNING id,title,status,signing_mode,expires_at,created_at",[owner,title,mode,message,expires]);
    for(const r of recipients)await db.query("INSERT INTO sign_recipients(owner_id,envelope_id,name,email,role,signing_order) VALUES($1,$2,$3,$4,$5,$6)",[owner,e.id,r.name,r.email,r.role,r.order]);
    await appendEvent(db,owner,e.id,"envelope.created",req,{recipientCount:recipients.length,signingMode:mode},auditKey);return e;
   });reply(res,201,{envelope});return true;
  }
  const upload=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/document$/.exec(path);
  if(upload&&req.method==="PUT"){
   if(!storage)fail(503,"Private document storage is not configured.");
   if(!uuid.test(upload[1]))fail(400,"Invalid envelope ID.");
   const id=upload[1].toLowerCase(),rawName=String(req.headers["x-onedock-document-name"]??"document.pdf");
   let name;try{name=decodeURIComponent(rawName).trim().normalize("NFC");}catch{fail(400,"Invalid file name.");}
   if(!name||name.length>160||/[\x00-\x1f\x7f/\\]/.test(name))fail(400,"Invalid file name.");if(!name.toLowerCase().endsWith(".pdf"))name+=".pdf";
   const bytes=await pdfBody(req);let pages=0;try{const pdf=await PDFDocument.load(bytes,{ignoreEncryption:false,throwOnInvalidObject:true});pages=pdf.getPageCount();}catch{fail(415,"PDF could not be parsed safely.");}
   if(pages<1||pages>100)fail(413,"PDFs must contain between 1 and 100 pages.");
   const sha=createHash("sha256").update(bytes).digest("hex"),key="sign/"+owner+"/"+id+"/source-"+randomBytes(12).toString("hex")+".pdf";
   await storage.upload(key,bytes);
    let oldKey:string|null=null;
    try{await tx(pool,async db=>{
     const {rows:[e]}=await db.query("SELECT status,document_key,document_sha256,document_name FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);if(!e)fail(404,"Signature request not found.");if(e.status!=="draft")fail(409,"Only drafts can replace their source document.");
     oldKey=e.document_key??null;
     await db.query("UPDATE sign_envelopes SET document_name=$1,document_key=$2,document_sha256=$3,document_bytes=$4,document_pages=$5,updated_at=now() WHERE owner_id=$6 AND id=$7",[name,key,sha,bytes.length,pages,owner,id]);
     await appendEvent(db,owner,id,"document.replaced",req,{fileName:name,sha256:sha,bytes:bytes.length,pages,previousSha256:e.document_sha256??null,previousFileName:e.document_name??null},auditKey);
    });}catch(e){await storage.remove(key).catch(()=>{});throw e;}
    if(oldKey&&oldKey!==key)await storage.remove(oldKey).catch(error=>console.warn("Could not remove superseded Sign draft document.",error));
   reply(res,200,{document:{name,sha256:sha,bytes:bytes.length,pages}});return true;
  }
  const draftRoute=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/draft$/.exec(path);
  if(draftRoute&&uuid.test(draftRoute[1])){
   const id=draftRoute[1].toLowerCase();
   if(req.method==="PATCH"){
    const b=await jsonBody(req),title=typeof b.title==="string"?b.title.trim():"",message=typeof b.message==="string"?b.message.trim():"",mode=String(b.signingMode??"parallel");
    if(!title||title.length>160||message.length>2000||!["parallel","sequential"].includes(mode))fail(400,"Check the draft title, message and signing mode.");
    if(!Array.isArray(b.recipients)||b.recipients.length<1||b.recipients.length>MAX_RECIPIENTS)fail(400,"Add between 1 and 100 recipients.");
    const recipients=b.recipients.map((v,i)=>{if(!v||typeof v!=="object")fail(400,"Invalid recipient.");const x=v as Record<string,unknown>,name=typeof x.name==="string"?x.name.trim():"",email=typeof x.email==="string"?x.email.trim().toLowerCase():"",role=x.role??"signer",order=Number.isSafeInteger(x.order)?Number(x.order):i+1;if(!name||name.length>120||!emailRe.test(email)||email.length>254||!["signer","witness","approver","cc"].includes(String(role))||order<1||order>MAX_RECIPIENTS)fail(400,"Check recipient details and roles.");return {name,email,role:String(role),order};}).sort((a,b)=>a.order-b.order);
    if(new Set(recipients.map(r=>r.order)).size!==recipients.length||new Set(recipients.map(r=>r.email)).size!==recipients.length)fail(400,"Recipients must have unique signing orders and email addresses.");
    const expires=b.expiresAt?new Date(String(b.expiresAt)):null;if(expires&&(!Number.isFinite(expires.getTime())||expires.getTime()<Date.now()+60000||expires.getTime()>Date.now()+365*86400000))fail(400,"Expiry must be between one minute and one year from now.");
    const envelope=await tx(pool,async db=>{const {rows:[e]}=await db.query("SELECT id FROM sign_envelopes WHERE owner_id=$1 AND id=$2 AND status='draft' FOR UPDATE",[owner,id]);if(!e)fail(404,"Draft not found or no longer editable.");await db.query("UPDATE sign_envelopes SET title=$1,message=$2,signing_mode=$3,expires_at=$4,updated_at=now() WHERE owner_id=$5 AND id=$6",[title,message,mode,expires,owner,id]);await db.query("DELETE FROM sign_recipients WHERE owner_id=$1 AND envelope_id=$2",[owner,id]);for(const r of recipients)await db.query("INSERT INTO sign_recipients(owner_id,envelope_id,name,email,role,signing_order) VALUES($1,$2,$3,$4,$5,$6)",[owner,id,r.name,r.email,r.role,r.order]);await appendEvent(db,owner,id,"draft.updated",req,{recipientCount:recipients.length,signingMode:mode},auditKey);return {id,title,status:"draft",signing_mode:mode,expires_at:expires};});
    reply(res,200,{envelope});return true;
   }
   if(req.method==="DELETE"){
    let key:string|null=null;await tx(pool,async db=>{const {rows:[e]}=await db.query("SELECT document_key FROM sign_envelopes WHERE owner_id=$1 AND id=$2 AND status='draft' FOR UPDATE",[owner,id]);if(!e)fail(404,"Draft not found or no longer deletable.");key=e.document_key??null;await db.query("DELETE FROM sign_events WHERE owner_id=$1 AND envelope_id=$2",[owner,id]);await db.query("DELETE FROM sign_recipients WHERE owner_id=$1 AND envelope_id=$2",[owner,id]);await db.query("DELETE FROM sign_envelopes WHERE owner_id=$1 AND id=$2",[owner,id]);});
    if(key&&storage)await storage.remove(key).catch(error=>console.warn("Could not remove deleted Sign draft document.",error));reply(res,200,{ok:true});return true;
   }
  }
  const signedDownload=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/signed-document$/.exec(path);
  if(signedDownload&&req.method==="GET"){
   if(!uuid.test(signedDownload[1]))fail(400,"Invalid envelope ID.");
   if(!hasSignDownload(storage))fail(503,"Private document storage is not configured.");
   const signStorage=storage;
   const {rows:[artifact]}=await pool.query("SELECT s.signed_document_key,s.signed_sha256 FROM sign_signatures s JOIN sign_envelopes e ON e.id=s.envelope_id AND e.owner_id=s.owner_id WHERE e.owner_id=$1 AND e.id=$2 ORDER BY s.signed_at DESC,s.id DESC LIMIT 1",[owner,signedDownload[1].toLowerCase()]);
   if(!artifact)fail(404,"No signed document is available yet.");
   const bytes=await signStorage.download(artifact.signed_document_key);
   if(createHash("sha256").update(bytes).digest("hex")!==String(artifact.signed_sha256).trim())fail(409,"The stored signed document failed its integrity check.");
   res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition",'attachment; filename="OneDock-Signed-Document.pdf"');res.setHeader("Cache-Control","no-store, private");res.setHeader("X-Content-Type-Options","nosniff");res.end(Buffer.from(bytes));return true;
  }
  const sendMatch=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/send$/.exec(path);
  if(sendMatch&&req.method==="POST"){
   if(!uuid.test(sendMatch[1]))fail(400,"Invalid envelope ID.");
   if(!sendSignInvitation)fail(503,"OneDock Sign email delivery is not configured.");
   const {rows:[rate]}=await pool.query("INSERT INTO account_rate_limits(key,hits,expires_at) VALUES($1,1,now()+interval '1 hour') ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN account_rate_limits.expires_at<=now() THEN 1 ELSE LEAST(account_rate_limits.hits+1,31) END,expires_at=CASE WHEN account_rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE account_rate_limits.expires_at END RETURNING hits",["sign:invite-send:"+digest(owner)]);
   if(Number(rate.hits)>30)fail(429,"Too many invitation send attempts. Please wait before trying again.");
   const id=sendMatch[1].toLowerCase();
   const invitations=await tx(pool,async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[owner]);
    if(!premium){
     const {rows:[usage]}=await db.query("SELECT count(*)::int AS used FROM sign_envelopes WHERE owner_id=$1 AND id<>$2 AND status IN ('sent','viewed','partially_signed','completed') AND created_at>=date_trunc('month',now()) AND created_at<date_trunc('month',now())+interval '1 month'",[owner,id]);
     if(Number(usage.used)>=1)fail(402,"Your free OneDock Sign signature has been used this month. Upgrade to OneDock Sign Premium for unlimited signature requests.");
    }
    const {rows:[e]}=await db.query("SELECT id,title,message,status,expires_at FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);
    if(!e)fail(404,"Signature request not found.");
    if(!["prepared","sent"].includes(e.status))fail(409,"Prepare the signing request before sending invitations.");
    if(e.expires_at&&new Date(e.expires_at).getTime()<=Date.now())fail(409,"This signing request has expired.");
    const {rows:recipients}=await db.query("SELECT r.id,r.name,r.email,r.role,r.status,d.delivery_status,d.updated_at AS delivery_updated_at FROM sign_recipients r LEFT JOIN sign_invitation_deliveries d ON d.recipient_id=r.id WHERE r.owner_id=$1 AND r.envelope_id=$2 ORDER BY r.signing_order,r.id",[owner,id]);
    if(!recipients.length)fail(400,"Add at least one recipient before sending.");
    const queued=[];
    for(const r of recipients){
     if(r.delivery_status==="sent"||r.status==="signed"||r.role==="cc"||(r.delivery_status==="queued"&&r.delivery_updated_at&&Date.now()-new Date(r.delivery_updated_at).getTime()<10*60*1000))continue;
     const credential=issueSignRecipientToken(),expiry=e.expires_at?new Date(e.expires_at):new Date(Date.now()+7*86400000);
     await storeSignRecipientToken(db,r.id,credential,expiry);
     await db.query("INSERT INTO sign_invitation_deliveries(recipient_id,delivery_status,attempt_count,updated_at) VALUES($1,'queued',1,now()) ON CONFLICT(recipient_id) DO UPDATE SET delivery_status='queued',attempt_count=sign_invitation_deliveries.attempt_count+1,last_error=NULL,updated_at=now()",[r.id]);
     queued.push({id:r.id,name:r.name,email:r.email,role:r.role,token:credential});
    }
    if(e.status==="prepared")await db.query("UPDATE sign_envelopes SET status='sent',updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id]);
    await appendEvent(db,owner,id,"invitations.queued",req,{recipientCount:queued.length},auditKey);
    return {title:e.title,message:e.message??"",expiresAt:e.expires_at?new Date(e.expires_at).toISOString():new Date(Date.now()+7*86400000).toISOString(),queued};
   });
   let sent=0,failed=0;const results=[];
   for(const recipient of invitations.queued){
    const link=origin+"/sign/recipient#token="+encodeURIComponent(recipient.token);
    try{
     await sendSignInvitation(recipient.email,recipient.name,invitations.title,invitations.message,link,invitations.expiresAt);
     await tx(pool,async db=>{
      await db.query("SELECT id FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);
      await db.query("UPDATE sign_invitation_deliveries SET delivery_status='sent',sent_at=now(),last_error=NULL,updated_at=now() WHERE recipient_id=$1",[recipient.id]);
      await appendEvent(db,owner,id,"invitation.sent",req,{recipientId:recipient.id,role:recipient.role},auditKey);
     });
     sent++;results.push({recipientId:recipient.id,status:"sent"});
    }catch(error){
     const reason=error instanceof MailDeliveryError?error.reason:"delivery_error";
     await tx(pool,async db=>{
      await db.query("SELECT id FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);
      await db.query("UPDATE sign_invitation_deliveries SET delivery_status='failed',last_error=$2,updated_at=now() WHERE recipient_id=$1",[recipient.id,reason]);
      await db.query("UPDATE sign_recipients SET token_hash=NULL,token_expires_at=NULL WHERE id=$1",[recipient.id]);
      await appendEvent(db,owner,id,"invitation.failed",req,{recipientId:recipient.id,reason},auditKey);
     });
     failed++;results.push({recipientId:recipient.id,status:"failed"});
     console.warn("OneDock Sign invitation delivery failed.",{reason});
    }
   }
   reply(res,200,{ok:failed===0,sent,failed,results});return true;
  }
  const auditExport=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/audit\/export$/.exec(path);
  if(auditExport&&req.method==="GET"&&uuid.test(auditExport[1])){
   const id=auditExport[1].toLowerCase();
   const {rows:[envelope]}=await pool.query("SELECT id,title,status,document_name,document_sha256,created_at,updated_at FROM sign_envelopes WHERE owner_id=$1 AND id=$2",[owner,id]);if(!envelope)fail(404,"Signature request not found.");
   const {rows:events}=await pool.query("SELECT envelope_id,sequence,event_type,actor_type,actor_id,occurred_at,ip_hash,user_agent,metadata,previous_hash,event_hash FROM sign_events WHERE owner_id=$1 AND envelope_id=$2 ORDER BY sequence",[owner,id]);
   const verified=verifySignAuditChain(events,auditKey);
   res.statusCode=200;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Content-Disposition",'attachment; filename="OneDock-Sign-Audit-'+id+'.json"');res.setHeader("Cache-Control","no-store");res.end(JSON.stringify({exportedAt:new Date().toISOString(),envelope,verified,events},null,2));return true;
  }
  const certificate=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/certificate$/.exec(path);
  if(certificate&&req.method==="GET"&&uuid.test(certificate[1])){
   const id=certificate[1].toLowerCase();
   const {rows:[envelope]}=await pool.query("SELECT id,title,status,document_name,document_sha256,created_at,updated_at FROM sign_envelopes WHERE owner_id=$1 AND id=$2",[owner,id]);
   if(!envelope)fail(404,"Signature request not found.");if(envelope.status!=="completed")fail(409,"The completion certificate is available after all required signatures are complete.");
   const {rows:signatures}=await pool.query("SELECT signer_name,signer_role,signature_method,signed_at,source_sha256,signed_sha256 FROM sign_signatures WHERE owner_id=$1 AND envelope_id=$2 ORDER BY signed_at,id",[owner,id]);
   if(!signatures.length)fail(404,"No signature records are available for this request.");
   const {rows:events}=await pool.query("SELECT envelope_id,sequence,event_type,actor_type,actor_id,occurred_at,ip_hash,user_agent,metadata,previous_hash,event_hash FROM sign_events WHERE owner_id=$1 AND envelope_id=$2 ORDER BY sequence",[owner,id]);
   const auditVerified=verifySignAuditChain(events,auditKey),pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
   const clean=(value:unknown)=>String(value??"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,180);
   let page=pdf.addPage([595.28,841.89]),y=790;
   const heading=(value:string)=>{page.drawText(value,{x:48,y,size:22,font:bold,color:rgb(0.12,0.2,0.32)});y-=42;};
   const line=(label:string,value:string)=>{page.drawText(label,{x:48,y,size:9,font:bold,color:rgb(0.35,0.4,0.48)});page.drawText(value,{x:175,y,size:9,font,color:rgb(0.1,0.14,0.2),maxWidth:370});y-=21;};
   heading("OneDock Sign — Completion Certificate");
   page.drawText("Certificate of electronic signing completion",{x:48,y,size:12,font,color:rgb(0.25,0.32,0.42)});y-=38;
   line("Document",clean(envelope.title));line("Source PDF",clean(envelope.document_name||"Not recorded"));line("Request ID",clean(envelope.id));line("Document SHA-256",clean(envelope.document_sha256||"Not recorded"));line("Created",new Date(envelope.created_at).toISOString());line("Completed",new Date(envelope.updated_at).toISOString());line("Audit chain",auditVerified?"Verified":"Verification failed");
   y-=16;page.drawText("SIGNATURE RECORDS",{x:48,y,size:11,font:bold,color:rgb(0.12,0.2,0.32)});y-=26;
   for(let i=0;i<signatures.length;i++){
    if(y<105){page=pdf.addPage([595.28,841.89]);y=790;heading("Signature records — continued");}
    const s=signatures[i];page.drawText(clean((i+1)+". "+s.signer_name+" ("+s.signer_role+")"),{x:48,y,size:10,font:bold,color:rgb(0.1,0.14,0.2)});y-=16;
    page.drawText(clean("Method: "+s.signature_method+" · Signed: "+new Date(s.signed_at).toISOString()),{x:62,y,size:8,font,color:rgb(0.3,0.35,0.42)});y-=14;
    page.drawText(clean("Signed PDF SHA-256: "+s.signed_sha256),{x:62,y,size:7,font,color:rgb(0.3,0.35,0.42)});y-=20;
   }
   y=Math.max(y-8,55);page.drawText("Generated by OneDock Sign. This certificate summarises the signing records and audit-chain verification stored by OneDock.",{x:48,y,size:8,font,color:rgb(0.38,0.42,0.48),maxWidth:500});
   const bytes=await pdf.save();res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition",'attachment; filename="OneDock-Sign-Certificate-'+id+'.pdf"');res.setHeader("Cache-Control","no-store, private");res.setHeader("X-Content-Type-Options","nosniff");res.end(Buffer.from(bytes));return true;
  }
  const match=/^\/api\/sign\/envelopes\/([0-9a-f-]{36})(?:\/(prepare|audit|cancel))?$/.exec(path);
  if(match&&uuid.test(match[1])){
   const id=match[1].toLowerCase(),action=match[2]??"";
   if(req.method==="GET"&&!action){
    const {rows:[e]}=await pool.query("SELECT id,title,status,document_name,document_sha256,document_bytes,document_pages,signing_mode,message,expires_at,created_at,updated_at FROM sign_envelopes WHERE owner_id=$1 AND id=$2",[owner,id]);if(!e)fail(404,"Signature request not found.");
    const {rows:recipients}=await pool.query("SELECT id,name,email,role,signing_order,status,created_at FROM sign_recipients WHERE owner_id=$1 AND envelope_id=$2 ORDER BY signing_order,id",[owner,id]);reply(res,200,{envelope:e,recipients});return true;
   }
   if(req.method==="POST"&&action==="prepare"){
    const envelope=await tx(pool,async db=>{
     const {rows:[e]}=await db.query("SELECT * FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);if(!e)fail(404,"Signature request not found.");if(e.status!=="draft")fail(409,"Only draft requests can be prepared.");if(!e.document_key||!e.document_sha256)fail(400,"Upload a PDF before preparing.");
     const {rows:[c]}=await db.query("SELECT count(*)::int AS total FROM sign_recipients WHERE owner_id=$1 AND envelope_id=$2",[owner,id]);if(!c.total)fail(400,"Add at least one recipient.");
     await db.query("UPDATE sign_envelopes SET status='prepared',prepared_at=now(),updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id]);await appendEvent(db,owner,id,"envelope.prepared",req,{recipients:c.total},auditKey);return {id:e.id,status:"prepared",document_sha256:e.document_sha256};
    });reply(res,200,{envelope});return true;
   }
   if(req.method==="GET"&&action==="audit"){
    const {rows}=await pool.query("SELECT envelope_id,sequence,event_type,actor_type,actor_id,occurred_at,ip_hash,user_agent,metadata,previous_hash,event_hash FROM sign_events WHERE owner_id=$1 AND envelope_id=$2 ORDER BY sequence",[owner,id]);reply(res,200,{events:rows,verified:verifySignAuditChain(rows,auditKey)});return true;
   }
   if(req.method==="POST"&&action==="cancel"){
    await tx(pool,async db=>{const {rows:[e]}=await db.query("SELECT status FROM sign_envelopes WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,id]);if(!e)fail(404,"Signature request not found.");if(["completed","cancelled","expired"].includes(e.status))fail(409,"This request can no longer be cancelled.");await db.query("UPDATE sign_envelopes SET status='cancelled',updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id]);await db.query("UPDATE sign_recipients SET token_hash=NULL,token_expires_at=NULL WHERE owner_id=$1 AND envelope_id=$2",[owner,id]);await db.query("DELETE FROM sign_recipient_sessions WHERE recipient_id IN (SELECT id FROM sign_recipients WHERE owner_id=$1 AND envelope_id=$2)",[owner,id]);await appendEvent(db,owner,id,"envelope.cancelled",req,{},auditKey);});
    reply(res,200,{ok:true});return true;
   }
  }
  reply(res,404,{error:"OneDock Sign endpoint not found."});return true;
 }catch(error){const status=error instanceof DriveError?error.status:500;if(status>=500)console.error("OneDock Sign API failure",{path,status});reply(res,status,{error:status===500?"OneDock Sign could not complete this request.":error instanceof Error?error.message:"Invalid request."});return true;}
}

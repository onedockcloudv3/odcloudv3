import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";
import {brandedEmail,oneDockSender,recipientHash} from "./email.ts";
import {bundleQuery} from "./entitlements.ts";

const audiences=["all","no-bundle","plus","premium500","premium","ultimate","ultimate3","ultimate5"];
const active="a.delivered_at IS NOT NULL AND a.canceled_at IS NULL AND (a.ends_at IS NULL OR a.ends_at>now())";
export function validateAnnouncement(body:Record<string,unknown>){
  const {title,message,link,audience,sendEmail,banner}=body;
  if(typeof title!=="string"||!title.trim()||title.length>100||/[\r\n]/.test(title)||
     typeof message!=="string"||!message.trim()||message.length>1500||
     typeof link!=="string"||link.length>400||link&&!/^\/(?!\/)[^\s\\]*$/.test(link)||
     typeof audience!=="string"||!audiences.includes(audience)||typeof sendEmail!=="boolean"||typeof banner!=="boolean")
    throw new DriveError(400,"Check the audience, title, message and internal link.");
  const start=body.start==null?new Date():new Date(String(body.start));
  const end=body.end==null?null:new Date(String(body.end));
  if(!Number.isFinite(+start)||end&&(!Number.isFinite(+end)||end<=start||+end<=Date.now()))
    throw new DriveError(400,"Choose a valid schedule with expiry after publication.");
  return {title:title.trim(),message:message.trim(),link,audience,sendEmail,banner,start,end};
}
export async function announcements(pool:Pool){
  const {rows}=await pool.query(`SELECT a.*,CASE WHEN canceled_at IS NOT NULL THEN 'Withdrawn'
    WHEN ends_at<=now() THEN 'Expired' WHEN delivered_at IS NOT NULL THEN 'Live'
    WHEN starts_at>now() THEN 'Scheduled' ELSE 'Queued' END AS status,
    count(r.owner_id)::int AS recipients,count(r.read_at)::int AS reads,
    count(*) FILTER(WHERE email_state='sent')::int AS sent,count(*) FILTER(WHERE email_state='failed')::int AS failed,
    count(*) FILTER(WHERE email_state='skipped')::int AS skipped
    FROM site_announcements a LEFT JOIN site_notification_receipts r ON a.id=r.announcement_id
    GROUP BY a.id ORDER BY a.created_at DESC LIMIT 100`);
  return {items:rows,audiences,emailReady:!!(process.env.RESEND_API_KEY&&process.env.ACCOUNT_EMAIL_FROM)};
}
export async function writeAnnouncement(db:PoolClient,actor:string,body:Record<string,unknown>){
  let id;
  if(body.action==="announce"){
    const p=validateAnnouncement(body);
    if(p.sendEmail&&(!process.env.RESEND_API_KEY||!process.env.ACCOUNT_EMAIL_FROM))
      throw new DriveError(409,"Email delivery is unavailable.");
    const result=await db.query(`INSERT INTO site_announcements(actor_id,title,message,link,audience,send_email,show_banner,starts_at,ends_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,now()),$9) RETURNING id`,[actor,p.title,p.message,p.link,p.audience,p.sendEmail,p.banner,body.start==null?null:p.start,p.end]);
    id=result.rows[0].id;
    if(+p.start<=Date.now())await distribute(db,id);
  }else{
    id=folderId(body.id,"announcement");
    const result=await db.query("UPDATE site_announcements SET canceled_at=now() WHERE id=$1 AND canceled_at IS NULL",[id]);
    if(!result.rowCount)throw new DriveError(409,"Announcement already withdrawn or missing.");
  }
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin."+body.action+":"+id]);
  return {ok:true};
}
async function distribute(db:Pool|PoolClient,id:string){
  // Claim and populate recipients in one statement, including for concurrent workers.
  const bundles=bundleQuery.replaceAll("$1","u.id");
  await db.query(`WITH due AS (
    UPDATE site_announcements SET delivered_at=now() WHERE id=$1 AND starts_at<=now() AND delivered_at IS NULL
      AND canceled_at IS NULL AND (ends_at IS NULL OR ends_at>now()) RETURNING *
  ) INSERT INTO site_notification_receipts(announcement_id,owner_id,email_state)
    SELECT d.id,u.id,CASE WHEN d.send_email THEN 'pending' ELSE 'none' END
    FROM due d CROSS JOIN users u
    WHERE u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND
      CASE WHEN d.audience='all' THEN true ELSE
        (SELECT CASE WHEN d.audience='no-bundle' THEN count(*)=0 ELSE bool_or(b.plan_key=d.audience) END FROM (${bundles}) b)
      END ON CONFLICT DO NOTHING`,[id]);
}
export async function listAnnouncements(pool:Pool,owner:string){
  return (await pool.query(`SELECT a.id,a.title,a.message,a.link,a.show_banner,a.delivered_at,r.read_at
    FROM site_notification_receipts r JOIN site_announcements a ON r.announcement_id=a.id
    WHERE r.owner_id=$1 AND ${active} ORDER BY (r.read_at IS NULL) DESC,a.delivered_at DESC LIMIT 100`,[owner])).rows;
}
export async function markAnnouncement(pool:Pool,owner:string,id:unknown){
  const result=await pool.query(`UPDATE site_notification_receipts SET read_at=COALESCE(read_at,now()) WHERE owner_id=$1 AND announcement_id=$2`,[owner,folderId(id,"announcement")]);
  if(!result.rowCount)throw new DriveError(404,"Notification not found.");
  return {ok:true};
}
export async function deliverAnnouncements(pool:Pool,origin:string,key:Buffer){
  const {rows}=await pool.query(`SELECT id FROM site_announcements WHERE starts_at<=now() AND delivered_at IS NULL
    AND canceled_at IS NULL AND (ends_at IS NULL OR ends_at>now()) ORDER BY starts_at LIMIT 20`);
  for(const row of rows)await distribute(pool,row.id);
  if(!process.env.RESEND_API_KEY||!process.env.ACCOUNT_EMAIL_FROM)return;
  for(let i=0;i<20;i++){
    const {rows:[mail]}=await pool.query(`WITH next AS (
      SELECT r.owner_id,a.id,u.email,u.suspended_at,u.verified_at,a.title,a.message,a.link
      FROM site_notification_receipts r JOIN site_announcements a ON a.id=r.announcement_id JOIN users u ON u.id=r.owner_id
      WHERE r.email_state='pending' AND r.retry_at<=now() AND ${active}
      ORDER BY r.retry_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED)
      UPDATE site_notification_receipts r SET attempts=attempts+1,retry_at=now()+interval '5 minutes'
      FROM next n WHERE r.announcement_id=n.id AND r.owner_id=n.owner_id RETURNING n.*,r.attempts`);
    if(!mail)break;
    let state="skipped";
    try{
      if(!mail.suspended_at&&mail.verified_at&&!(await pool.query("SELECT 1 FROM email_unsubscriptions WHERE recipient_hash=$1",[recipientHash(mail.email)])).rowCount){
        const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(8000),
          headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":mail.id+"-"+mail.owner_id},
          body:JSON.stringify({from:oneDockSender(process.env.ACCOUNT_EMAIL_FROM!),...brandedEmail(origin,key,mail.email,mail.title,mail.message,"Open OneDock",origin+(mail.link||"/home"))})});
        if(!response.ok)throw Error("Mail delivery failed");
        state="sent";
      }
    }catch{state=mail.attempts>=3?"failed":"pending";}
    await pool.query("UPDATE site_notification_receipts SET email_state=$3 WHERE announcement_id=$1 AND owner_id=$2",[mail.id,mail.owner_id,state]);
  }
}

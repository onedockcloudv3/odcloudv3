import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
type DB=Pool|PoolClient;
export async function pulsedeckSubscriptionStatus(db:DB,owner:string){
 const {rows:[row]}=await db.query("SELECT s.status,s.source,s.started_at,s.ends_at,u.verified_at,u.suspended_at FROM users u LEFT JOIN pulsedeck_subscriptions s ON s.owner_id=u.id WHERE u.id=$1",[owner]);
 const active=!!row&&(["active","trialing"].includes(row.status)||(row.status==="canceled"&&row.source==="stripe"&&!!row.ends_at))&&(!row.ends_at||new Date(row.ends_at).getTime()>Date.now());
 return {application:"pulsedeck",plan:active?"premium":"free",status:active?row.status:row?.status?"expired":"free",source:row?.source??"none",startedAt:row?.started_at??null,endsAt:row?.ends_at??null,trialUsed:!!row?.status,canStartTrial:!row?.status&&!!row?.verified_at&&!row?.suspended_at};
}
export async function startPulsedeckTrial(db:PoolClient,owner:string){
 const {rows}=await db.query("INSERT INTO pulsedeck_subscriptions(owner_id,status,source,started_at,ends_at) SELECT id,'trialing','trial',now(),now()+interval '14 days' FROM users WHERE id=$1 AND verified_at IS NOT NULL AND suspended_at IS NULL ON CONFLICT(owner_id) DO NOTHING RETURNING ends_at",[owner]);
 if(!rows.length)throw new DriveError(409,"Your Pulsedeck Premium trial has already been used or is unavailable.");
 return {ok:true,plan:"premium",status:"trialing",endsAt:rows[0].ends_at,days:14};
}
export async function adminPulsedeckSubscriptions(db:DB,search:string){
 const q=search.trim().slice(0,254);
 const {rows}=await db.query("SELECT u.id AS owner_id,u.email,s.status,s.source,s.started_at,s.ends_at,s.granted_by FROM users u LEFT JOIN pulsedeck_subscriptions s ON s.owner_id=u.id WHERE ($1='' OR strpos(lower(u.email),lower($1))>0) ORDER BY CASE WHEN s.status IN ('active','trialing') AND (s.ends_at IS NULL OR s.ends_at>now()) THEN 0 ELSE 1 END,u.created_at DESC LIMIT 100",[q]);
 return {subscriptions:rows};
}
export async function adminGrantPulsedeck(db:PoolClient,actor:string,body:Record<string,unknown>){
 const email=String(body.email??"").trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new DriveError(400,"Enter a valid OneDock account email.");
 const {rows:[user]}=await db.query("SELECT id,email FROM users WHERE lower(email)=lower($1) FOR UPDATE",[email]);
 if(!user)throw new DriveError(404,"No OneDock account was found for that email.");
 await db.query("INSERT INTO pulsedeck_subscriptions(owner_id,status,source,started_at,ends_at,granted_by) VALUES($1,'active','admin',now(),NULL,$2) ON CONFLICT(owner_id) DO UPDATE SET status='active',source='admin',started_at=now(),ends_at=NULL,granted_by=$2,updated_at=now()",[user.id,actor]);
 return {ok:true,email:user.email,plan:"premium",status:"active"};
}
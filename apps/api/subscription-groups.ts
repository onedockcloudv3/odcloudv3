import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";
import {giftPlanKeys} from "./gift-catalogue.ts";
export async function subscriptionGroups(db:Pool,owner:string){
 const {rows:groups}=await db.query("SELECT g.id,g.kind,g.name,g.status,g.seat_limit,g.owner_id=$1 AS is_owner FROM central_subscription_groups g WHERE g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1) ORDER BY g.created_at DESC",[owner]);
 const {rows:gifts}=await db.query("SELECT g.id,g.recipient_email,g.plan_key,g.duration_months,g.status,g.created_at,g.amount_minor,g.currency,g.redeem_until,g.access_until,g.delivered_at,p.name AS plan_name,p.storage_bytes FROM central_gift_subscriptions g LEFT JOIN central_subscription_plans p ON p.service='bundle' AND p.plan_key=g.plan_key WHERE g.purchaser_id=$1 ORDER BY g.created_at DESC LIMIT 100",[owner]);
 return {groups,gifts};
}
export async function createSubscriptionDraft(db:PoolClient,owner:string,body:Record<string,unknown>){
 await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
 if(body.kind==="gift"){
 const email=String(body.email??"").trim().toLowerCase(),months=body.months,planKey=String(body.planKey??"premium");
 if(email.length>254||!/^\S+@\S+\.\S+$/.test(email)||typeof months!=="number"||![1,3,6,12].includes(months))throw new DriveError(400,"Choose a valid recipient and duration.");
 if(!giftPlanKeys.some(k=>k===planKey))throw new DriveError(400,"Choose a valid storage plan.");
 const plan=await db.query("SELECT 1 FROM central_subscription_plans WHERE service='bundle' AND plan_key=$1 AND enabled AND NOT draft",[planKey]);if(!plan.rowCount)throw new DriveError(409,"Gift plan unavailable.");
 const count=await db.query("SELECT count(*)::int AS n FROM central_gift_subscriptions WHERE purchaser_id=$1 AND status='draft'",[owner]);
 if(count.rows[0].n>=10)throw new DriveError(409,"Too many pending gift drafts.");
 const {rows:[gift]}=await db.query("INSERT INTO central_gift_subscriptions(purchaser_id,recipient_email,duration_months,plan_key) VALUES($1,$2,$3,$4) RETURNING id,status",[owner,email,months,planKey]);return gift;
 }
 const kind=body.kind,name=String(body.name??"").trim();
 if((kind!=="family"&&kind!=="business")||!name||name.length>100)throw new DriveError(400,"Invalid subscription group.");
 if(kind==="business"){
   const {rows:[existing]}=await db.query("SELECT id,status FROM central_subscription_groups WHERE owner_id=$1 AND kind='business' AND lower(name)=lower($2) ORDER BY created_at DESC LIMIT 1",[owner,name]);
   if(existing)return existing;
 }
 const count=await db.query("SELECT count(*)::int AS n FROM central_subscription_groups WHERE owner_id=$1 AND status='draft'",[owner]);
 if(count.rows[0].n>=5)throw new DriveError(409,"Too many pending group drafts.");
 const {rows:[group]}=await db.query("INSERT INTO central_subscription_groups(owner_id,kind,name) VALUES($1,$2,$3) RETURNING id,status",[owner,kind,name]);
 if(kind==="business")await db.query("INSERT INTO central_business_workspaces(group_id,name) VALUES($1,'General')",[group.id]);
 return group;
}

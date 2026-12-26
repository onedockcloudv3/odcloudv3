import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";
import {stripeRequest} from "./billing.ts";
import {stripeConfig} from "./stripe-config.ts";
import {giftCatalogue} from "./gift-catalogue.ts";

export const familyPeriods = ["monthly","annual"] as const;
export {giftMonths} from "./gift-catalogue.ts";
export function familySeats(){
 const n=Number(process.env.ONEDOCK_FAMILY_SEATS??process.env.ZUNKO_FAMILY_SEATS??6);
 return Number.isSafeInteger(n)&&n>=2&&n<=10?n:6;
}
export function membershipPriceId(key:string){
 const id=process.env[key];return /^price_[A-Za-z0-9]+$/.test(id??"")?id:undefined;
}
export async function membershipPrice(key:string,interval?:string){
 const id=membershipPriceId(key);
 if(!id||!stripeConfig()||!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET)return null;
 const p=await stripeRequest("prices/"+id);
 if(!p.active||!Number.isSafeInteger(p.unit_amount)||p.unit_amount<=0||!/^[a-z]{3}$/.test(p.currency)||p.currency!=="usd")return null;
 if(interval?(p.type!=="recurring"||p.recurring?.interval!==interval||p.recurring?.interval_count!==1):p.type!=="one_time")return null;
 return {id,amount:p.unit_amount as number,currency:p.currency as string};
}
export async function membershipPrices(pool:Pool){
 const family=await Promise.all(familyPeriods.map(async period=>({period,price:await membershipPrice("STRIPE_PRICE_FAMILY_"+period.toUpperCase(),period==="monthly"?"month":"year").catch(()=>null)})));
 const gifts=await giftCatalogue(pool);
 const publicPrice=(p:{amount:number;currency:string}|null)=>p?{amount:p.amount,currency:p.currency}:null;
 return {seats:familySeats(),family:family.map(p=>({period:p.period,price:publicPrice(p.price)})),gifts};
}
export function checkMembershipQuote(body:Record<string,unknown>,price:{amount:number;currency:string}){
 if(body.amount!==price.amount||String(body.currency).toLowerCase()!==price.currency||body.confirm!==true)throw new DriveError(409,"Price changed or not confirmed. Refresh and review the current price.");
}
export async function familyRead(db:Pool,owner:string){
 const {rows:groups}=await db.query("SELECT g.id,g.name,g.status,g.seat_limit,g.valid_until,g.owner_id=$1 AS is_owner,(g.stripe_customer IS NOT NULL) AS has_billing,(g.status='active' AND g.valid_until>now()) AS active,(SELECT count(*)::int+1 FROM central_group_members m WHERE m.group_id=g.id) AS occupied FROM central_subscription_groups g WHERE g.kind='family' AND (g.owner_id=$1 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1)) ORDER BY g.created_at DESC",[owner]);
 for(const g of groups)if(g.is_owner){
  g.members=(await db.query("SELECT m.user_id,u.email FROM central_group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=$1 ORDER BY m.joined_at,m.user_id",[g.id])).rows;
  g.invites=(await db.query("SELECT id,email,expires_at FROM central_group_invites WHERE group_id=$1 AND expires_at>now() ORDER BY email",[g.id])).rows;
 }
 const {rows:invites}=await db.query("SELECT i.id,g.name,i.expires_at FROM central_group_invites i JOIN central_subscription_groups g ON g.id=i.group_id JOIN users u ON lower(u.email)=i.email WHERE u.id=$1 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND i.expires_at>now() AND g.kind='family' AND g.status='active' AND g.valid_until>now()",[owner]);
 return {groups,invites};
}
export async function familyWrite(db:PoolClient,owner:string,body:Record<string,unknown>,origin:string){
 const action=String(body.operation);
 if(action==="accept"){
  const invite=folderId(body.invite,"invitation");
  const {rows:[i]}=await db.query("SELECT i.group_id FROM central_group_invites i JOIN users u ON lower(u.email)=i.email WHERE i.id=$1 AND u.id=$2 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND i.expires_at>now()",[invite,owner]);
  if(!i)throw new DriveError(404,"Invitation unavailable.");
  const {rows:[g]}=await db.query("SELECT * FROM central_subscription_groups WHERE id=$1 AND kind='family' AND status='active' AND valid_until>now() FOR UPDATE",[i.group_id]);
  if(!g)throw new DriveError(409,"Family membership is inactive.");
  const valid=await db.query("SELECT 1 FROM central_group_invites WHERE id=$1 AND group_id=$2 AND expires_at>now()",[invite,g.id]);
  if(!valid.rowCount)throw new DriveError(409,"Invitation withdrawn or expired.");
  const existing=await db.query("SELECT 1 FROM central_group_members WHERE group_id=$1 AND user_id=$2",[g.id,owner]);
  if(g.owner_id!==owner&&!existing.rowCount){
   const count=await db.query("SELECT count(*)::int AS n FROM central_group_members WHERE group_id=$1",[g.id]);
   if(count.rows[0].n+1>=g.seat_limit)throw new DriveError(409,"No available family seats.");
   await db.query("INSERT INTO central_group_members(group_id,user_id,role) VALUES($1,$2,'member')",[g.id,owner]);
  }
  await db.query("DELETE FROM central_group_invites WHERE id=$1",[invite]);return {ok:true};
 }
 const id=folderId(body.id,"family");
 const {rows:[g]}=await db.query("SELECT * FROM central_subscription_groups WHERE id=$1 AND kind='family' FOR UPDATE",[id]);
 if(!g)throw new DriveError(404,"Family membership unavailable.");
 if(action==="leave"){
  if(g.owner_id===owner)throw new DriveError(403,"Manage the subscription instead.");
  const result=await db.query("DELETE FROM central_group_members WHERE group_id=$1 AND user_id=$2",[id,owner]);
  if(!result.rowCount)throw new DriveError(403,"Family membership required.");return {ok:true};
 }
 if(g.owner_id!==owner)throw new DriveError(403,"Only the family owner may manage this membership.");
 if(action==="checkout"||action==="portal"){
  if(!stripeConfig()||!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET)throw new DriveError(409,"Family billing unavailable.");
  if(action==="portal"){
   if(!g.stripe_customer)throw new DriveError(409,"No billing account.");
   const configuration=process.env.STRIPE_PORTAL_FAMILY_CONFIG;if(!/^bpc_[A-Za-z0-9]+$/.test(configuration??""))throw new DriveError(409,"Billing portal configuration unavailable.");const s=await stripeRequest("billing_portal/sessions",{customer:g.stripe_customer,configuration:configuration!,return_url:origin+"/storage#family-membership"});return {url:s.url};
  }
  const period=String(body.period);
  if(!["draft","canceled"].includes(g.status)||!familyPeriods.some(p=>p===period))throw new DriveError(409,"Family checkout unavailable.");
  const price=await membershipPrice("STRIPE_PRICE_FAMILY_"+period.toUpperCase(),period==="monthly"?"month":"year");
  if(!price)throw new DriveError(409,"Family price not configured.");
  checkMembershipQuote(body,price);
  if(g.checkout_id){
   const s=await stripeRequest("checkout/sessions/"+g.checkout_id);
   if(s.status==="open"&&s.url){if(s.metadata?.period===period&&s.amount_total===price.amount&&s.currency===price.currency)return {url:s.url};await stripeRequest("checkout/sessions/"+g.checkout_id+"/expire",{});}
   else if(s.status!=="expired"&&!(s.status==="complete"&&g.status==="canceled"))throw new DriveError(409,"Payment is being confirmed. Refresh shortly.");
  }
  if(g.stripe_customer){const subs=await stripeRequest("subscriptions?"+new URLSearchParams({customer:g.stripe_customer,status:"all",limit:"100"}));if(subs.has_more||subs.data.some((s:any)=>!["canceled","incomplete_expired"].includes(s.status)))throw new DriveError(409,"Manage the existing family subscription through billing.");}
  const customer=g.stripe_customer??(await stripeRequest("customers",{"metadata[platform]":"zunko","metadata[service]":"family","metadata[group_id]":id},"zunko-family-customer-"+id)).id;
  const seats=familySeats();
  const s=await stripeRequest("checkout/sessions",{mode:"subscription",customer,"line_items[0][price]":price.id,"line_items[0][quantity]":"1",success_url:origin+"/storage#family-membership",cancel_url:origin+"/storage#family-membership","metadata[platform]":"zunko","metadata[service]":"family","metadata[group_id]":id,"metadata[period]":period,"subscription_data[metadata][platform]":"zunko","subscription_data[metadata][service]":"family","subscription_data[metadata][group_id]":id},"zunko-family-checkout-"+id+"-"+(g.checkout_id??"initial"));
  await db.query("UPDATE central_subscription_groups SET stripe_customer=$2,checkout_id=$3,seat_limit=$4 WHERE id=$1",[id,customer,s.id,seats]);return {url:s.url};
 }
 if(action==="remove"||action==="revoke"){
  if(action==="remove")await db.query("DELETE FROM central_group_members WHERE group_id=$1 AND user_id=$2",[id,folderId(body.member)]);
  else await db.query("DELETE FROM central_group_invites WHERE group_id=$1 AND id=$2",[id,folderId(body.invite)]);
  return {ok:true};
 }
 if(action==="invite"){
  if(g.status!=="active"||!g.valid_until||new Date(g.valid_until)<=new Date())throw new DriveError(409,"An active family subscription is required.");
  const email=String(body.email??"").trim().toLowerCase();
  if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw new DriveError(400,"Invalid email.");
  const exists=await db.query("SELECT 1 FROM users u WHERE lower(u.email)=$2 AND (u.id=$3 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=$1 AND m.user_id=u.id))",[id,email,owner]);
  if(exists.rowCount)throw new DriveError(409,"Already a member of this family.");
  const count=await db.query("SELECT count(*)::int AS n FROM central_group_members WHERE group_id=$1",[id]);
  if(count.rows[0].n+1>=g.seat_limit)throw new DriveError(409,"No available family seats.");
  const pending=await db.query("SELECT count(*)::int AS n FROM central_group_invites WHERE group_id=$1 AND expires_at>now() AND email<>$2",[id,email]);
  if(pending.rows[0].n+count.rows[0].n+1>=g.seat_limit)throw new DriveError(409,"All remaining seats have pending invitations.");
  await db.query("INSERT INTO central_group_invites(group_id,email) VALUES($1,$2) ON CONFLICT(group_id,email) DO UPDATE SET expires_at=now()+interval '7 days',delivered_at=NULL,delivery_attempted_at=NULL",[id,email]);return {ok:true};
 }
 throw new DriveError(400,"Unknown family operation.");
}
export async function familyEvent(db:PoolClient,object:any){
 if((object.metadata?.platform&&object.metadata.platform!=="zunko")||(object.metadata?.service&&object.metadata.service!=="family")||typeof object.customer!=="string")return;
 const {rows:[g]}=await db.query("SELECT * FROM central_subscription_groups WHERE kind='family' AND stripe_customer=$1 FOR UPDATE",[object.customer]);if(!g)return;
 const id=String(g.id);if(object.metadata?.group_id&&object.metadata.group_id!==id)return;
 const prices=familyPeriods.map(p=>membershipPriceId("STRIPE_PRICE_FAMILY_"+p.toUpperCase())).filter(Boolean);
 const r=await stripeRequest("subscriptions?"+new URLSearchParams({customer:g.stripe_customer,status:"all",limit:"100"}));if(r.has_more)throw Error("Family reconciliation pagination required");
 const s=r.data.find((s:any)=>s.metadata?.platform==="zunko"&&s.metadata?.service==="family"&&s.metadata?.group_id===id&&s.items?.data?.length===1&&prices.includes(s.items.data[0].price.id)&&s.items.data[0].quantity===1&&["active","trialing"].includes(s.status));
 if(!s){await db.query("UPDATE central_subscription_groups SET status='canceled',valid_until=now() WHERE id=$1 AND status='active'",[id]);return;}
 const end=s.items.data[0].current_period_end??s.current_period_end;
 if(!Number.isFinite(end))throw Error("Invalid family subscription period");
 await db.query("UPDATE central_subscription_groups SET status='active',stripe_subscription=$2,valid_until=to_timestamp($3) WHERE id=$1",[id,s.id,end]);
}

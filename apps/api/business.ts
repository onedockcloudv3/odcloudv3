import {brandedEmail,oneDockSender} from "./email.ts";
import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";
import {stripeRequest} from "./billing.ts";
import {stripeConfig} from "./stripe-config.ts";
type DB=Pool|PoolClient;
const portalHash=(value:string)=>createHash("sha256").update(value).digest("hex");
export const businessSeatAmount=999;
export const businessMinSeats=2;
export const businessMaxSeats=100;
export function validBusinessSeats(seats:unknown):seats is number{return typeof seats==="number"&&Number.isSafeInteger(seats)&&seats>=businessMinSeats&&seats<=businessMaxSeats;}
async function activity(db:DB,id:string,owner:string,action:string){await db.query("INSERT INTO central_business_activity(group_id,actor_id,action) VALUES($1,$2,$3)",[id,owner,action]);}
export function businessPriceConfigured(){
 return /^price_[A-Za-z0-9]+$/.test(process.env.STRIPE_PRICE_BUSINESS_SEAT_MONTHLY??"")&&/^whsec_[A-Za-z0-9+\/=]+$/.test(process.env.STRIPE_CENTRAL_WEBHOOK_SECRET??"")&&!!stripeConfig();
}
export function validateBusinessSeatPrice(p:any){
 return p?.active===true&&p.currency==="usd"&&p.unit_amount===businessSeatAmount&&p.recurring?.interval==="month"&&p.recurring?.interval_count===1;
}
async function group(db:DB,owner:string,id:string,admin=false,active=true){
 const {rows:[g]}=await db.query("SELECT g.*,CASE WHEN g.owner_id=$2 THEN 'owner' ELSE m.role END AS access_role FROM central_subscription_groups g LEFT JOIN central_group_members m ON m.group_id=g.id AND m.user_id=$2 WHERE g.id=$1 AND g.kind='business' AND (g.owner_id=$2 OR (m.user_id=$2 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit))",[id,owner]);
 if(!g||(admin&&!["owner","admin"].includes(g.access_role))||(active&&(g.status!=="active"||!g.valid_until||new Date(g.valid_until)<=new Date())))throw new DriveError(403,"Business access unavailable.");return g;
}
export async function businessRead(db:Pool,owner:string){
 const {rows:groups}=await db.query("SELECT g.id,g.name,g.status,g.seat_limit,g.owner_id=$1 AS is_owner FROM central_subscription_groups g WHERE g.kind='business' AND (g.owner_id=$1 OR (g.status='active' AND g.valid_until>now() AND EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=g.id AND m.user_id=$1 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=g.id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<g.seat_limit))) ORDER BY g.created_at DESC",[owner]);
 const {rows:invites}=await db.query("SELECT i.id,g.name FROM central_group_invites i JOIN central_subscription_groups g ON g.id=i.group_id JOIN users u ON lower(u.email)=i.email WHERE u.id=$1 AND u.verified_at IS NOT NULL AND i.expires_at>now() AND g.kind='business' AND g.status='active' AND g.valid_until>now()",[owner]);return {groups,invites,price:{amount:businessSeatAmount,currency:"USD",minSeats:businessMinSeats,maxSeats:businessMaxSeats,available:businessPriceConfigured()}};
}
export async function businessDetails(db:Pool,owner:string,id:string){
 const g=await group(db,owner,id,false,false);
 const active=Boolean(g.status==="active"&&g.valid_until&&new Date(g.valid_until)>new Date());
 if(!active&&g.access_role!=="owner")throw new DriveError(403,"Business membership is inactive.");
 const admin=["owner","admin"].includes(g.access_role);
 const members=(await db.query("SELECT u.id AS user_id,'owner' AS role,u.email FROM users u WHERE u.id=$2 UNION ALL SELECT m.user_id,m.role,u.email FROM central_group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=$1 AND $3::boolean AND m.user_id<>$2",[id,g.owner_id,active])).rows;
 const invites=active&&admin?(await db.query("SELECT id,email,expires_at FROM central_group_invites WHERE group_id=$1 AND expires_at>now()",[id])).rows:[];
 const workspaces=(active||g.access_role==="owner")?(await db.query("SELECT w.id,w.name,COALESCE((SELECT json_agg(n ORDER BY n.created_at DESC) FROM (SELECT id,body,created_at FROM central_business_notes WHERE workspace_id=w.id ORDER BY created_at DESC LIMIT 50)n),'[]'::json) AS notes FROM central_business_workspaces w WHERE group_id=$1",[id])).rows:[];
 const tasks=active?(await db.query("SELECT t.id,t.workspace_id,t.title,t.status,t.assignee_id,u.email AS assignee_email,t.created_at,t.created_by FROM central_business_tasks t JOIN central_business_workspaces w ON w.id=t.workspace_id LEFT JOIN users u ON u.id=t.assignee_id WHERE w.group_id=$1 ORDER BY t.created_at DESC LIMIT 200",[id])).rows:[];
 const history=active&&admin?(await db.query("SELECT a.id,a.action,a.created_at,u.email AS actor FROM central_business_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.group_id=$1 ORDER BY a.created_at DESC LIMIT 100",[id])).rows:[];
 const clients=active&&admin?(await db.query("SELECT id,name,email,company,status,(portal_token_hash IS NOT NULL AND portal_revoked_at IS NULL AND portal_expires_at>now()) AS portal_active,portal_expires_at,created_at FROM central_business_clients WHERE group_id=$1 ORDER BY updated_at DESC LIMIT 200",[id])).rows:[];
 const workflows=active?(await db.query("SELECT w.id,w.workspace_id,bw.name AS workspace_name,w.client_id,c.name AS client_name,w.title,w.description,w.status,w.due_at,w.assigned_to,u.email AS assignee_email,w.sign_envelope_id,w.created_at,w.updated_at FROM central_business_workflows w LEFT JOIN central_business_workspaces bw ON bw.id=w.workspace_id AND bw.group_id=w.group_id LEFT JOIN central_business_clients c ON c.id=w.client_id LEFT JOIN users u ON u.id=w.assigned_to WHERE w.group_id=$1 AND (w.client_id IS NULL OR c.status='active') ORDER BY w.updated_at DESC LIMIT 200",[id])).rows:[];
 const sharedFiles=active?(await db.query("SELECT b.id,b.workspace_id,w.name AS workspace_name,b.client_id,c.name AS client_name,b.file_owner_id,b.file_id,f.name,b.created_at FROM central_business_files b JOIN files f ON f.owner_id=b.file_owner_id AND f.id=b.file_id LEFT JOIN central_business_workspaces w ON w.id=b.workspace_id AND w.group_id=b.group_id LEFT JOIN central_business_clients c ON c.id=b.client_id WHERE b.group_id=$1 ORDER BY b.created_at DESC LIMIT 200",[id])).rows:[];
 const signAvailable=active&&admin&&(await db.query("SELECT to_regclass('public.sign_envelopes') IS NOT NULL AND to_regclass('public.sign_recipients') IS NOT NULL AS available")).rows[0]?.available===true;
 const signatures=signAvailable?(await db.query("SELECT e.id,e.title,e.status,e.document_name,e.updated_at,e.expires_at,COALESCE(json_agg(json_build_object('name',r.name,'email',r.email,'role',r.role,'status',r.status) ORDER BY r.signing_order) FILTER(WHERE r.id IS NOT NULL),'[]'::json) AS recipients FROM sign_envelopes e LEFT JOIN sign_recipients r ON r.envelope_id=e.id AND r.owner_id=e.owner_id WHERE e.owner_id=$1 GROUP BY e.id ORDER BY e.updated_at DESC LIMIT 100",[g.owner_id])).rows:[];
 return {id:g.id,name:g.name,status:g.status,active,role:g.access_role,viewer:owner,seats:g.seat_limit,members,invites,workspaces,tasks,history,clients,workflows,sharedFiles,signatures,validUntil:g.valid_until,price:{amount:businessSeatAmount,currency:"USD",minSeats:businessMinSeats,maxSeats:businessMaxSeats,available:businessPriceConfigured()}};
}
export async function businessWrite(db:PoolClient,owner:string,body:Record<string,unknown>,origin:string){
 const action=String(body.operation);
 if(action==="accept"){
 const invite=folderId(body.invite,"invitation");
 const {rows:[i]}=await db.query("SELECT i.group_id FROM central_group_invites i JOIN users u ON lower(u.email)=i.email WHERE i.id=$1 AND u.id=$2 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND i.expires_at>now()",[invite,owner]);if(!i)throw new DriveError(404,"Invitation unavailable.");
 const {rows:[g]}=await db.query("SELECT * FROM central_subscription_groups WHERE id=$1 AND kind='business' AND status='active' AND valid_until>now() FOR UPDATE",[i.group_id]);if(!g)throw new DriveError(409,"Business inactive.");
 const valid=await db.query("SELECT 1 FROM central_group_invites WHERE id=$1 AND group_id=$2 AND expires_at>now()",[invite,g.id]);if(!valid.rowCount)throw new DriveError(409,"Invitation withdrawn.");
 const count=await db.query("SELECT count(*)::int AS n FROM central_group_members WHERE group_id=$1",[g.id]);if(count.rows[0].n+1>=g.seat_limit)throw new DriveError(409,"No available seats.");
 if(g.owner_id!==owner)await db.query("INSERT INTO central_group_members(group_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING",[g.id,owner]);await db.query("DELETE FROM central_group_invites WHERE id=$1",[invite]);await activity(db,g.id,owner,"join");return {ok:true};
 }
 const id=folderId(body.id,"business");await db.query("SELECT id FROM central_subscription_groups WHERE id=$1 FOR UPDATE",[id]);
 const privateActions=["rename","workspace","note"];
 const g=await group(db,owner,id,!["note","task-status"].includes(action),!["checkout","portal",...privateActions].includes(action));
 const active=Boolean(g.status==="active"&&g.valid_until&&new Date(g.valid_until)>new Date());
 if(privateActions.includes(action)&&!active&&g.access_role!=="owner")throw new DriveError(403,"Only the owner can access an inactive business workspace.");
 if(action==="rename"){if(g.access_role!=="owner")throw new DriveError(403,"Owner required.");const name=String(body.name??"").trim();if(!name||name.length>100)throw new DriveError(400,"Invalid business name.");await db.query("UPDATE central_subscription_groups SET name=$2 WHERE id=$1",[id,name]);return {ok:true};}
 if(action==="checkout"||action==="portal"){
 if(g.access_role!=="owner")throw new DriveError(403,"Billing owner required.");
 if(!stripeConfig()||!process.env.STRIPE_CENTRAL_WEBHOOK_SECRET)throw new DriveError(409,"Business billing unavailable.");
 if(action==="portal"){if(!g.stripe_customer)throw new DriveError(409,"No billing account.");const configuration=process.env.STRIPE_PORTAL_BUSINESS_CONFIG;if(!/^bpc_[A-Za-z0-9]+$/.test(configuration??""))throw new DriveError(409,"Billing portal configuration unavailable.");const s=await stripeRequest("billing_portal/sessions",{customer:g.stripe_customer,configuration:configuration!,return_url:origin+"/business?business="+encodeURIComponent(id)});return {url:s.url};}
 const seats=body.seats,price=process.env.STRIPE_PRICE_BUSINESS_SEAT_MONTHLY;
 if(!["draft","canceled"].includes(g.status)||!validBusinessSeats(seats)||!price||!businessPriceConfigured())throw new DriveError(409,"Business checkout unavailable.");
 if(body.amount!==businessSeatAmount*seats||body.currency!=="USD"||body.confirm!==true)throw new DriveError(409,"Confirm the current total and monthly renewal terms.");
 if(g.checkout_id){const s=await stripeRequest("checkout/sessions/"+g.checkout_id);if(s.status==="open"&&s.url&&s.metadata?.seats===String(seats))return {url:s.url};if(s.status==="open")await stripeRequest("checkout/sessions/"+g.checkout_id+"/expire",{});if(s.status==="complete"&&g.status==="draft")throw new DriveError(409,"Payment is being verified. Refresh your business account shortly.");}
 if(g.stripe_customer){const subscriptions=await stripeRequest("subscriptions?"+new URLSearchParams({customer:g.stripe_customer,status:"all",limit:"100"}));if(subscriptions.has_more||subscriptions.data.some((s:any)=>!["canceled","incomplete_expired"].includes(s.status)))throw new DriveError(409,"Manage the existing subscription through billing.");}
 const p=await stripeRequest("prices/"+price);if(!validateBusinessSeatPrice(p))throw new DriveError(409,"Invalid seat price.");
 const customer=g.stripe_customer??(await stripeRequest("customers",{"metadata[platform]":"zunko","metadata[service]":"business","metadata[group_id]":id},"zunko-business-customer-"+id)).id;
 const s=await stripeRequest("checkout/sessions",{mode:"subscription",customer,"line_items[0][price]":price,"line_items[0][quantity]":String(seats),success_url:origin+"/business?business="+encodeURIComponent(id)+"&billing=success",cancel_url:origin+"/business?business="+encodeURIComponent(id)+"&billing=cancelled","metadata[seats]":String(seats),"metadata[platform]":"zunko","metadata[service]":"business","metadata[group_id]":id,"subscription_data[metadata][platform]":"zunko","subscription_data[metadata][service]":"business","subscription_data[metadata][group_id]":id},"zunko-business-checkout-"+id+"-"+(g.checkout_id??"initial")+"-"+seats);
 await db.query("UPDATE central_subscription_groups SET stripe_customer=$2,checkout_id=$3 WHERE id=$1",[id,customer,s.id]);return {url:s.url};
 }
 if(action==="invite"){const email=String(body.email??"").trim().toLowerCase();if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw new DriveError(400,"Invalid email.");
 const existing=await db.query("SELECT 1 FROM users u WHERE lower(u.email)=$2 AND (u.id=$3 OR EXISTS(SELECT 1 FROM central_group_members m WHERE m.group_id=$1 AND m.user_id=u.id))",[id,email,g.owner_id]);if(existing.rowCount)throw new DriveError(409,"Already a team member.");
 const capacity=await db.query("SELECT (SELECT count(*) FROM central_group_members WHERE group_id=$1)+(SELECT count(*) FROM central_group_invites WHERE group_id=$1 AND expires_at>now() AND email<>$2)+1 AS occupied",[id,email]);if(Number(capacity.rows[0].occupied)>=g.seat_limit)throw new DriveError(409,"No unreserved seats. Remove a member or revoke an invitation first.");
 await db.query("INSERT INTO central_group_invites(group_id,email) VALUES($1,$2) ON CONFLICT(group_id,email) DO UPDATE SET expires_at=now()+interval '7 days',delivered_at=NULL,delivery_attempted_at=NULL",[id,email]);}
 else if(action==="revoke")await db.query("DELETE FROM central_group_invites WHERE group_id=$1 AND id=$2",[id,folderId(body.invite)]);
 else if(action==="remove"||action==="role"){if(g.access_role!=="owner")throw new DriveError(403,"Owner required.");const member=folderId(body.member);if(action==="remove"){await db.query("UPDATE central_business_tasks t SET assignee_id=NULL FROM central_business_workspaces w WHERE t.workspace_id=w.id AND w.group_id=$1 AND t.assignee_id=$2",[id,member]);await db.query("DELETE FROM central_group_members WHERE group_id=$1 AND user_id=$2",[id,member]);}else{if(!["admin","member"].includes(String(body.role)))throw new DriveError(400,"Invalid role.");await db.query("UPDATE central_group_members SET role=$3 WHERE group_id=$1 AND user_id=$2",[id,member,body.role]);}}
 else if(action==="workspace"){const name=String(body.name??"").trim();if(!name||name.length>100)throw new DriveError(400,"Invalid workspace name.");await db.query("INSERT INTO central_business_workspaces(group_id,name) VALUES($1,$2)",[id,name]);}
 else if(action==="note"){const note=String(body.note??"").trim();if(!note||note.length>10000)throw new DriveError(400,"Invalid note.");const r=await db.query("INSERT INTO central_business_notes(workspace_id,author_id,body) SELECT id,$3,$4 FROM central_business_workspaces WHERE id=$1 AND group_id=$2",[folderId(body.workspace),id,owner,note]);if(!r.rowCount)throw new DriveError(404,"Workspace unavailable.");}
 else if(action==="task-create"){
 const title=String(body.title??"").trim(),workspace=folderId(body.workspace,"workspace"),assignee=body.assignee?folderId(body.assignee,"assignee"):null;
 if(!title||title.length>180)throw new DriveError(400,"Enter a task title up to 180 characters.");
 if(assignee&&assignee!==g.owner_id){const member=await db.query("SELECT 1 FROM central_group_members m WHERE m.group_id=$1 AND m.user_id=$2 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=m.group_id AND (earlier.joined_at,earlier.user_id)<=(m.joined_at,m.user_id))<$3",[id,assignee,g.seat_limit]);if(!member.rowCount)throw new DriveError(400,"Assignee must be an active team member.");}
 const r=await db.query("INSERT INTO central_business_tasks(workspace_id,title,assignee_id,created_by) SELECT id,$3,$4,$5 FROM central_business_workspaces WHERE id=$1 AND group_id=$2",[workspace,id,title,assignee,owner]);if(!r.rowCount)throw new DriveError(404,"Workspace unavailable.");
 }
 else if(action==="task-status"){
 const status=String(body.status);if(!["todo","doing","done"].includes(status))throw new DriveError(400,"Invalid task status.");
 const r=await db.query("UPDATE central_business_tasks t SET status=$3,updated_at=now() FROM central_business_workspaces w WHERE t.workspace_id=w.id AND t.id=$1 AND w.group_id=$2 AND ($4::boolean OR t.assignee_id=$5 OR t.created_by=$5)",[folderId(body.task,"task"),id,status,["owner","admin"].includes(g.access_role),owner]);if(!r.rowCount)throw new DriveError(403,"Task unavailable or permission denied.");
 }
 else if(action==="client-create"){
  const name=String(body.name??"").trim(),email=String(body.email??"").trim().toLowerCase(),company=String(body.company??"").trim();
  if(!name||name.length>120||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||company.length>160)throw new DriveError(400,"Enter a valid client name, email and company.");
  await db.query("INSERT INTO central_business_clients(group_id,name,email,company,created_by) VALUES($1,$2,$3,$4,$5)",[id,name,email,company,owner]);
 }
 else if(action==="client-update"){
  const client=folderId(body.client,"client"),state=String(body.status);
  if(!["active","archived"].includes(state))throw new DriveError(400,"Invalid client status.");
  const r=await db.query("UPDATE central_business_clients SET status=$3,updated_at=now(),portal_revoked_at=CASE WHEN $3='archived' THEN now() ELSE portal_revoked_at END,portal_token_hash=CASE WHEN $3='archived' THEN NULL ELSE portal_token_hash END WHERE group_id=$1 AND id=$2",[id,client,state]);if(!r.rowCount)throw new DriveError(404,"Client not found.");if(state==="archived")await db.query("DELETE FROM central_business_portal_sessions WHERE client_id=$1",[client]);
 }
 else if(action==="client-portal"){
  const client=folderId(body.client,"client"),token=randomBytes(32).toString("base64url");
  await db.query("DELETE FROM central_business_portal_sessions WHERE client_id=$1",[client]);
  const r=await db.query("UPDATE central_business_clients SET portal_token_hash=$3,portal_expires_at=now()+interval '30 days',portal_revoked_at=NULL,updated_at=now() WHERE group_id=$1 AND id=$2 AND status='active'",[id,client,portalHash(token)]);if(!r.rowCount)throw new DriveError(404,"Active client not found.");
  await activity(db,id,owner,"client-portal");return {ok:true,portalUrl:origin+"/client-portal#token="+encodeURIComponent(token)};
 }
 else if(action==="client-portal-revoke"){
  const client=folderId(body.client,"client"),r=await db.query("UPDATE central_business_clients SET portal_revoked_at=now(),portal_token_hash=NULL,updated_at=now() WHERE group_id=$1 AND id=$2",[id,client]);if(!r.rowCount)throw new DriveError(404,"Client not found.");await db.query("DELETE FROM central_business_portal_sessions WHERE client_id=$1",[client]);
 }
 else if(action==="workflow-create"){
  const title=String(body.title??"").trim(),description=String(body.description??"").trim(),workspace=body.workspace?folderId(body.workspace,"workspace"):null,client=body.client?folderId(body.client,"client"):null,assignee=body.assignee?folderId(body.assignee,"assignee"):null,due=body.dueAt?new Date(String(body.dueAt)):null;
  if(!title||title.length>180||description.length>5000||(due&&(!Number.isFinite(due.getTime())||due.getTime()<Date.now()-86400000)))throw new DriveError(400,"Check the workflow title, description and due date.");
  if(workspace){const w=await db.query("SELECT 1 FROM central_business_workspaces WHERE group_id=$1 AND id=$2",[id,workspace]);if(!w.rowCount)throw new DriveError(404,"Business workspace not found.");}
  if(client){const c=await db.query("SELECT 1 FROM central_business_clients WHERE group_id=$1 AND id=$2 AND status='active'",[id,client]);if(!c.rowCount)throw new DriveError(404,"Active client not found.");}
  if(assignee&&assignee!==g.owner_id){const m=await db.query("SELECT 1 FROM central_group_members x WHERE x.group_id=$1 AND x.user_id=$2 AND (SELECT count(*) FROM central_group_members earlier WHERE earlier.group_id=x.group_id AND (earlier.joined_at,earlier.user_id)<=(x.joined_at,x.user_id))<$3",[id,assignee,g.seat_limit]);if(!m.rowCount)throw new DriveError(400,"Assignee must be a business team member.");}
  await db.query("INSERT INTO central_business_workflows(group_id,workspace_id,client_id,title,description,due_at,assigned_to,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[id,workspace,client,title,description,due,assignee,owner]);
 }
 else if(action==="workflow-update"){
  const workflow=folderId(body.workflow,"workflow"),state=String(body.status),description=String(body.description??"");
  if(!["draft","in_review","awaiting_signature","completed","archived"].includes(state)||description.length>5000)throw new DriveError(400,"Invalid workflow update.");
  const r=await db.query("UPDATE central_business_workflows SET status=$3,description=$4,updated_at=now() WHERE group_id=$1 AND id=$2",[id,workflow,state,description]);if(!r.rowCount)throw new DriveError(404,"Workflow not found.");
 }
 else if(action==="workflow-signature"){
  const workflow=folderId(body.workflow,"workflow"),envelope=folderId(body.envelope,"signature request");
  const e=await db.query("SELECT 1 FROM sign_envelopes WHERE owner_id=$1 AND id=$2",[g.owner_id,envelope]);if(!e.rowCount)throw new DriveError(404,"Signature request not found in the business owner account.");
  const r=await db.query("UPDATE central_business_workflows SET sign_envelope_id=$3,status='awaiting_signature',updated_at=now() WHERE group_id=$1 AND id=$2",[id,workflow,envelope]);if(!r.rowCount)throw new DriveError(404,"Workflow not found.");
 }
 else if(action==="share-file"){
  const file=folderId(body.file,"file"),workspace=body.workspace?folderId(body.workspace,"workspace"):null,client=body.client?folderId(body.client,"client"):null;
  const exists=await db.query("SELECT 1 FROM files WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL",[g.owner_id,file]);if(!exists.rowCount)throw new DriveError(404,"File not found in the business owner's Drive.");
  if(workspace){const w=await db.query("SELECT 1 FROM central_business_workspaces WHERE group_id=$1 AND id=$2",[id,workspace]);if(!w.rowCount)throw new DriveError(404,"Business workspace not found.");}
  if(client){const c=await db.query("SELECT 1 FROM central_business_clients WHERE group_id=$1 AND id=$2 AND status='active'",[id,client]);if(!c.rowCount)throw new DriveError(404,"Active client not found.");}
  await db.query("INSERT INTO central_business_files(group_id,workspace_id,file_owner_id,file_id,client_id,added_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",[id,workspace,g.owner_id,file,client,owner]);
 }
 else if(action==="unshare-file"){
  const r=await db.query("DELETE FROM central_business_files WHERE group_id=$1 AND id=$2",[id,folderId(body.share,"shared file")]);if(!r.rowCount)throw new DriveError(404,"Shared file not found.");
 }
 else throw new DriveError(400,"Unknown business operation.");
 if(active)await activity(db,id,owner,action);return {ok:true};
}
export async function businessInvoices(db:Pool,owner:string,id:string){const g=await group(db,owner,id,true,false);if(g.access_role!=="owner")throw new DriveError(403,"Billing owner required.");if(!g.stripe_customer)return {invoices:[]};const r=await stripeRequest("invoices?"+new URLSearchParams({customer:g.stripe_customer,limit:"50"}));return {invoices:r.data.map((i:any)=>({id:i.id,status:i.status,amount:i.amount_paid,currency:i.currency,pdf:i.invoice_pdf,created:i.created}))};}
export async function businessEvent(db:PoolClient,object:any){
 if((object.metadata?.platform&&object.metadata.platform!=="zunko")||(object.metadata?.service&&object.metadata.service!=="business")||typeof object.customer!=="string")return;
 const {rows:[g]}=await db.query("SELECT * FROM central_subscription_groups WHERE kind='business' AND stripe_customer=$1 FOR UPDATE",[object.customer]);if(!g)return;
 const id=String(g.id);if(object.metadata?.group_id&&object.metadata.group_id!==id)return;
 const r=await stripeRequest("subscriptions?"+new URLSearchParams({customer:g.stripe_customer,status:"all",limit:"100"}));if(r.has_more)throw Error("Business reconciliation pagination required");
 const s=r.data.find((s:any)=>s.metadata?.platform==="zunko"&&s.metadata?.service==="business"&&s.metadata?.group_id===id&&s.items?.data?.length===1&&s.items.data[0].price.id===process.env.STRIPE_PRICE_BUSINESS_SEAT_MONTHLY&&["active","trialing"].includes(s.status));
 if(!s){await db.query("UPDATE central_subscription_groups SET status='canceled',valid_until=now() WHERE id=$1 AND status='active'",[id]);return;}
 const item=s.items.data[0],end=item.current_period_end??s.current_period_end;if(!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>1000||!Number.isFinite(end))throw Error("Invalid business subscription");
 await db.query("UPDATE central_subscription_groups SET status='active',stripe_subscription=$2,seat_limit=$3,valid_until=to_timestamp($4) WHERE id=$1",[id,s.id,item.quantity,end]);
}

export function startBusinessInvitations(pool:Pool,origin:string,key:Buffer){
 let running=false;const run=async()=>{if(running||!process.env.RESEND_API_KEY||!process.env.ACCOUNT_EMAIL_FROM)return;running=true;try{
 const {rows}=await pool.query("WITH due AS (SELECT i.id FROM central_group_invites i JOIN central_subscription_groups g ON g.id=i.group_id WHERE g.kind IN ('business','family') AND g.status='active' AND g.valid_until>now() AND i.expires_at>now() AND i.delivered_at IS NULL AND NOT EXISTS (SELECT 1 FROM email_unsubscriptions opt WHERE opt.recipient_hash=encode(sha256(convert_to(lower(trim(i.email)), 'UTF8')), 'hex')) AND (i.delivery_attempted_at IS NULL OR i.delivery_attempted_at<now()-interval '1 hour') LIMIT 20 FOR UPDATE OF i SKIP LOCKED) UPDATE central_group_invites i SET delivery_attempted_at=now() FROM due,central_subscription_groups g WHERE i.id=due.id AND g.id=i.group_id RETURNING i.id,i.email,i.expires_at,g.name,g.kind");
 for(const i of rows){try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"zunko-business-invite-"+i.id+"-"+new Date(i.expires_at).getTime()},body:JSON.stringify({from:oneDockSender(process.env.ACCOUNT_EMAIL_FROM!),...brandedEmail(origin,key,i.email,
    "Your OneDock "+(i.kind==="family"?"Family":"Business")+" invitation",
    "You have been invited to join "+i.name+". Sign in or register with this email and accept before "+new Date(i.expires_at).toISOString().slice(0,10)+".",
    "View invitation",origin+(i.kind==="family"?"/storage#family-membership":"/business"))}),signal:AbortSignal.timeout(8000)});if(response.ok)await pool.query("UPDATE central_group_invites SET delivered_at=now() WHERE id=$1 AND expires_at=$2",[i.id,i.expires_at]);await response.body?.cancel();}catch{console.warn("Business invitation delivery failed");}}
 }catch{console.warn("Business invitation worker failed");}finally{running=false;}};void run();setInterval(()=>void run(),60000).unref();
}

export async function createBusinessPortalSession(db:Pool,token:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(token))throw new DriveError(401,"This client portal link is invalid or expired.");
 const {rows:[client]}=await db.query("SELECT id,portal_expires_at FROM central_business_clients c JOIN central_subscription_groups g ON g.id=c.group_id WHERE c.portal_token_hash=$1 AND c.portal_revoked_at IS NULL AND c.portal_expires_at>now() AND c.status='active' AND g.kind='business' AND g.status='active' AND g.valid_until>now()",[portalHash(token)]);
 if(!client)throw new DriveError(401,"This client portal link is invalid or expired.");
 const session=randomBytes(32).toString("base64url");
 await db.query("INSERT INTO central_business_portal_sessions(client_id,token_hash,expires_at) VALUES($1,$2,LEAST(now()+interval '24 hours',$3))",[client.id,portalHash(session),client.portal_expires_at]);
 return session;
}
export async function businessPortalRead(db:Pool,session:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(session))throw new DriveError(401,"Client portal session has expired. Reopen your invitation link.");
 const {rows:[client]}=await db.query("SELECT c.id,c.name,c.company,g.name AS business_name,g.id AS group_id FROM central_business_portal_sessions s JOIN central_business_clients c ON c.id=s.client_id JOIN central_subscription_groups g ON g.id=c.group_id WHERE s.token_hash=$1 AND s.expires_at>now() AND c.portal_revoked_at IS NULL AND c.portal_expires_at>now() AND c.status='active' AND g.kind='business' AND g.status='active' AND g.valid_until>now()",[portalHash(session)]);
 if(!client)throw new DriveError(401,"Client portal session has expired or been revoked.");
 await db.query("UPDATE central_business_portal_sessions SET last_used_at=now() WHERE token_hash=$1",[portalHash(session)]);
 const workflows=(await db.query("SELECT id,title,description,status,due_at,updated_at FROM central_business_workflows WHERE group_id=$1 AND client_id=$2 AND status<>'archived' ORDER BY updated_at DESC LIMIT 100",[client.group_id,client.id])).rows;
 const files=(await db.query("SELECT b.id,f.name,b.created_at FROM central_business_files b JOIN files f ON f.owner_id=b.file_owner_id AND f.id=b.file_id WHERE b.group_id=$1 AND b.client_id=$2 AND f.deleted_at IS NULL ORDER BY b.created_at DESC LIMIT 100",[client.group_id,client.id])).rows;
 return {client:{name:client.name,company:client.company},business:{name:client.business_name},workflows,files};
}
export async function businessPortalFileRead(db:Pool,session:string,shareId:string){
 if(!/^[A-Za-z0-9_-]{40,60}$/.test(session))throw new DriveError(401,"Client portal session has expired. Reopen your invitation link.");
 const {rows:[file]}=await db.query("SELECT b.file_owner_id,b.file_id FROM central_business_portal_sessions s JOIN central_business_clients c ON c.id=s.client_id JOIN central_subscription_groups g ON g.id=c.group_id JOIN central_business_files b ON b.group_id=g.id AND b.client_id=c.id JOIN files f ON f.owner_id=b.file_owner_id AND f.id=b.file_id WHERE s.token_hash=$1 AND s.expires_at>now() AND c.portal_revoked_at IS NULL AND c.portal_expires_at>now() AND c.status='active' AND g.status='active' AND g.valid_until>now() AND b.id=$2 AND f.deleted_at IS NULL",[portalHash(session),folderId(shareId,"shared file")]);
 if(!file)throw new DriveError(404,"Shared client file not found.");await db.query("UPDATE central_business_portal_sessions SET last_used_at=now() WHERE token_hash=$1",[portalHash(session)]);return file;
}
export async function businessFileRead(db:Pool,owner:string,shareId:string){
 const {rows:[file]}=await db.query("SELECT b.group_id,b.file_owner_id,b.file_id FROM central_business_files b WHERE b.id=$1",[folderId(shareId,"shared file")]);
 if(!file)throw new DriveError(404,"Shared file not found.");await group(db,owner,file.group_id,false,true);return file;
}

export async function businessDriveFiles(db:Pool,owner:string,id:string){
 const g=await group(db,owner,folderId(id,"business"),true,true);
 const {rows}=await db.query("SELECT f.id,f.name,f.created_at FROM files f WHERE f.owner_id=$1 AND f.deleted_at IS NULL ORDER BY f.created_at DESC LIMIT 200",[g.owner_id]);
 return {files:rows};
}

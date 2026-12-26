import {configuredAccess} from "./shared-access.ts";
import {consumeFeature} from "./feature-usage.ts";
import {applicationEntitlement} from "./entitlements.ts";
import {stripeRequest} from "./billing.ts";
import {officeCheckoutConfigured} from "./office-billing.ts";
import type {Pool,PoolClient} from "pg";
import {createHash,randomBytes} from "node:crypto";
import {DriveError,folderId} from "./drive.ts";
export function officeKind(value:unknown){if(value!=="writer"&&value!=="sheets"&&value!=="slides")throw new DriveError(400,"Invalid office application.");return value;}
export function officeTitle(value:unknown){if(typeof value!=="string"||!value.trim()||value.trim().length>200||/[\x00-\x1f]/.test(value))throw new DriveError(400,"Enter a document title.");return value.trim();}
export function initialContent(kind:string){return kind==="writer"?{type:"doc",content:[{type:"paragraph"}]}:kind==="sheets"?{sheets:[{name:"Sheet 1",cells:{}}]}:{slides:[{elements:[]}]};}
function documentContent(content: unknown) {
  if (!content || typeof content !== "object" || Array.isArray(content)) throw new DriveError(400, "Invalid document content.");
  const json = JSON.stringify(content);
  if (Buffer.byteLength(json) > 262144) throw new DriveError(400, "Document content exceeds 256 KiB.");
  return json;
}
async function enabled(db:Pool|PoolClient,kind:string){const {rows:[flag]}=await db.query("SELECT enabled FROM feature_flags WHERE key=$1",["office_"+kind]);if(!flag?.enabled)throw new DriveError(403,"Application is disabled.");}
export async function officeAdmin(db:Pool|PoolClient,actor:string,body?:Record<string,unknown>,q=new URLSearchParams()){
 const {rows:[user]}=await db.query("SELECT email FROM users WHERE id=$1",[actor]);
 const admins=(process.env.OFFICE_ADMIN_EMAILS??"").split(",").map(v=>v.trim().toLowerCase()).filter(Boolean);
 if(!user||!admins.includes(user.email.toLowerCase()))throw new DriveError(403,"Office administrator access required.");
 if(!body){
  const search=(q.get("q")??"").trim(),plan=q.get("plan")??"",page=Number(q.get("page")??1);
  if(search.length>254||!["","standard","premium"].includes(plan)||!Number.isSafeInteger(page)||page<1||page>10000)throw new DriveError(400,"Invalid subscription filter.");
  if(q.get("service")==="drive"){
   const {rows}=await db.query(`SELECT u.id,u.email,s.plan_key AS plan_id,s.status,s.stripe_id AS stripe_subscription
     FROM drive_billing_subscriptions s JOIN users u ON s.owner_id=u.id
     WHERE strpos(lower(u.email),lower($1))>0 OR $1=''
     ORDER BY lower(u.email),s.stripe_id LIMIT 51 OFFSET $2`,[search,(page-1)*50]);
   return {subscriptions:rows.slice(0,50),hasMore:rows.length>50};
  }
  const effective="CASE WHEN s.plan_id='premium' AND s.status IN ('active','trialing') THEN 'premium' ELSE 'standard' END";
  const {rows}=await db.query("SELECT u.id,u.email,"+effective+" AS plan_id,COALESCE(s.status,'active') AS status,s.updated_at,s.stripe_subscription FROM users u LEFT JOIN office_subscriptions s ON u.id=s.owner_id WHERE (strpos(lower(u.email),lower($1))>0 OR $1='') AND ($2='' OR ("+effective+")=$2) ORDER BY lower(u.email),u.id LIMIT 51 OFFSET $3",[search,plan,(page-1)*50]);
  const {rows:[totals]}=await db.query("SELECT count(*) FILTER (WHERE ("+effective+")='standard')::int AS standard,count(*) FILTER (WHERE ("+effective+")='premium')::int AS premium FROM users u LEFT JOIN office_subscriptions s ON u.id=s.owner_id");
  const {rows:history}=await db.query("SELECT a.created_at,u.email AS actor_email,t.email AS target_email,split_part(a.action,':',3) AS plan FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN users t ON t.id::text=split_part(a.action,':',2) WHERE a.action LIKE 'office.plan:%' ORDER BY a.id DESC LIMIT 100");
  const {rows:[billing]}=await db.query("SELECT count(*) FILTER (WHERE stripe_subscription IS NOT NULL AND status='active')::int AS paid_active,count(*) FILTER (WHERE stripe_subscription IS NOT NULL AND status='trialing')::int AS trials,count(*) FILTER (WHERE stripe_subscription IS NOT NULL AND status='past_due')::int AS past_due FROM office_subscriptions");return {subscriptions:rows.slice(0,50),hasMore:rows.length>50,totals,history,billing:{...billing,estimatedMonthlyPence:Number(billing?.paid_active??0)*399}};
 }
 if(body.action==="stop-renewal"){
  const service=body.service;
  const subscription=body.subscription;
  if((service!=="office"&&service!=="drive")||typeof subscription!=="string"||!/^sub_[A-Za-z0-9]+$/.test(subscription))throw new DriveError(400,"Invalid subscription.");
  const sql=service==="drive"
   ? "SELECT s.owner_id,c.stripe_customer FROM drive_billing_subscriptions s JOIN drive_billing_customers c USING(owner_id) WHERE s.stripe_id=$1"
   : "SELECT s.owner_id,c.stripe_customer FROM office_subscriptions s JOIN office_billing_customers c USING(owner_id) WHERE s.stripe_subscription=$1";
  const {rows:[local]}=await db.query(sql,[subscription]);
  if(!local)throw new DriveError(404,"Subscription not found.");
  const stripe=await stripeRequest("subscriptions/"+subscription);
  if(stripe.customer!==local.stripe_customer||(stripe.metadata?.platform&&stripe.metadata.platform!=="zunko")||
    (stripe.metadata?.service&&stripe.metadata.service!==service))throw new DriveError(409,"Subscription ownership could not be verified.");
  if(!stripe.cancel_at_period_end){
   await stripeRequest("subscriptions/"+subscription,{cancel_at_period_end:"true"});
   await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"billing.stop-renewal:"+local.owner_id+":"+service+":"+subscription]);
  }
  return {ok:true};
 }
 const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
 if(!email||!["standard","premium"].includes(String(body.plan)))throw new DriveError(400,"Enter an email and valid plan.");
 const {rows:[target]}=await db.query("SELECT id FROM users WHERE lower(email)=$1",[email]);
 if(!target)throw new DriveError(404,"Account not found.");
 return setOfficePlan(db,actor,target.id,body.plan);
}
export async function setOfficePlan(db:Pool|PoolClient,actor:string,target:string,plan:unknown){
 if(plan!=="standard"&&plan!=="premium")throw new DriveError(400,"Choose a valid Office plan.");
 const result=await db.query("WITH changed AS (INSERT INTO office_subscriptions(owner_id,plan_id,status) VALUES($1,$2,'active') ON CONFLICT(owner_id) DO UPDATE SET plan_id=EXCLUDED.plan_id,status=EXCLUDED.status,updated_at=now() WHERE office_subscriptions.stripe_subscription IS NULL RETURNING owner_id) INSERT INTO audit_logs(actor_id,action) SELECT $3,$4 FROM changed",[target,plan,actor,"office.plan:"+target+":"+plan]);
 if(!result.rowCount)throw new DriveError(409,"Manage paid subscriptions through billing.");
 return {ok:true};
}
async function premiumOffice(db:Pool|PoolClient,owner:string){return (await applicationEntitlement(db,owner,"office")).premium;}
// Compare persisted premium metadata without blocking ordinary edits to existing files.
export function premiumMetadata(kind:string,content:unknown):unknown {
 const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
 const c=obj(content);
 if(kind==="writer")return {reviewBase:c.reviewBase??null,customStyles:obj(obj(c.layout).customStyles)};
 if(kind==="sheets")return (Array.isArray(c.sheets)?c.sheets:[]).flatMap((sheet,i)=>{const p=obj(sheet).pivots;return Array.isArray(p)&&p.length?[{index:i,pivots:p}]:[];});
 if(kind==="slides")return c.paletteAsset===true?{paletteAsset:true,palette:c.palette??null}:null;
 return null;
}
function canonical(v:unknown):string {
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 if(v&&typeof v==="object"){const o=v as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";}
 return JSON.stringify(v)??"null";
}
export function premiumMetadataChanged(kind:string,before:unknown,after:unknown){return canonical(premiumMetadata(kind,before))!==canonical(premiumMetadata(kind,after));}
async function enforcePremiumMetadata(db:PoolClient,actor:string,kind:string,before:unknown,after:unknown){
 if(!premiumMetadataChanged(kind,before,after))return;
 
 if(kind==="writer"){
 const a=premiumMetadata(kind,before) as Record<string,unknown>,b=premiumMetadata(kind,after) as Record<string,unknown>;
 if(canonical(a.reviewBase)!==canonical(b.reviewBase))await consumeFeature(db,actor,"office.changeTracking");
 if(canonical(a.customStyles)!==canonical(b.customStyles))await consumeFeature(db,actor,"office.customStyles");
 }else if(kind==="sheets")await consumeFeature(db,actor,"office.pivotSummaries");
 else if(kind==="slides")await consumeFeature(db,actor,"office.accountPalettes");
}
export async function officeRead(db:Pool,owner:string,action:string,q:URLSearchParams){
 if(action==="entitlements"){const paid=await premiumOffice(db,owner);return {accountId:owner,tier:paid?"premium":"standard",plans:[{id:"standard",name:"Standard",monthly:0},{id:"premium",name:"Premium",monthly:399}],currency:"GBP",checkoutEnabled:officeCheckoutConfigured(),features:{historyLimit:paid?100:10,changeTracking:(await configuredAccess(db,owner,"office.changeTracking"))?.allowed??paid,customStyles:(await configuredAccess(db,owner,"office.customStyles"))?.allowed??paid,pivotSummaries:(await configuredAccess(db,owner,"office.pivotSummaries"))?.allowed??paid,accountPalettes:(await configuredAccess(db,owner,"office.accountPalettes"))?.allowed??paid}};}
 if(action==="notifications"){const {rows}=await db.query("SELECT c.id::text,c.document_id,d.title,c.body,c.created_at,u.email FROM office_comment_mentions n JOIN office_comments c ON c.id=n.comment_id JOIN office_documents d ON d.id=c.document_id JOIN users u ON u.id=c.author_id WHERE n.user_id=$1 AND n.read_at IS NULL AND d.deleted_at IS NULL AND (d.owner_id=$1 OR EXISTS(SELECT 1 FROM office_members m WHERE m.document_id=d.id AND m.user_id=$1)) ORDER BY c.id DESC LIMIT 100",[owner]);return {notifications:rows};}
 if(action==="members"){
  const id=folderId(q.get("id"),"document");
  const {rows:[doc]}=await db.query("SELECT id FROM office_documents WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL",[id,owner]);
  if(!doc)throw new DriveError(404,"Document not found.");
  await db.query("UPDATE office_invitations SET status='expired',updated_at=now() WHERE document_id=$1 AND status IN ('pending','sent') AND expires_at<=now()",[id]);
  const {rows:members}=await db.query("SELECT m.user_id,u.email,m.role FROM office_members m JOIN users u ON u.id=m.user_id WHERE m.document_id=$1 ORDER BY lower(u.email)",[id]);
  const {rows:invitations}=await db.query("SELECT id::text,email,role,status,delivery_error,created_at,sent_at,expires_at,accepted_at FROM office_invitations WHERE document_id=$1 AND status<>'revoked' ORDER BY created_at DESC",[id]);
  return {members,invitations};
 }
 if(action==="shared"){const {rows}=await db.query("SELECT d.id,d.kind,d.title,d.revision,d.updated_at,m.role AS access_role FROM office_members m JOIN office_documents d ON d.id=m.document_id WHERE m.user_id=$1 AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 100",[owner]);return {documents:rows,hasMore:false};}if(action==="list"){const kind=q.get("kind")?officeKind(q.get("kind")):null,term=(q.get("q")??"").trim();if(term.length>200)throw new DriveError(400,"Search too long.");const page=Number(q.get("page")??1);if(!Number.isSafeInteger(page)||page<1||page>10000)throw new DriveError(400,"Invalid page.");const {rows}=await db.query("SELECT id,kind,title,revision,starred,deleted_at,updated_at,folder_id,forms_response FROM office_documents WHERE owner_id=$1 AND (deleted_at IS NOT NULL)=$2 AND ($3::text IS NULL OR kind=$3) AND ($4='' OR strpos(lower(title),lower($4))>0) AND (NOT $5::boolean OR starred) ORDER BY updated_at DESC,id LIMIT 51 OFFSET $6",[owner,q.get("trash")==="true",kind,term,q.get("starred")==="true",(page-1)*50]);return {documents:rows.slice(0,50),hasMore:rows.length>50};}
 const id=folderId(q.get("id"),"document");const {rows:[doc]}=await db.query("SELECT d.*,CASE WHEN d.owner_id=$1 THEN 'owner' ELSE COALESCE(m.role,(SELECT wm.role FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=d.id AND wm.user_id=$1 LIMIT 1)) END AS access_role FROM office_documents d LEFT JOIN office_members m ON m.document_id=d.id AND m.user_id=$1 WHERE d.id=$2 AND d.deleted_at IS NULL AND (d.owner_id=$1 OR m.user_id=$1 OR EXISTS(SELECT 1 FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=d.id AND wm.user_id=$1))",[owner,id]);if(!doc)throw new DriveError(404,"Document not found.");await enabled(db,doc.kind);if(action==="collaboration"){const {rows:presence}=await db.query("SELECT p.user_id,u.email,p.updated_at,p.position,p.revision FROM office_presence p JOIN users u ON u.id=p.user_id WHERE p.document_id=$1 AND p.updated_at>now()-interval '45 seconds' AND (p.user_id=$2 OR p.user_id=$3 OR EXISTS(SELECT 1 FROM office_members m WHERE m.document_id=p.document_id AND m.user_id=p.user_id) OR EXISTS(SELECT 1 FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=p.document_id AND wm.user_id=p.user_id)) ORDER BY p.updated_at DESC LIMIT 50",[id,owner,doc.owner_id]);const {rows:comments}=await db.query("SELECT c.id::text,c.parent_id::text,c.author_id,u.email,c.body,c.created_at,c.resolved_at FROM office_comments c JOIN users u ON u.id=c.author_id WHERE c.document_id=$1 ORDER BY c.id DESC LIMIT 100",[id]);const {rows:mentions}=await db.query("SELECT c.id::text,c.body,c.created_at FROM office_comment_mentions n JOIN office_comments c ON c.id=n.comment_id WHERE n.user_id=$1 AND c.document_id=$2 AND n.read_at IS NULL ORDER BY c.id DESC LIMIT 100",[owner,id]);return {presence,comments,mentions,revision:doc.revision,role:doc.access_role};}if(action==="members"){if(doc.access_role!=="owner")throw new DriveError(403,"Owner access required.");const {rows}=await db.query("SELECT m.user_id,m.role,u.email FROM office_members m JOIN users u ON u.id=m.user_id WHERE m.document_id=$1",[id]);return {members:rows};}if(action==="revision"){if(doc.access_role!=="owner")throw new DriveError(403,"Owner access required.");const revision=Number(q.get("revision"));if(!Number.isSafeInteger(revision)||revision<1)throw new DriveError(400,"Invalid revision.");const {rows:[version]}=await db.query("SELECT revision,title,content,created_at FROM (SELECT revision,title,content,created_at FROM office_revisions WHERE owner_id=$1 AND document_id=$2 ORDER BY revision DESC LIMIT $3) recent WHERE revision=$4",[owner,id,await premiumOffice(db,owner)?100:10,revision]);if(!version)throw new DriveError(404,"Revision unavailable.");return {document:{id:doc.id,kind:doc.kind,...version}};}if(action==="history"){if(doc.access_role!=="owner")throw new DriveError(403,"Owner access required.");const {rows}=await db.query("SELECT revision,title,created_at FROM office_revisions WHERE owner_id=$1 AND document_id=$2 ORDER BY revision DESC LIMIT $3",[owner,id,await premiumOffice(db,owner)?100:10]);return {revisions:rows};}return {document:doc.forms_response ? {...doc, access_role:"viewer"} : doc};
}
// Three-way merge only disjoint object fields; arrays and text remain atomic.
function canonicalOfficeValue(v:unknown):unknown{if(Array.isArray(v))return v.map(canonicalOfficeValue);if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonicalOfficeValue(x)]));return v;}
export function mergeOfficeValue(base:unknown,local:unknown,remote:unknown):unknown{
 const same=(a:unknown,b:unknown)=>JSON.stringify(canonicalOfficeValue(a))===JSON.stringify(canonicalOfficeValue(b));
 if(same(local,remote)||same(base,remote))return local;
 if(same(base,local))return remote;
 const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
 if(Array.isArray(base)&&Array.isArray(local)&&Array.isArray(remote)&&base.length===local.length&&base.length===remote.length&&base.every((v,i)=>record(v)&&record(local[i])&&record(remote[i])&&typeof (v.id??v.name)==="string"&&(v.id??v.name)===(local[i].id??local[i].name)&&(v.id??v.name)===(remote[i].id??remote[i].name)))return base.map((v,i)=>mergeOfficeValue(v,local[i],remote[i]));
 if(record(base)&&record(local)&&record(remote)){const result:Record<string,unknown>=Object.create(null);for(const k of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])){const value=mergeOfficeValue(base[k],local[k],remote[k]);if(value!==undefined)result[k]=value;}return result;}
 throw new DriveError(409,"Overlapping edits detected. Preserve your local copy and compare revisions.");
}
export function officePresencePosition(value:unknown,kind:string){if(!value||typeof value!=="object"||Array.isArray(value))return null;const p=value as Record<string,unknown>;if(kind==="writer"&&Number.isSafeInteger(p.start)&&Number.isSafeInteger(p.end)&&Number(p.start)>=0&&Number(p.end)>=Number(p.start)&&Number(p.end)<=262144)return {start:p.start,end:p.end};if(kind==="sheets"&&typeof p.cell==="string"&&/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(p.cell))return {cell:p.cell};if(kind==="slides"&&Number.isSafeInteger(p.slide)&&Number(p.slide)>=1&&Number(p.slide)<=100)return {slide:p.slide};return null;}
export async function officeWrite(db:PoolClient,owner:string,action:string,body:Record<string,unknown>){
  if (action === "create") {
    const kind = officeKind(body.kind);
    await enabled(db, kind);
    const title = officeTitle(body.title ?? "Untitled " + kind);
    const content = documentContent(
      body.content === undefined ? initialContent(kind) : body.content,
    );
    if (body.localId !== undefined) {
      const id = folderId(body.localId, "document");
      const {rows: [existing]} = await db.query(
        "SELECT * FROM office_documents WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL",
        [id, owner],
      );
      if (existing) return {document: existing, replayed: true};
      await enforcePremiumMetadata(db,owner,kind,initialContent(kind),JSON.parse(content));
      const {rows: [created]} = await db.query(
        `INSERT INTO office_documents (id, owner_id, kind, title, content)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING *`,
        [id, owner, kind, title, content],
      );
      if (!created) throw new DriveError(409,"Document ID already exists.");
      await snapshot(db, created);
      return {document: created};
    }
    await enforcePremiumMetadata(db,owner,kind,initialContent(kind),JSON.parse(content));
    const {rows: [doc]} = await db.query(
      `INSERT INTO office_documents (owner_id, kind, title, content)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [owner, kind, title, content],
    );
    await snapshot(db, doc);
    return {document: doc};
  }

  const id = folderId(body.id, "document");
  const {rows: [doc]} = await db.query(
    `SELECT d.*,
            CASE WHEN d.owner_id = $1 THEN 'owner' ELSE COALESCE(m.role,(SELECT wm.role FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=d.id AND wm.user_id=$1 LIMIT 1)) END AS access_role
     FROM office_documents d
     LEFT JOIN office_members m ON m.document_id = d.id AND m.user_id = $1
     WHERE d.id = $2 AND (d.owner_id = $1 OR m.user_id = $1 OR EXISTS(SELECT 1 FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=d.id AND wm.user_id=$1))
     FOR UPDATE OF d`,
    [owner, id],
  );
  if (!doc) throw new DriveError(404, "Document not found.");

  if (doc.owner_id !== owner) {
    const {rows: [member]} = await db.query(
      "SELECT COALESCE((SELECT role FROM office_members WHERE document_id=$1 AND user_id=$2),(SELECT wm.role FROM office_workspace_documents wd JOIN office_workspace_members wm ON wm.workspace_id=wd.workspace_id WHERE wd.document_id=$1 AND wm.user_id=$2 LIMIT 1)) AS role",
      [id, owner],
    );
    if (!member) throw new DriveError(404, "Document not found.");
    doc.access_role = member.role;
  }

  await enabled(db, doc.kind);
  if (doc.forms_response && !["duplicate", "move", "star"].includes(action)) {
    throw new DriveError(403, "This response workbook is managed by Forms. Duplicate it to edit or share a copy.");
  }
  if(["presence","comment","resolve-comment","read-mentions"].includes(action)){if(doc.deleted_at)throw new DriveError(404,"Document not found.");if(action==="presence"){const position=officePresencePosition(body.position,doc.kind);const revision=Number.isSafeInteger(body.revision)&&Number(body.revision)>0&&Number(body.revision)<=doc.revision?body.revision:null;await db.query("INSERT INTO office_presence(document_id,user_id,position,revision) VALUES($1,$2,$3,$4) ON CONFLICT(document_id,user_id) DO UPDATE SET updated_at=now(),position=EXCLUDED.position,revision=EXCLUDED.revision",[id,owner,position?JSON.stringify(position):null,revision]);return {ok:true};}if(action==="read-mentions"){await db.query("UPDATE office_comment_mentions n SET read_at=now() FROM office_comments c WHERE n.comment_id=c.id AND c.document_id=$1 AND n.user_id=$2 AND n.read_at IS NULL",[id,owner]);return {ok:true};}if(!["owner","editor","commenter"].includes(doc.access_role))throw new DriveError(403,"Commenting permission required.");if(action==="comment"){if(typeof body.text!=="string"||!body.text.trim()||body.text.trim().length>2000)throw new DriveError(400,"Enter a comment of 1–2000 characters.");let parent=null;if(body.parentId!=null){if(typeof body.parentId!=="string"||!/^[0-9]{1,18}$/.test(body.parentId))throw new DriveError(400,"Invalid parent comment.");const {rows:[p]}=await db.query("SELECT id FROM office_comments WHERE id=$1 AND document_id=$2 AND parent_id IS NULL",[body.parentId,id]);if(!p)throw new DriveError(404,"Parent comment unavailable.");parent=p.id;}const {rows:[created]}=await db.query("INSERT INTO office_comments(document_id,author_id,body,parent_id) VALUES($1,$2,$3,$4) RETURNING id",[id,owner,body.text.trim(),parent]);const emails=[...new Set(Array.from(body.text.matchAll(/@([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi),m=>m[1].toLowerCase()))].slice(0,20);if(emails.length)await db.query("INSERT INTO office_comment_mentions(comment_id,user_id) SELECT $1,u.id FROM users u WHERE lower(u.email)=ANY($2::text[]) AND u.id<>$3 AND (u.id=$4 OR EXISTS(SELECT 1 FROM office_members m WHERE m.document_id=$5 AND m.user_id=u.id)) ON CONFLICT DO NOTHING",[created.id,emails,owner,doc.owner_id,id]);return {ok:true};}if(typeof body.commentId!=="string"||!/^[0-9]{1,18}$/.test(body.commentId)||typeof body.resolved!=="boolean")throw new DriveError(400,"Invalid comment.");const result=await db.query("UPDATE office_comments SET resolved_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE document_id=$1 AND id=$2 AND (author_id=$4 OR $5)",[id,body.commentId,body.resolved,owner,doc.access_role==="owner"]);if(!result.rowCount)throw new DriveError(403,"Comment unavailable.");return {ok:true};}
  if (doc.access_role !== "owner" &&
      (doc.access_role !== "editor" || action !== "save")) {
    throw new DriveError(403, "Permission denied.");
  }

  if (action === "share" || action === "unshare") {
    if (doc.deleted_at) throw new DriveError(404, "Document not found.");

    if (action === "unshare") {
      if(body.invitationId!==undefined){
        await db.query("UPDATE office_invitations SET status='revoked',token_hash=encode(gen_random_bytes(32),'hex'),updated_at=now() WHERE id=$1 AND document_id=$2 AND invited_by=$3 AND status IN ('pending','sent')",[body.invitationId,id,owner]);
        return {ok:true};
      }
      await db.query("DELETE FROM office_members WHERE document_id=$1 AND user_id=$2",[id,folderId(body.userId,"user")]);
      return {ok:true};
    }
    if (typeof body.email !== "string" || body.email.length > 254 ||
        (!["viewer","commenter","editor"].includes(String(body.role)))) throw new DriveError(400,"Invalid invitation.");
    const email=body.email.trim().toLowerCase();
    if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)||/[\\x00-\\x1f\\x7f]/.test(email))throw new DriveError(400,"Enter a valid email address.");
    const {rows:[self]}=await db.query("SELECT email FROM users WHERE id=$1",[owner]);
    if(self?.email?.toLowerCase()===email)throw new DriveError(400,"You already own this document.");
    const {rows:[target]}=await db.query("SELECT id FROM users WHERE lower(email)=lower($1) AND verified_at IS NOT NULL",[email]);
    if(target){
      await db.query("INSERT INTO office_members(document_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(document_id,user_id) DO UPDATE SET role=EXCLUDED.role",[id,target.id,body.role]);
      await db.query("UPDATE office_invitations SET status='revoked',updated_at=now() WHERE document_id=$1 AND lower(email)=lower($2) AND status IN ('pending','sent')",[id,email]);
      return {ok:true,member:true,email,role:body.role};
    }
    const raw=randomBytes(32).toString("hex"),hash=createHash("sha256").update(raw).digest("hex");
    await db.query("UPDATE office_invitations SET status='revoked',updated_at=now() WHERE document_id=$1 AND lower(email)=lower($2) AND status IN ('pending','sent')",[id,email]);
    const {rows:[invitation]}=await db.query("INSERT INTO office_invitations(document_id,invited_by,email,role,token_hash) VALUES($1,$2,$3,$4,$5) RETURNING id::text,email,role,status,expires_at",[id,owner,email,body.role,hash]);
    const {rows:[document]}=await db.query("SELECT title FROM office_documents WHERE id=$1",[id]);
    return {invitation,token:raw,documentTitle:document.title};
  }

  if (action === "trash" || action === "restore") {
    await db.query(
      `UPDATE office_documents
       SET deleted_at = CASE WHEN $3 THEN now() ELSE NULL END, updated_at = now()
       WHERE owner_id = $1 AND id = $2`,
      [owner, id, action === "trash"],
    );
    return {ok: true};
  }
 if(doc.deleted_at)throw new DriveError(404,"Document not found.");
 if(action==="move"){const folder=body.folder===null?null:folderId(body.folder,"folder");if(folder&&!(await db.query("SELECT 1 FROM folders WHERE owner_id=$1 AND id=$2",[owner,folder])).rowCount)throw new DriveError(404,"Folder not found.");await db.query("UPDATE office_documents SET folder_id=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,id,folder]);return {ok:true};}
 if(action==="star"){if(typeof body.starred!=="boolean")throw new DriveError(400,"Invalid favourite.");await db.query("UPDATE office_documents SET starred=$3 WHERE owner_id=$1 AND id=$2",[owner,id,body.starred]);return {ok:true};}
 if(action==="duplicate"){await enforcePremiumMetadata(db,owner,doc.kind,initialContent(doc.kind),doc.content);const {rows:[copy]}=await db.query("INSERT INTO office_documents(owner_id,kind,title,content) VALUES($1,$2,$3,$4) RETURNING *",[owner,doc.kind,("Copy of "+doc.title).slice(0,200),JSON.stringify(doc.content)]);await snapshot(db,copy);return {document:copy};}
 if(action==="recover"){if(body.revision!==doc.revision)throw new DriveError(409,"Document changed. Reload before restoring.");if(!Number.isSafeInteger(body.targetRevision))throw new DriveError(400,"Invalid revision.");const {rows:[old]}=await db.query("SELECT title,content FROM office_revisions WHERE owner_id=$1 AND document_id=$2 AND revision=$3",[owner,id,body.targetRevision]);if(!old)throw new DriveError(404,"Revision not found.");const historyLimit=await premiumOffice(db,owner)?100:10;{const {rows:[recent]}=await db.query("SELECT 1 FROM (SELECT revision FROM office_revisions WHERE owner_id=$1 AND document_id=$2 ORDER BY revision DESC LIMIT $4) recent WHERE revision=$3",[owner,id,body.targetRevision,historyLimit]);if(!recent)throw new DriveError(403,historyLimit===10?"Extended version history requires Office Premium.":"Revision is outside the Premium history limit.");}await enforcePremiumMetadata(db,owner,doc.kind,doc.content,old.content);const {rows:[saved]}=await db.query("UPDATE office_documents SET title=$3,content=$4,revision=revision+1,updated_at=now() WHERE owner_id=$1 AND id=$2 RETURNING *",[owner,id,old.title,JSON.stringify(old.content)]);await snapshot(db,saved);return {document:saved};}
 if(action!=="save"&&action!=="rename")throw new DriveError(404,"Unknown office action.");
 let title=body.title===undefined?doc.title:officeTitle(body.title),content=action==="rename"?doc.content:body.content;
 if(body.revision!==doc.revision){if(action!=="save"||body.merge!==true||!Number.isSafeInteger(body.revision)||Number(body.revision)<1||Number(body.revision)>=doc.revision)throw new DriveError(409,"Document changed. Reload before saving.");const {rows:[base]}=await db.query("SELECT title,content FROM office_revisions WHERE document_id=$1 AND owner_id=$2 AND revision=$3",[id,doc.owner_id,body.revision]);if(!base)throw new DriveError(409,"Base revision unavailable.");title=officeTitle(mergeOfficeValue(base.title,title,doc.title));content=mergeOfficeValue(base.content,content,doc.content);}
  await enforcePremiumMetadata(db,owner,doc.kind,doc.content,content);
  const {rows: [saved]} = await db.query(
    `UPDATE office_documents
     SET title = $3, content = $4, revision = revision + 1, updated_at = now()
     WHERE owner_id = $1 AND id = $2
     RETURNING *`,
    [doc.owner_id, id, title, documentContent(content)],
  );
  await snapshot(db, saved);
  return {document: saved};
}
async function snapshot(db:PoolClient,doc:{owner_id:string;id:string;revision:number;title:string;content:unknown}){await db.query("INSERT INTO office_revisions(owner_id,document_id,revision,title,content) VALUES($1,$2,$3,$4,$5)",[doc.owner_id,doc.id,doc.revision,doc.title,JSON.stringify(doc.content)]);}

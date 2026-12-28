import {ownerEmail,permissions,authorize,assignPermissions,listPermissions} from "./permissions.ts";
import {announcements,writeAnnouncement} from "./announcements.ts";
import {adminNews,saveNews,deleteNews} from "./news.ts";
import {adminReports} from "./admin-reports.ts";
import {withHistory,configHistory,compareVersion,restoreVersion} from "./config-history.ts";
import {isArea,readPresentation,savePresentation,defaults} from "./presentation.ts";
import {readMatrix,saveMatrix} from "./feature-matrix.ts";
import {accountExtras,controllableApps,editPolicy,future,revokeAccess} from "./account-controls.ts";
import {navigation,saveNavigation} from "./navigation.ts";
import {adRailAdmin,saveAdRail} from "./ad-rail.ts";
import {convertAdmin} from "./convert-membership.ts";
import {accessFeatures,accessPolicies,saveAccessPolicy} from "./shared-access.ts";
import {featureAnalytics} from "./feature-usage.ts";
import {verifySubscribers} from "./subscriber-verification.ts";
import {promotionList,createPromotion,disablePromotion,subscriptionRevenue} from "./subscription-revenue.ts";
import {configurePlanFeature,publishPlan,featureKeys} from "./plan-publishing.ts";
import {trialAnalytics} from "./trials.ts";
import {centralSubscriptions,subscriptionSummary,subscriptionCatalogue,subscriptionLifecycle,savePlanDraft} from "./subscriptions.ts";
import {drivePlans,stripePrice,billingHistory,stripeRequest} from "./billing.ts";
import type {Pool, PoolClient} from "pg";
import {DriveError, drivePage, folderId} from "./drive.ts";
import {storageUsage,defaultDriveQuotaBytes} from "./drive-files.ts";
import {setOfficePlan} from "./office.ts";
import {infrastructureOverview,setInfrastructureToggle,scanInfrastructure} from "./infrastructure-admin.ts";
import {mediaAdminRead,mediaAdminWrite} from "./media-admin.ts";
import type {FileStorage} from "./drive-files.ts";

export const adminServices = {
  downloads:"Downloads", family:"Family", business:"Business", flow:"Flow", tools:"Tools", convert:"Convert", convertPremium:"Convert Premium", drive:"Drive", office:"Office Suite", photos:"Photos", greetingCards:"Greeting Cards", calendars:"Photo Calendars", music:"Music", musicRadio:"Internet Radio", musicMetadata:"Music metadata", musicPlaylists:"Music playlists", musicHistory:"Music listening history", videos:"Videos",
  transfer:"Transfer", vault:"Vault", backup:"Backup", sync:"Windows Sync", life:"Life", connect:"Connect", booking:"Booking",
} as const;
type Service = keyof typeof adminServices;
type Queryable = Pick<Pool, "query">;
type AdminAccount = {id:string; email:string; verified_at?:Date | null; suspended_at?:Date | null};

export const adminEmail=ownerEmail;

export function canAdminister(account: AdminAccount) {
  return Boolean(account.verified_at && !account.suspended_at && adminEmail(account.email));
}

export function requireAdmin(account: AdminAccount) {
  if (!canAdminister(account)) throw new DriveError(403,"OneDock administrator access required.");
}

function key(service: Service) {
  return "maintenance:" + service;
}

type Flag={key:string;enabled:boolean;disabled:boolean;maintenance_message:string};
export async function serviceFlags(db:Queryable) {
  return (await db.query<Flag>("SELECT key,enabled,disabled,maintenance_message FROM feature_flags WHERE enabled AND key LIKE 'maintenance:%'")).rows;
}
export function serviceBlock(flags:Flag[],services:Service[]) {
  const matches=services.map(service=>flags.find(row=>row.key===key(service))).filter((row):row is Flag=>!!row);
  const flag=matches.find(row=>row.disabled)??matches[0];
  if(!flag)return;
  const name=adminServices[flag.key.slice("maintenance:".length) as Service];
  return flag.disabled?{status:403,message:name+" is disabled."}:
    {status:503,message:flag.maintenance_message||name+" is paused for maintenance. Try again later."};
}
export function pageServices(href:string):Service[] {
  const url=new URL(href,"https://zunko.invalid");
  const path=url.pathname;
  if(path==="/booking"||path==="/book"||path.startsWith("/book/"))return ["booking"];
  if(path==="/drive")return accountServices("drive/files",url.searchParams);
  if(path.startsWith("/life/")||path==="/life")return ["life"];
  if(path.startsWith("/office/")||path==="/forms/respond")return ["office"];
  const routes:Record<string,Service[]>={
    "/office":["office"],"/photos":["drive","photos"],
    "/music":["drive","music"],"/videos":["drive","videos"],
    "/radio":["drive","music","musicRadio"],
    "/transfer":["transfer"],"/backup":["backup"],"/sync":["sync"],"/vault":["vault"],
    "/download":["downloads"],"/life":["life"],"/family":["family"],"/business":["business"],"/convert":["convert"],"/tools":["tools"],
    "/connect":["connect"],"/connect/meetings":["connect"],"/booking":["booking"]
  };
  return routes[path]??[];
}
export async function requireService(db: Queryable, services: Service[]) {
  if (!services.length) return;
  const {rows} = await db.query<Flag>(`
    SELECT key,disabled,maintenance_message FROM feature_flags WHERE key=ANY($1::text[]) AND enabled`, [services.map(key)]);
  const block=serviceBlock(rows,services);
  if(block)throw new DriveError(block.status,block.message);
}

export function accountServices(action: string, query: URLSearchParams): Service[] {
  if(action.startsWith("booking/"))return ["booking"];
  if(action.startsWith("life/"))return ["life"];
  if(action==="family"||action.startsWith("family-"))return ["family"];
  if(action==="business"||action.startsWith("business-"))return ["business"];
  if (action.startsWith("office/") && action !== "office/admin") return ["office"];
  if (action.startsWith("vault/")) return ["vault"];
  if (action.startsWith("backup/") || action === "sync-backup" || action.startsWith("sync-backup-")) return ["backup"];
  if (action.startsWith("transfer/")) return ["transfer"];
  if (action.startsWith("sync-") && !["sync-disconnect","sync-revoke","sync-devices"].includes(action)) return ["sync","drive"];
  if (!action.startsWith("drive/")) return [];
  const scopes: Service[] = ["drive"];
  const view = query.get("view");
  if (action === "drive/office-preview" || action === "drive/office-source") scopes.push("office");
  if (action.includes("photo-") || action === "drive/preview" || action === "drive/files" && view === "photos") scopes.push("photos");
  if(action==="drive/radio-library")scopes.push("music","musicRadio");
  if(action.startsWith("drive/music")||action==="drive/shared-listen")scopes.push("music");
  if(action.startsWith("drive/flow-"))scopes.push("music","flow");
  if(action==="drive/photos-entitlements"||action.includes("album")||action==="drive/copy-photos")scopes.push("photos");
  if(action==="drive/music-header")scopes.push("music");
  if(action.includes("playlist"))scopes.push("musicPlaylists");
  if (action === "drive/listen" || action.includes("playlist") || action === "drive/files" && view === "music") scopes.push("music");
  if (action === "drive/watch" || action === "drive/files" && view === "videos") scopes.push("videos");
  return scopes;
}

const accountFields = `u.id,u.email,u.created_at,u.verified_at,u.suspended_at,p.display_name,p.username,
  COALESCE(q.override_limit_bytes,q.limit_bytes,$1)::text AS limit_bytes,
  q.override_limit_bytes::text AS override_limit_bytes,
  COALESCE(q.used_bytes,(SELECT sum(bytes) FROM storage_objects o WHERE o.owner_id=u.id),0)::text AS used_bytes,
  CASE WHEN os.plan_id='premium' AND os.status IN ('active','trialing') THEN 'premium' ELSE 'standard' END AS office_plan,
  (os.stripe_subscription IS NOT NULL) AS managed_office`;
const accountJoins = `FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
  LEFT JOIN storage_quotas q ON q.owner_id=u.id LEFT JOIN office_subscriptions os ON os.owner_id=u.id`;

const availableTiers = `SELECT p.plan_key,p.name,p.storage_bytes FROM central_subscription_plans p
  WHERE p.service='bundle' AND NOT p.draft AND (p.enabled OR p.plan_key IN ('premium','ultimate'))
  AND EXISTS (SELECT 1 FROM central_bundle_entitlements e WHERE e.plan_key=p.plan_key)`;

async function accountAccess(pool:Pool,id:string) {
  const [tiers,grants,overrides,policies,usage,summary]=await Promise.all([
    pool.query(availableTiers+" ORDER BY p.storage_bytes,p.name"),
    pool.query(`SELECT plan_key,valid_until FROM central_bundle_subscriptions WHERE owner_id=$1 AND source='manual'
      AND source_key=$2 AND status='active' AND (valid_until IS NULL OR valid_until>now())`,[id,"admin:"+id]),
    pool.query("SELECT feature_key,allowed FROM account_feature_overrides WHERE owner_id=$1",[id]),
    accessPolicies(pool),storageUsage(pool,id),centralSubscriptions(pool,id)
  ]);
  return {usage,access:{expires:grants.rows[0]?.valid_until??null,tiers:tiers.rows,tier:grants.rows[0]?.plan_key??"free",
    bundles:summary.bundlePlans,features:accessFeatures.map(key=>({
      key,policy:policies[key].mode,override:overrides.rows.find(row=>row.feature_key===key)?.allowed??null
    }))}};
}

export async function adminRead(pool: Pool, view: string, query: URLSearchParams, storage?:FileStorage) {
 if(view==="student-verifications"){
  await pool.query("ALTER TABLE student_verifications ADD COLUMN IF NOT EXISTS application_details jsonb NOT NULL DEFAULT '{}'::jsonb");
  const status=query.get("status")||"pending";
  if(!["pending","approved","rejected","all"].includes(status))throw new DriveError(400,"Invalid verification status.");
  const {rows}=await pool.query(`SELECT v.id,v.owner_id,u.email,v.institution_email,v.email_verified_at,
    v.application_details,v.status,v.submitted_at,v.reviewed_at,v.rejection_reason,
    v.student_id_object_key,v.selfie_object_key
    FROM student_verifications v JOIN users u ON u.id=v.owner_id
    WHERE ($1='all' OR v.status=$1) ORDER BY
      CASE WHEN v.status='pending' THEN 0 ELSE 1 END,v.submitted_at DESC LIMIT 100`,[status]);
  const submissions=await Promise.all(rows.map(async row=>({
    id:row.id,ownerId:row.owner_id,email:row.email,institutionEmail:row.institution_email,
    emailVerifiedAt:row.email_verified_at,details:row.application_details??{},status:row.status,submittedAt:row.submitted_at,
    reviewedAt:row.reviewed_at,rejectionReason:row.rejection_reason,
    studentIdUrl:storage?await storage.downloadUrl(row.student_id_object_key,undefined,300):null,
    selfieUrl:storage?await storage.downloadUrl(row.selfie_object_key,undefined,300):null
  })));
  return {submissions};
 }
 if(view==="student-verifications"){
  const status=query.get("status")||"pending";
  if(!["pending","approved","rejected","all"].includes(status))throw new DriveError(400,"Invalid verification status.");
  const {rows}=await pool.query(`SELECT v.id,v.owner_id,u.email,v.institution_email,v.email_verified_at,v.status,v.submitted_at,v.reviewed_at,v.rejection_reason,v.student_id_object_key,v.selfie_object_key FROM student_verifications v JOIN users u ON u.id=v.owner_id WHERE ($1='all' OR v.status=$1) ORDER BY CASE WHEN v.status='pending' THEN 0 ELSE 1 END,v.submitted_at DESC LIMIT 100`,[status]);
  return {submissions:await Promise.all(rows.map(async row=>({id:row.id,ownerId:row.owner_id,email:row.email,institutionEmail:row.institution_email,emailVerifiedAt:row.email_verified_at,status:row.status,submittedAt:row.submitted_at,reviewedAt:row.reviewed_at,rejectionReason:row.rejection_reason,studentIdUrl:storage?await storage.downloadUrl(row.student_id_object_key,undefined,300):null,selfieUrl:storage?await storage.downloadUrl(row.selfie_object_key,undefined,300):null})))};
 }
 if(view==="media-admin")return mediaAdminRead(pool,storage);
 if(view==="infrastructure")return infrastructureOverview(pool);
 if(view==="storage-admin"){
  const [totals,providers,largest,quotaDrift]=await Promise.all([
   pool.query(`SELECT count(*)::int AS objects,COALESCE(sum(bytes),0)::text AS bytes,
    count(*) FILTER(WHERE provider<>'r2')::int AS non_r2_objects FROM storage_objects`),
   pool.query(`SELECT provider,count(*)::int AS objects,COALESCE(sum(bytes),0)::text AS bytes
    FROM storage_objects GROUP BY provider ORDER BY sum(bytes) DESC`),
   pool.query(`SELECT u.id,u.email,COALESCE(q.used_bytes,0)::text AS used_bytes,
    COALESCE(q.limit_bytes,0)::text AS limit_bytes,COALESCE(q.override_limit_bytes,0)::text AS override_limit_bytes,
    COALESCE(s.bytes,0)::text AS object_bytes
    FROM users u LEFT JOIN storage_quotas q ON q.owner_id=u.id
    LEFT JOIN (SELECT owner_id,sum(bytes) AS bytes FROM storage_objects GROUP BY owner_id) s ON s.owner_id=u.id
    ORDER BY COALESCE(s.bytes,0) DESC LIMIT 20`),
   pool.query(`SELECT count(*)::int AS accounts FROM storage_quotas q
    WHERE q.used_bytes<>COALESCE((SELECT sum(o.bytes) FROM storage_objects o WHERE o.owner_id=q.owner_id),0)`)
  ]);
  const providerConfig = [
   {id:"r2",name:"Cloudflare R2",configured:!!(process.env.R2_ENDPOINT?.trim()&&process.env.R2_ACCESS_KEY_ID?.trim()&&process.env.R2_SECRET_ACCESS_KEY?.trim()&&process.env.R2_BUCKET_NAME?.trim()),environment:["R2_ENDPOINT","R2_ACCESS_KEY_ID","R2_SECRET_ACCESS_KEY","R2_BUCKET_NAME"],region:"auto"},
   {id:"backblaze",name:"Backblaze B2",configured:!!(process.env.B2_ENDPOINT?.trim()&&process.env.B2_ACCESS_KEY_ID?.trim()&&process.env.B2_SECRET_ACCESS_KEY?.trim()&&process.env.B2_BUCKET_NAME?.trim()),environment:["B2_ENDPOINT","B2_ACCESS_KEY_ID","B2_SECRET_ACCESS_KEY","B2_BUCKET_NAME"],region:"configured endpoint"}
  ];
  return {totals:totals.rows[0],providers:providers.rows,largest:largest.rows,quotaDrift:quotaDrift.rows[0].accounts,providerConfig};
 }

 if(view==="permissions")return listPermissions(pool);
 if(view==="announcements")return announcements(pool);
 if(view==="news")return adminNews(pool);
 if(view==="analytics")return adminReports(pool,query);
 if(view==="history")return configHistory(pool,query);
 if(view==="version")return compareVersion(pool,query);
 if(isArea(view))return {...(await readPresentation(pool))[view],defaults:defaults[view]};
 if(view==="matrix")return readMatrix(pool);
 if(view==="navigation")return navigation(pool);
 if(view==="ad-rail")return adRailAdmin(pool);
 if(view==="convert")return convertAdmin(pool);
  if(view==="trial-policy"){const policy=await pool.query("SELECT enabled,days,self_service,stripe_conversion FROM central_trial_policy WHERE id=true");const stats=await pool.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE revoked_at IS NULL AND ends_at>now())::int AS active,count(*) FILTER(WHERE revoked_at IS NULL AND ends_at<=now())::int AS expired,count(*) FILTER(WHERE revoked_at IS NOT NULL)::int AS revoked FROM central_trial_grants");return {policy:policy.rows[0],stats:stats.rows[0],analytics:await trialAnalytics(pool)};}
  if(view==="feature-access"){const history=await pool.query("SELECT action,created_at,actor_id FROM audit_logs WHERE action LIKE 'admin.feature-access:%' ORDER BY id DESC LIMIT 100");return {policies:await accessPolicies(pool),history:history.rows};}
  if(view==="feature-analytics")return featureAnalytics(pool);
  if(view==="subscriber-verification")return verifySubscribers(pool);
  if(view==="subscription-promotions")return promotionList(pool);
  if(view==="subscription-revenue")return subscriptionRevenue(pool);
  if(view==="subscription-catalogue"){const catalogue=await subscriptionCatalogue(pool);const features=await pool.query("SELECT * FROM central_plan_features ORDER BY feature_key");return {...catalogue,features:features.rows,featureKeys};}
  if(view==="subscription-lifecycle")return subscriptionLifecycle(pool,folderId(query.get("id"),"account"),query.get("before"));
  if(view==="subscription-summary")return subscriptionSummary(pool);
  if(view==="account-subscriptions")return centralSubscriptions(pool,folderId(query.get("id"),"account"));
  if(view==="music-report"){const result=await pool.query("SELECT d.file_id,f.name,d.status,d.detail,d.checked_at FROM music_admin_diagnostics d JOIN files f ON f.id=d.file_id WHERE f.deleted_at IS NULL AND ($1::uuid IS NULL OR d.file_id>$1) ORDER BY d.file_id LIMIT 1000",[query.get("after")?folderId(query.get("after"),"cursor"):null]);return {rows:result.rows,next:result.rows.length===1000?result.rows.at(-1).file_id:null};}
 if(view==="music"){
 const [stats,jobs,diagnostics,flags]=await Promise.all([
 pool.query("SELECT status,count(*)::int AS count FROM music_admin_diagnostics GROUP BY status"),
 pool.query("SELECT id,kind,state,scanned,issues,created_at,updated_at,error,attempts FROM music_admin_jobs ORDER BY created_at DESC LIMIT 20"),
 pool.query("SELECT d.file_id,f.name,d.status,d.detail,d.checked_at FROM music_admin_diagnostics d JOIN files f ON f.id=d.file_id WHERE f.deleted_at IS NULL AND d.status<>'ok' ORDER BY d.checked_at DESC LIMIT 100"),
 pool.query("SELECT key,enabled FROM feature_flags WHERE key LIKE 'maintenance:music%'")]);
 const settings=await pool.query("SELECT * FROM music_maintenance_settings WHERE id=true");return {settings:settings.rows[0],stats:stats.rows,jobs:jobs.rows,diagnostics:diagnostics.rows,services:Object.entries(adminServices).filter(([id])=>id.startsWith("music")).map(([id,name])=>({id,name,paused:flags.rows.some(r=>r.key==="maintenance:"+id&&r.enabled)}))};
 }
  if (view === "overview") {
    const [stats,flags] = await Promise.all([
      pool.query(`SELECT (SELECT count(*)::int FROM users) AS accounts,
        (SELECT count(*)::int FROM users WHERE suspended_at IS NOT NULL) AS suspended,
        (SELECT count(*)::int FROM users WHERE verified_at IS NULL AND suspended_at IS NULL) AS unverified,
        (SELECT count(*)::int FROM admin_deletion_requests) AS pending_deletions,
        (SELECT count(*)::int FROM users WHERE created_at >= now()-interval '7 days') AS recent,
        (SELECT COALESCE(sum(bytes),0)::text FROM storage_objects) AS storage_bytes,
        (SELECT count(*)::int FROM files WHERE deleted_at IS NULL) AS drive_files,
        (SELECT count(*)::int FROM office_documents) AS office_documents,
        (SELECT count(*)::int FROM share_links WHERE transfer_version_id IS NOT NULL AND revoked_at IS NULL AND expires_at>now()) AS transfers,
        (SELECT count(*)::int FROM sync_devices WHERE revoked_at IS NULL) AS sync_devices,
        (SELECT count(*)::int FROM drive_backup_sets) AS backup_sets`),
      pool.query<Flag>("SELECT key,enabled,disabled,maintenance_message FROM feature_flags WHERE key=ANY($1::text[])",[Object.keys(adminServices).map(service => key(service as Service))]),
    ]);
    return {stats:stats.rows[0],services:Object.entries(adminServices).map(([id,name])=>{
      const flag=flags.rows.find(row=>row.key==="maintenance:"+id);
      return {id,name,paused:!!flag?.enabled,state:!flag?.enabled?"enabled":flag.disabled?"disabled":"maintenance",
        message:flag?.maintenance_message??""};
    })};
  }
  if(view==="subscriptions"){
 const page=drivePage(query);
 const search=(query.get("q")??"").trim().slice(0,254); const {rows}=await pool.query("SELECT s.stripe_id,s.plan_key,s.status,s.updated_at,u.id AS owner_id,u.email FROM drive_billing_subscriptions s JOIN users u ON u.id=s.owner_id WHERE ($2='' OR strpos(lower(concat_ws(' ',u.email,s.plan_key,s.status)),lower($2))>0) ORDER BY s.updated_at DESC,s.stripe_id LIMIT 51 OFFSET $1",[50*(page-1),search]);
 const totals=await pool.query("SELECT plan_key,status,count(*)::int AS count FROM drive_billing_subscriptions GROUP BY plan_key,status");
 return {subscriptions:rows.slice(0,50),hasMore:rows.length>50,totals:totals.rows,plans:drivePlans.map(p=>({...p,monthlyConfigured:!!stripePrice(p.id,"monthly"),annualConfigured:!!stripePrice(p.id,"annual")}))};
 }
 if(view==="invoices"){const id=folderId(query.get("id"),"account");return billingHistory(pool,id);}
 if(view==="registrations"){const {rows}=await pool.query("SELECT to_char(d,'YYYY-MM-DD') AS day,count(u.id)::int AS registrations,count(u.verified_at)::int AS verified FROM generate_series(current_date-29,current_date,interval '1 day') d LEFT JOIN users u ON u.created_at>=d AND u.created_at<d+interval '1 day' GROUP BY d ORDER BY d");return {days:rows};}
 if(view==="deletions"){const {rows}=await pool.query("SELECT r.*,u.email FROM admin_deletion_requests r JOIN users u ON u.id=r.owner_id ORDER BY requested_at DESC LIMIT 100");return {requests:rows};}
  if (view === "accounts") {
    const search = (query.get("q") ?? "").trim();
    if (search.length > 254) throw new DriveError(400,"Search for up to 254 characters.");
    const page = drivePage(query);
    const {rows} = await pool.query(`SELECT ${accountFields} ${accountJoins}
      WHERE ($2='' OR strpos(lower(u.email),lower($2))>0 OR strpos(lower(COALESCE(p.username,'')),lower($2))>0 OR strpos(lower(COALESCE(p.display_name,'')),lower($2))>0) AND ($4='all' OR $4='active' AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL OR $4='suspended' AND u.suspended_at IS NOT NULL OR $4='unverified' AND u.verified_at IS NULL AND u.suspended_at IS NULL)
      ORDER BY CASE WHEN $5='newest' THEN u.created_at END DESC,
        CASE WHEN $5='storage' THEN COALESCE(q.used_bytes,(SELECT sum(bytes) FROM storage_objects o WHERE o.owner_id=u.id),0) END DESC,
        lower(u.email),u.id LIMIT 26 OFFSET $3`,[defaultDriveQuotaBytes,search,25*(page-1),query.get("status")||"all",query.get("sort")||"email"]);
    return {tiers:(await pool.query(availableTiers+" ORDER BY p.storage_bytes")).rows,accounts:rows.slice(0,25),hasMore:rows.length>25};
  }
  if (view === "account") {
    const id = folderId(query.get("id"),"account");
    const {rows:[account]} = await pool.query<AdminAccount & Record<string,unknown>>(
      `SELECT ${accountFields} ${accountJoins} WHERE u.id=$2`,[defaultDriveQuotaBytes,id]);
    if (!account) throw new DriveError(404,"Account not found.");
    const [sessions,devices,transfers] = await Promise.all([
      pool.query("SELECT count(*)::int AS count FROM sessions WHERE owner_id=$1 AND expires_at>now()",[id]),
      pool.query(`SELECT id,name,platform,last_seen_at FROM sync_devices
        WHERE owner_id=$1 AND revoked_at IS NULL ORDER BY last_seen_at DESC NULLS LAST LIMIT 20`,[id]),
      pool.query(`SELECT id,expires_at,download_count FROM share_links WHERE owner_id=$1 AND transfer_version_id IS NOT NULL
        AND revoked_at IS NULL AND expires_at>now() ORDER BY expires_at DESC,id LIMIT 50`,[id]),
    ]);
    const [activity,subscriptions,deletion]=await Promise.all([pool.query("SELECT action,created_at FROM audit_logs WHERE actor_id=$1 OR (action LIKE 'admin.%' AND split_part(action,':',2)=$1::text) ORDER BY id DESC LIMIT 50",[id]),pool.query("SELECT stripe_id,plan_key,status,updated_at FROM drive_billing_subscriptions WHERE owner_id=$1 ORDER BY updated_at DESC",[id]),pool.query("SELECT requested_at,reason FROM admin_deletion_requests WHERE owner_id=$1",[id])]);
 const [{usage,access},extras]=await Promise.all([accountAccess(pool,id),accountExtras(pool,id)]);
 const apps=controllableApps.map(key=>({key,name:adminServices[key as Service]}));
 return {access,extras,apps,activity:activity.rows,subscriptions:subscriptions.rows,deletion:deletion.rows[0]||null,account:{...account,...usage,isAdministrator:adminEmail(account.email)}, sessions:sessions.rows[0].count,
      devices:devices.rows,transfers:transfers.rows};
  }
  if (view === "audit") {
    const page=drivePage(query);
    const {rows} = await pool.query(`SELECT a.id,a.action,a.created_at,u.email AS actor,t.email AS target_email
      FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
      LEFT JOIN users t ON t.id::text=split_part(a.action,':',2)
      WHERE (a.action LIKE 'admin.%' OR a.action LIKE 'office.plan:%')
        AND ($2='' OR strpos(lower(concat_ws(' ',a.action,u.email,t.email)),lower($2))>0)
      ORDER BY a.id DESC LIMIT 51 OFFSET $1`,[50*(page-1),(query.get("q")??"").trim().slice(0,254)]);
    return {events:rows.slice(0,50),hasMore:rows.length>50};
  }
  throw new DriveError(404,"Admin page not found.");
}

async function audit(db: PoolClient, actor: string, action: string) {
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,action]);
}

export async function adminWrite(db: PoolClient, actor: AdminAccount, body: Record<string,unknown>) {
  const grant=await permissions(db,actor);
  authorize(grant,body.action,true);
  if(body.action==="student-verification-review"){
    const id=folderId(body.id,"student verification");
    if(!["approved","rejected"].includes(String(body.status)))throw new DriveError(400,"Choose approve or reject.");
    const reason=String(body.reason??"").trim().slice(0,500);
    if(body.status==="rejected"&&!reason)throw new DriveError(400,"Add a reason when rejecting a submission.");
    const {rows}=await db.query(`UPDATE student_verifications SET status=$2,reviewed_at=now(),
      reviewer_id=$3,rejection_reason=$4,updated_at=now()
      WHERE id=$1 AND status='pending' RETURNING owner_id`,[id,body.status,actor.id,body.status==="rejected"?reason:null]);
    if(!rows.length)throw new DriveError(409,"This submission is no longer pending. Refresh the queue.");
    await audit(db,actor.id,"admin.student-verification:"+id+":"+String(body.status));
    return {ok:true};
  }
  if(body.action==="student-verification-review"){
    const id=folderId(body.id,"student verification");
    if(!["approved","rejected"].includes(String(body.status)))throw new DriveError(400,"Choose approve or reject.");
    const reason=String(body.reason??"").trim().slice(0,500);
    if(body.status==="rejected"&&!reason)throw new DriveError(400,"Add a reason when rejecting a submission.");
    const {rows}=await db.query(`UPDATE student_verifications SET status=$2,reviewed_at=now(),reviewer_id=$3,rejection_reason=$4,updated_at=now() WHERE id=$1 AND status='pending' RETURNING owner_id`,[id,body.status,actor.id,body.status==="rejected"?reason:null]);
    if(!rows.length)throw new DriveError(409,"This submission is no longer pending. Refresh the queue.");
    await audit(db,actor.id,"admin.student-verification:"+id+":"+String(body.status));
    return {ok:true};
  }
  if(body.action==="permissions")return assignPermissions(db,actor,body);
  if(body.action==="announce"||body.action==="cancel-announcement")return writeAnnouncement(db,actor.id,body);
  if(body.action==="news-save")return saveNews(db,actor.id,body);
  if(body.action==="news-delete")return deleteNews(db,actor.id,body);
  if(body.action==="restore-version")return restoreVersion(db,actor.id,body);
  return withHistory(db,actor.id,body,()=>applyAdminChange(db,actor,body));
}

async function applyAdminChange(db:PoolClient,actor:AdminAccount,body:Record<string,unknown>){
  if(String(body.action||"").startsWith("media-"))return mediaAdminWrite(db,actor.id,body);
  if(body.action==="infrastructure-toggle")return setInfrastructureToggle(db,actor.id,body);
  if(body.action==="music-background-jobs-pause"){
   if(typeof body.paused!=="boolean")throw new DriveError(400,"Choose whether background processing is paused.");
   await db.query(`INSERT INTO feature_flags(key,enabled) VALUES('maintenance:backgroundJobs',$1)
    ON CONFLICT(key) DO UPDATE SET enabled=EXCLUDED.enabled`,[body.paused]);
   await audit(db,actor.id,"admin.background-jobs:"+(body.paused?"paused":"resumed"));
   return {ok:true,paused:body.paused};
  }

  if(body.action==="infrastructure-scan")return scanInfrastructure(db,actor.id);
  if(typeof body.action!=="string")throw new DriveError(400,"Choose an admin action.");
  if(body.action==="presentation")return savePresentation(db,body,actor.id);
  if(body.action==="matrix")return saveMatrix(db,body.changes,actor.id);
  if(body.action==="trial-policy"){if(typeof body.enabled!=="boolean"||typeof body.days!=="number"||!Number.isInteger(body.days)||body.days<1||body.days>30)throw new DriveError(400,"Choose a trial duration from 1 to 30 days.");await db.query("UPDATE central_trial_policy SET enabled=$1,days=$2,self_service=COALESCE($3,self_service),stripe_conversion=COALESCE($4,stripe_conversion) WHERE id=true",[body.enabled,body.days,typeof body.selfService==="boolean"?body.selfService:null,typeof body.stripeConversion==="boolean"?body.stripeConversion:null]);await audit(db,actor.id,"admin.trial-policy:"+body.enabled+":"+body.days);return {ok:true};}
  if(body.action==="trial-grant"||body.action==="trial-revoke"){const id=folderId(body.id,"account");if(body.action==="trial-grant"){const result=await db.query("INSERT INTO central_trial_grants(owner_id,ends_at) SELECT u.id,now()+make_interval(days=>p.days) FROM users u CROSS JOIN central_trial_policy p WHERE u.id=$1 AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL AND p.id=true AND p.enabled ON CONFLICT DO NOTHING",[id]);if(!result.rowCount)throw new DriveError(409,"Trial disabled, account ineligible or trial already used.");}else{const result=await db.query("UPDATE central_trial_grants SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL AND ends_at>now()",[id]);if(!result.rowCount)throw new DriveError(409,"No active trial.");}await audit(db,actor.id,"admin."+body.action+":"+id);return {ok:true};}
  if(body.action==="promotion-create"||body.action==="promotion-disable"){const result=await (body.action==="promotion-create"?createPromotion:disablePromotion)(db,body);await audit(db,actor.id,"admin."+body.action+":"+String(body.code));return result;}
  if(body.action==="feature-access-save"||body.action==="feature-access-bulk"){const items=body.action==="feature-access-save"?[body]:body.items;if(!Array.isArray(items)||!items.length||items.length>accessFeatures.length)throw new DriveError(400,"Invalid policy selection.");for(const item of [...items].sort((a,b)=>String(a?.feature).localeCompare(String(b?.feature)))){if(!item||typeof item!=="object")throw new DriveError(400,"Invalid policy.");await saveAccessPolicy(db,item);await audit(db,actor.id,"admin.feature-access:"+String(item.feature)+":"+String(item.mode)+":"+String(item.limit??"")+":"+String(item.period??"month")+":"+String(item.premiumLimit??""));}return {ok:true};}
  if(body.action==="feature-access-reset"){const id=folderId(body.id,"account"),feature=String(body.feature);if(!accessFeatures.some(f=>f===feature))throw new DriveError(400,"Invalid feature.");await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[id]);await db.query("DELETE FROM central_feature_usage WHERE owner_id=$1 AND feature_key IN ($2,$3,$4) AND period=date_trunc(CASE WHEN feature_key LIKE '%:day' THEN 'day' WHEN feature_key LIKE '%:week' THEN 'week' ELSE 'month' END,now() AT TIME ZONE 'UTC')::date",[id,feature,feature+":day",feature+":week"]);await audit(db,actor.id,"admin.feature-access:reset:"+id+":"+feature);return {ok:true};}
  if(body.action==="subscription-feature-save"||body.action==="subscription-plan-publish"){const result=await (body.action==="subscription-feature-save"?configurePlanFeature:publishPlan)(db,body);await audit(db,actor.id,"admin."+body.action+":"+String(body.service)+":"+String(body.planKey));return result;}
  if(body.action==="subscription-plan-save"){const result=await savePlanDraft(db,body);await audit(db,actor.id,"admin.subscription-plan:"+result.service+":"+result.key);return result;}
  if(body.action==="subscription-stripe-update"){const id=String(body.id??"");if(!/^sub_[A-Za-z0-9]+$/.test(id)||typeof body.cancelAtPeriodEnd!=="boolean")throw new DriveError(400,"Choose a valid Stripe subscription and renewal setting.");const found=await db.query("SELECT stripe_id FROM drive_billing_subscriptions WHERE stripe_id=$1",[id]);if(!found.rowCount)throw new DriveError(404,"Stripe subscription not found in OneDock.");await stripeRequest("subscriptions/"+id,{cancel_at_period_end:String(body.cancelAtPeriodEnd)},"onedock-admin-subscription-"+id+"-"+String(body.cancelAtPeriodEnd));await audit(db,actor.id,"admin.subscription-renewal:"+id+":"+(body.cancelAtPeriodEnd?"cancel-at-period-end":"resume"));return {ok:true};}
  if(body.action==="subscription-plan-disable"){const service=String(body.service),key=String(body.planKey);const result=await db.query("UPDATE central_subscription_plans SET enabled=false,revision=revision+1,updated_at=now() WHERE service=$1 AND plan_key=$2 AND draft=true AND revision=$3 RETURNING revision",[service,key,body.revision]);if(!result.rowCount)throw new DriveError(409,"Only current draft plans can be disabled.");await audit(db,actor.id,"admin.subscription-plan-disable:"+service+":"+key);return {ok:true};}
  if(body.action==="ad-rail")return saveAdRail(db,actor.id,body);
  if(body.action==="navigation") {
    await saveNavigation(db,body);
    await audit(db,actor.id,"admin.navigation:menu:published");
    return {ok:true};
  }
  if (body.action === "service") {
    const state=body.state??(typeof body.paused==="boolean"?(body.paused?"maintenance":"enabled"):null);
    const message=body.message??"";
    if(typeof body.service!=="string"||!Object.hasOwn(adminServices,body.service)||
       typeof state!=="string"||!["enabled","disabled","maintenance"].includes(state)||typeof message!=="string"||message.length>240)
      throw new DriveError(400,"Choose an application state and a message up to 240 characters.");
    await db.query(`INSERT INTO feature_flags(key,enabled,disabled,maintenance_message) VALUES($1,$2,$3,$4)
      ON CONFLICT(key) DO UPDATE SET enabled=EXCLUDED.enabled,disabled=EXCLUDED.disabled,maintenance_message=EXCLUDED.maintenance_message`,
      [key(body.service as Service),state!=="enabled",state==="disabled",message.trim()]);
    await audit(db,actor.id,"admin.service:"+body.service+":"+state);
    return {ok:true};
  }
  if(body.action==="music-settings"){if(typeof body.scheduled!=="boolean"||typeof body.uploads!=="boolean")throw new DriveError(400,"Invalid maintenance settings.");await db.query("UPDATE music_maintenance_settings SET scheduled=$1,uploads=$2 WHERE id=true",[body.scheduled,body.uploads]);await audit(db,actor.id,"admin.music-settings");return {ok:true};}
 if(body.action==="music-job-control"){
 const id=folderId(body.id,"job"),operation=String(body.operation);
 await db.query("SELECT pg_advisory_xact_lock(7132942)");
 if(operation==="cancel"){const result=await db.query("UPDATE music_admin_jobs SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('queued','running')",[id]);if(!result.rowCount)throw new DriveError(409,"Job is no longer active.");}
 else if(operation==="retry"){const active=await db.query("SELECT id FROM music_admin_jobs WHERE state IN ('queued','running') LIMIT 1");if(active.rowCount)throw new DriveError(409,"Another job is active.");const result=await db.query("UPDATE music_admin_jobs SET state='queued',cursor_id=NULL,scanned=0,issues=0,error=NULL,failure_count=0,attempts=attempts+1,updated_at=now() WHERE id=$1 AND state IN ('cancelled','failed','completed')",[id]);if(!result.rowCount)throw new DriveError(409,"Job cannot be retried.");}
 else throw new DriveError(400,"Invalid job control.");
 await audit(db,actor.id,"admin.music-job:"+operation);return {ok:true};
 }
 if(body.action==="music-job"){
 const kind=String(body.kind);if(!["metadata","scan","repair","deep","artwork","convert","recover"].includes(kind))throw new DriveError(400,"Invalid music job.");
 await db.query("SELECT pg_advisory_xact_lock(7132942)");
 const active=await db.query("SELECT id FROM music_admin_jobs WHERE state IN ('queued','running') LIMIT 1");
 if(active.rowCount)throw new DriveError(409,"A music job is already queued or running.");
 if(kind==="repair"){await db.query("DELETE FROM music_admin_diagnostics d WHERE NOT EXISTS(SELECT 1 FROM files f WHERE f.id=d.file_id AND f.deleted_at IS NULL)");}
 let targets:string[]|null=null;if(body.ids!==undefined){if(!["repair","convert","recover"].includes(kind)||!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)throw new DriveError(400,"Select 1 to 100 tracks.");targets=[...new Set(body.ids.map(id=>folderId(id,"track")))];}
 if(["convert","recover"].includes(kind)&&!targets)throw new DriveError(400,"Select tracks first.");if(kind==="convert"&&!["mp3","flac","wav"].includes(String(body.format)))throw new DriveError(400,"Invalid format.");await db.query("INSERT INTO music_admin_jobs(kind,target_ids,output_format) VALUES($1,$2,$3)",[kind,targets,kind==="convert"?body.format:null]);
 await audit(db,actor.id,"admin.music-job:"+kind);return {ok:true};
 }
  if(body.action==="bulk-users"){
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>50||!["suspend","reactivate","revoke-sessions","account-tier"].includes(String(body.operation)))throw new DriveError(400,"Select 1–50 accounts and a valid action.");
 for(const id of [...new Set(body.ids.map(id=>folderId(id,"account")))].sort())await adminWrite(db,actor,{action:body.operation,id,tier:body.tier,expires:body.expires});
 return {ok:true};
 }
  const id = folderId(body.id,"account");
  const {rows:[target]} = await db.query<AdminAccount>("SELECT id,email,suspended_at,verified_at FROM users WHERE id=$1 FOR UPDATE",[id]);
  if (!target) throw new DriveError(404,"Account not found.");
  if(body.action==="account-note"){
    if(typeof body.note!=="string"||!body.note.trim()||body.note.length>2000)throw new DriveError(400,"Enter a note up to 2,000 characters.");
    await db.query("INSERT INTO admin_account_notes(owner_id,actor_id,note) VALUES($1,$2,$3)",[id,actor.id,body.note.trim()]);
    await audit(db,actor.id,"admin.note:"+id);
    return {ok:true};
  }
  if(["account-policy","account-reset","account-schedule","account-verification"].includes(String(body.action))){
    if(id===actor.id||adminEmail(target.email))throw new DriveError(409,"Administrator access is protected.");
    let detail="";
    if(body.action==="account-policy"){
      await editPolicy(db,id,body);
      detail=JSON.stringify({readOnly:body.readOnly,requireTotp:body.requireTotp,blocked:body.blocked});
    }else if(body.action==="account-reset"){
      if(!target.verified_at||target.suspended_at)throw new DriveError(409,"Choose a verified, active account.");
      await revokeAccess(db,id);
      await db.query("UPDATE users SET admin_reset_required=true WHERE id=$1",[id]);
    }else if(body.action==="account-verification"){
      if(target.verified_at||target.suspended_at)throw new DriveError(409,"Choose an unverified, active account.");
    }else{
      const start=future(body.start),end=future(body.end);
      if((start&&target.suspended_at)||(end&&!start&&!target.suspended_at)||(start&&end&&end<=start))
        throw new DriveError(400,"Choose a valid suspension and reinstatement window.");
      await db.query("DELETE FROM admin_suspension_schedule WHERE owner_id=$1",[id]);
      if(start||end)await db.query("INSERT INTO admin_suspension_schedule(owner_id,actor_id,starts_at,ends_at) VALUES($1,$2,$3,$4)",[id,actor.id,start,end]);
      detail=(start?.toISOString()??"")+"/"+(end?.toISOString()??"");
    }
    await audit(db,actor.id,"admin."+body.action+":"+id+":"+detail);
    return {ok:true};
  }
  if(body.action==="account-tier") {
    const expires=body.tier==="free"?null:future(body.expires);
    const tier=body.tier;
    const source="admin:"+id;
    if(tier==="free") {
      await db.query(`DELETE FROM central_bundle_subscriptions
        WHERE owner_id=$1 AND source_key=$2 AND source='manual'`,[id,source]);
    } else {
      if(typeof tier!=="string")throw new DriveError(400,"Choose an available tier.");
      const grant=await db.query(`INSERT INTO central_bundle_subscriptions(owner_id,plan_key,status,source_key,source,valid_until)
        SELECT $1,t.plan_key,'active',$2,'manual',$4 FROM (${availableTiers}) t WHERE t.plan_key=$3
        ON CONFLICT(source_key) DO UPDATE SET plan_key=EXCLUDED.plan_key,status='active',valid_until=EXCLUDED.valid_until,updated_at=now()
        WHERE central_bundle_subscriptions.owner_id=EXCLUDED.owner_id AND central_bundle_subscriptions.source='manual'`,
        [id,source,tier,expires]);
      if(!grant.rowCount)throw new DriveError(400,"Choose an available tier.");
    }
    await audit(db,actor.id,"admin.tier:"+id+":"+tier+(expires?" until "+expires.toISOString():""));
    return {ok:true};
  }
  if(body.action==="account-feature") {
    const {feature,mode}=body;
    if(!accessFeatures.some(key=>key===feature)||(mode!=="on"&&mode!=="off"&&mode!=="default"))
      throw new DriveError(400,"Choose a valid feature and setting.");
    if(mode==="default") {
      await db.query("DELETE FROM account_feature_overrides WHERE owner_id=$1 AND feature_key=$2",[id,feature]);
    } else {
      await db.query(`INSERT INTO account_feature_overrides(owner_id,feature_key,allowed) VALUES($1,$2,$3)
        ON CONFLICT(owner_id,feature_key) DO UPDATE SET allowed=EXCLUDED.allowed`,[id,feature,mode==="on"]);
    }
    await audit(db,actor.id,"admin.feature:"+id+":"+feature+"="+mode);
    return {ok:true};
  }
  if(body.action==="request-deletion"||body.action==="cancel-deletion"){
 if(id===actor.id||adminEmail(target.email))throw new DriveError(409,"Cannot request deletion of an administrator.");
 if(body.action==="request-deletion"){if(typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>500)throw new DriveError(400,"Enter a deletion reason.");await db.query("INSERT INTO admin_deletion_requests(owner_id,requested_by,reason) VALUES($1,$2,$3) ON CONFLICT(owner_id) DO NOTHING",[id,actor.id,body.reason.trim()]);}
 else await db.query("DELETE FROM admin_deletion_requests WHERE owner_id=$1",[id]);
 await audit(db,actor.id,"admin."+body.action+":"+id);return {ok:true};
 }
  if (body.action === "quota") {
    const units = body.gib;
    if (units !== null && (typeof units !== "number" || !Number.isSafeInteger(units) || units < 1 || units > 10_000)) {
      throw new DriveError(400,"Choose 1 to 10,000 GiB or restore the plan allowance.");
    }
    const limit = units === null ? null : units * 1024 ** 3;
    await db.query(`INSERT INTO storage_quotas(owner_id,limit_bytes,used_bytes,override_limit_bytes)
      SELECT $1,$2,COALESCE(sum(bytes),0),$3 FROM storage_objects WHERE owner_id=$1
      ON CONFLICT(owner_id) DO UPDATE SET override_limit_bytes=EXCLUDED.override_limit_bytes`,[id,defaultDriveQuotaBytes,limit]);
    await audit(db,actor.id,"admin.quota:"+id+":"+(limit ?? "plan"));
  } else if (body.action === "office-plan") {
    return setOfficePlan(db,actor.id,id,body.plan);
  } else if (body.action === "revoke-transfer") {
    const transfer = folderId(body.transfer,"transfer");
    const result = await db.query(`UPDATE share_links SET revoked_at=now() WHERE owner_id=$1 AND id=$2
      AND transfer_version_id IS NOT NULL AND revoked_at IS NULL`,[id,transfer]);
    if (!result.rowCount) throw new DriveError(404,"Active transfer not found.");
    await audit(db,actor.id,"admin.revoke-transfer:"+id+":"+transfer);
  } else {
    if (!["suspend","reactivate","revoke-sessions","revoke-device"].includes(String(body.action))) throw new DriveError(400,"Choose a valid admin action.");
    if (id===actor.id || adminEmail(target.email)) throw new DriveError(409,"Administrator access must be managed through deployment settings.");
    if (body.action === "suspend") {
      await db.query("UPDATE users SET suspended_at=COALESCE(suspended_at,now()) WHERE id=$1",[id]);
      await revokeAccess(db,id);
      await db.query("DELETE FROM admin_suspension_schedule WHERE owner_id=$1",[id]);
    } else if (body.action === "reactivate") {
      await db.query("DELETE FROM admin_suspension_schedule WHERE owner_id=$1",[id]);
      await db.query("UPDATE users SET suspended_at=NULL WHERE id=$1",[id]);
    } else if (body.action === "revoke-sessions") {
      await db.query("DELETE FROM sessions WHERE owner_id=$1",[id]);
    } else {
      const device=folderId(body.device,"device");
      const result=await db.query("UPDATE sync_devices SET revoked_at=now() WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL",[id,device]);
      if(!result.rowCount)throw new DriveError(404,"Connected device not found.");
    }
    await audit(db,actor.id,"admin."+body.action+":"+id+(body.action==="revoke-device"?":"+body.device:""));
  }
  return {ok:true};
}

export async function musicFeatures(db:Queryable){const {rows}=await db.query<{key:string;enabled:boolean}>("SELECT key,enabled FROM feature_flags WHERE key LIKE 'maintenance:music%'");return Object.fromEntries(Object.keys(adminServices).filter(k=>k.startsWith("music")).map(k=>[k,!rows.some(r=>r.key==="maintenance:"+k&&r.enabled)]));}

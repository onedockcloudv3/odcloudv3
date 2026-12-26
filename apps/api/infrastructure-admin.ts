import type {Pool,PoolClient} from "pg";
import {DriveError} from "./drive.ts";

type Db=Pick<Pool,"query">;
const toggleKeys = new Set([
  "admin.feature_toggles","admin.storage_controls","admin.background_jobs",
  "admin.integrity_scans","admin.infrastructure_metrics","admin.database_diagnostics",
  "admin.enterprise","admin.developer_api","admin.integrations"
]);

export async function infrastructureOverview(db:Db) {
  const [dbStats,tableStats,jobs,findings,toggles,keys,integrations,workspaces,workerPause]=await Promise.all([
    db.query(`SELECT pg_database_size(current_database())::text AS database_bytes,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database()) AS connections,
      current_setting('max_connections')::int AS max_connections,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND state='active') AS active_queries`),
    db.query(`SELECT relname AS table_name,n_live_tup::bigint AS live_rows,
      seq_scan,idx_scan,n_dead_tup::bigint AS dead_rows
      FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 12`),
    db.query(`SELECT state,count(*)::int AS count,
      COALESCE(sum(scanned),0)::bigint AS scanned,COALESCE(sum(issues),0)::bigint AS issues
      FROM music_admin_jobs GROUP BY state`),
    db.query(`SELECT finding,count(*)::int AS count FROM file_integrity_findings
      WHERE resolved_at IS NULL GROUP BY finding ORDER BY finding`),
    db.query(`SELECT key,enabled,tier,description,updated_at FROM admin_feature_toggles ORDER BY key`),
    db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE revoked_at IS NULL)::int AS active
      FROM developer_api_keys`),
    db.query(`SELECT status,count(*)::int AS count FROM third_party_integrations GROUP BY status`),
    db.query(`SELECT count(*)::int AS total FROM enterprise_workspaces`),
    db.query(`SELECT enabled FROM feature_flags WHERE key='maintenance:backgroundJobs'`)
  ]);
  return {database:dbStats.rows[0],tables:tableStats.rows,jobs:jobs.rows,
    findings:findings.rows,toggles:toggles.rows,apiKeys:keys.rows[0],
    integrations:integrations.rows,enterprise:workspaces.rows[0],backgroundPaused:Boolean(workerPause.rows[0]?.enabled),
    sampledAt:new Date().toISOString()};
}

export async function runIntegritySweep(pool:Pool) {
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const missingVersions=await client.query(`SELECT f.id AS file_id,f.owner_id FROM files f
      WHERE f.deleted_at IS NULL AND NOT EXISTS(
        SELECT 1 FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id)
      LIMIT 500`);
    const orphanObjects=await client.query(`SELECT o.id AS object_id,o.owner_id FROM storage_objects o
      WHERE NOT EXISTS(SELECT 1 FROM file_versions v WHERE v.owner_id=o.owner_id AND v.object_id=o.id)
      LIMIT 500`);
    await client.query("UPDATE file_integrity_findings SET resolved_at=now() WHERE resolved_at IS NULL");
    for(const row of missingVersions.rows) await client.query(
      "INSERT INTO file_integrity_findings(file_id,owner_id,finding,detail) VALUES($1,$2,'missing_file_version','Active file has no stored version')",
      [row.file_id,row.owner_id]);
    for(const row of orphanObjects.rows) await client.query(
      "INSERT INTO file_integrity_findings(owner_id,finding,detail) VALUES($1,'unreferenced_storage_object','Storage object is not referenced by a file version: '||$2)",
      [row.owner_id,row.object_id]);
    await client.query("COMMIT");
    return {missingVersions:missingVersions.rowCount??0,unreferencedObjects:orphanObjects.rowCount??0};
  } catch(error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function setInfrastructureToggle(db:PoolClient,actorId:string,body:Record<string,unknown>) {
  const key=String(body.key??"");
  if(!toggleKeys.has(key)) throw new DriveError(400,"Unknown infrastructure feature.");
  if(typeof body.enabled!=="boolean") throw new DriveError(400,"Choose an enabled or disabled state.");
  const tier=String(body.tier??"premium");
  if(!["free","premium","enterprise"].includes(tier)) throw new DriveError(400,"Invalid feature tier.");
  const description=typeof body.description==="string"?body.description.trim().slice(0,240):"";
  await db.query(`INSERT INTO admin_feature_toggles(key,enabled,tier,description,updated_by)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(key) DO UPDATE SET enabled=EXCLUDED.enabled,
    tier=EXCLUDED.tier,description=EXCLUDED.description,updated_by=EXCLUDED.updated_by,updated_at=now()`,
    [key,body.enabled,tier,description,actorId]);
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actorId,"admin.infrastructure-toggle:"+key+":"+body.enabled]);
  return {ok:true};
}

export async function scanInfrastructure(db:PoolClient,actorId:string) {
  await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,'admin.integrity-scan:started')",[actorId]);
  const [missing,orphan]=await Promise.all([
    db.query(`SELECT count(*)::int AS count FROM files f WHERE f.deleted_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM file_versions v WHERE v.owner_id=f.owner_id AND v.file_id=f.id)`),
    db.query(`SELECT count(*)::int AS count FROM storage_objects o WHERE NOT EXISTS
      (SELECT 1 FROM file_versions v WHERE v.owner_id=o.owner_id AND v.object_id=o.id)`)
  ]);
  return {missingVersions:missing.rows[0].count,unreferencedObjects:orphan.rows[0].count};
}

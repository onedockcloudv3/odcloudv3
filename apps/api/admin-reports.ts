import type {Pool} from "pg";
import {DriveError} from "./drive.ts";

export async function recordOpen(pool:Pool,owner:string,app:string){
  await pool.query(`INSERT INTO site_usage_daily(owner_id,app) VALUES($1,$2)
    ON CONFLICT(day,owner_id,app) DO UPDATE SET opens=site_usage_daily.opens+1,last_open=now()`,[owner,app]);
}
export async function recordFailure(pool:Pool,path:string,status:number){
  const upload=path.includes("upload")||path.includes("multipart");
  if(status<500&&(!upload||status<400))return;
  await pool.query(`INSERT INTO site_errors_daily(category,status) VALUES($1,$2)
    ON CONFLICT(day,category,status) DO UPDATE SET failures=site_errors_daily.failures+1`,[upload?"Upload requests":"Account API",status]);
}
export async function storageSnapshot(pool:Pool){
  await pool.query(`INSERT INTO site_storage_daily(day,bytes)
    SELECT (now() AT TIME ZONE 'UTC')::date,COALESCE(sum(bytes),0) FROM storage_objects
    ON CONFLICT(day) DO UPDATE SET bytes=EXCLUDED.bytes`);
  await pool.query("DELETE FROM site_usage_daily WHERE day < (now() AT TIME ZONE 'UTC')::date-90");
}
export async function adminReports(pool:Pool,q:URLSearchParams){
  const days=Number(q.get("days")??30);
  if(![7,30,90].includes(days))throw new DriveError(400,"Choose 7, 30 or 90 days.");
  const start="(now() AT TIME ZONE 'UTC')::date-($1::int-1)";
  const since="("+start+") AT TIME ZONE 'UTC'";
  const query=(sql:string)=>pool.query(sql,[days]).then(r=>r.rows);
  const [daily,apps,features,errors,plans,summary]=await Promise.all([
    query(`WITH registrations AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day,count(*) registered,count(verified_at) verified
      FROM users WHERE created_at>=${since} GROUP BY 1),
      usage AS (SELECT day,count(DISTINCT owner_id) visitors,sum(opens) opens FROM site_usage_daily WHERE day>=${start} GROUP BY day),
      churn AS (SELECT (observed_at AT TIME ZONE 'UTC')::date AS day,count(*) cancellations FROM central_subscription_events
        WHERE observed_at>=${since} AND status='canceled' AND previous_status IS DISTINCT FROM 'canceled' GROUP BY 1)
      SELECT to_char(d.day,'YYYY-MM-DD') AS day,COALESCE(registered,0) registered,COALESCE(verified,0) verified,
        COALESCE(visitors,0) visitors,COALESCE(opens,0) opens,COALESCE(cancellations,0) cancellations,s.bytes
      FROM (SELECT ${start}+i AS day FROM generate_series(0,$1::int-1) i) d
      LEFT JOIN registrations USING(day) LEFT JOIN usage USING(day) LEFT JOIN churn USING(day)
      LEFT JOIN site_storage_daily s USING(day) ORDER BY d.day`),
    query(`SELECT app,count(DISTINCT owner_id) accounts,sum(opens) opens FROM site_usage_daily WHERE day>=${start} GROUP BY app ORDER BY opens DESC`),
    query(`SELECT feature_key,count(DISTINCT owner_id) accounts,sum(used) units FROM central_feature_usage WHERE period>=${start} GROUP BY feature_key ORDER BY units DESC LIMIT 100`),
    query(`SELECT category,status,sum(failures) failures FROM site_errors_daily WHERE day>=${start} GROUP BY category,status ORDER BY failures DESC`),
    pool.query(`SELECT service,plan_key,source,count(*) subscriptions FROM central_subscription_state WHERE status IN ('active','trialing')
      GROUP BY service,plan_key,source ORDER BY subscriptions DESC`).then(r=>r.rows),
    query(`SELECT (SELECT count(DISTINCT owner_id) FROM site_usage_daily WHERE last_open>=now()-interval '5 minutes') recent,
      (SELECT count(DISTINCT owner_id) FROM site_usage_daily WHERE day>=${start}) active,
      (SELECT min(day) FROM site_usage_daily) tracking_since,
      (SELECT COALESCE(sum(bytes),0) FROM storage_objects) bytes,
      (SELECT count(DISTINCT u.id) FROM users u JOIN central_subscription_state s ON u.id=s.owner_id
        WHERE u.created_at>=${since} AND s.source='stripe' AND s.status='active' AND s.plan_key NOT IN ('free','standard')) converted`)
  ]);
  return {days,daily,apps,features,errors,plans,summary:summary[0]};
}

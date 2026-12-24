import {initializeErrorTracking} from "./error-tracking.ts";
import {deliverAnnouncements} from "./announcements.ts";
import {storageSnapshot} from "./admin-reports.ts";
import {runSchedules} from "./account-controls.ts";
import {adminEmail} from "./admin.ts";
import {publishInitialStoragePlans} from "./plan-publishing.ts";
import {startBusinessInvitations} from "./business.ts";
import {startGiftMaintenance} from "./gifts.ts";
import {startTrialReminders} from "./trials.ts";
import {audioEngineStatus} from "./audio-integrity.ts";
import {runIntegritySweep} from "./infrastructure-admin.ts";
import {startMusicJobs} from "./music-admin.ts";
import {startMediaJobs,recordMediaStats} from "./media-admin.ts";
import {stripeConfig, verifyStripeAccount} from "./stripe-config.ts";
import {startTrashMaintenance} from "./drive-trash.ts";
import {startAccountDeletionMaintenance} from "./account-deletion.ts";
import {required, runtimeConfig} from "../../packages/config/index.ts";
import {migrateDatabase} from "../../packages/database/migrate.ts";
import {accountConfig} from "./account-config.ts";
import {startLifeReportJobs,startLifeReminderJobs,startLifeAutomationJobs} from "./life-integrations.ts";
import {createZunkoServer} from "./server.ts";

initializeErrorTracking();

const {port} = runtimeConfig();
const accounts = accountConfig();
const stripe = stripeConfig();
if (stripe) await verifyStripeAccount(stripe);
if (accounts) {
  await migrateDatabase(required(process.env, "DATABASE_URL"));
  const run=()=>runSchedules(accounts.pool,adminEmail).catch(()=>console.error("Scheduled account changes failed."));
  await run();
  setInterval(run,30000).unref();
  let delivering=false;
  const deliver=async()=>{
    if(delivering)return;
    delivering=true;
    try{await deliverAnnouncements(accounts.pool,accounts.origin,accounts.key);}
    catch{console.error("Announcement delivery failed.");}
    finally{delivering=false;}
  };
  const snapshot=()=>storageSnapshot(accounts.pool).catch(()=>console.error("Storage reporting failed."));
  void deliver();void snapshot();
  const integrity=()=>runIntegritySweep(accounts.pool).catch(()=>console.error("Scheduled file integrity scan failed."));
  void integrity();
  setInterval(integrity,6*60*60*1000).unref();
  setInterval(deliver,30000).unref();
  setInterval(snapshot,3600000).unref();
}
createZunkoServer(accounts).listen(port, "0.0.0.0");
if(accounts && stripe) void publishInitialStoragePlans(accounts.pool).catch(()=>console.error("Initial storage plan publication failed."));
if (accounts?.storage) startTrashMaintenance(accounts.pool, accounts.storage);
if (accounts) startAccountDeletionMaintenance(accounts.pool, accounts.storage);

if(accounts?.storage)startMusicJobs(accounts.pool,accounts.storage);
if(accounts?.storage){
 startMediaJobs(accounts.pool,accounts.storage);
 const mediaStats=()=>recordMediaStats(accounts.pool).catch(()=>console.error("Media statistics snapshot failed."));
 void mediaStats();setInterval(mediaStats,15*60*1000).unref();
}

console.info("Audio engine capability",JSON.stringify(audioEngineStatus()));

if(accounts){startTrialReminders(accounts.pool,accounts.origin,accounts.key);startGiftMaintenance(accounts.pool,accounts.origin,accounts.key);startBusinessInvitations(accounts.pool,accounts.origin,accounts.key);startLifeReportJobs(accounts.pool,accounts.key);startLifeReminderJobs(accounts.pool,accounts.key);startLifeAutomationJobs(accounts.pool,accounts.key);}

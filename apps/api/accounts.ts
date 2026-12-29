import {captureException} from "./error-tracking.ts";
import {permissions,authorize} from "./permissions.ts";
import {mediaFeatureEnabled} from "./media-admin.ts";
import {listAnnouncements,markAnnouncement} from "./announcements.ts";
import {sessionPolicy,enforceAccount} from "./account-controls.ts";
import {convertStatus,convertAccount,convertWrite} from "./convert-membership.ts";
import {repairMusic} from "./music-inference.ts";
import {musicBatch} from "./music-operations.ts";
import {accessPolicies,configuredAccess,endpointFeature,enforceConfiguredAccess,checkConfiguredAccess} from "./shared-access.ts";
import {lookupMusicBrainz} from "./musicbrainz.ts";
import {familyRead,familyWrite,membershipPrices} from "./family.ts";
import {businessRead,businessDetails,businessWrite,businessInvoices,createBusinessPortalSession,businessPortalRead,businessPortalFileRead,businessFileRead,businessDriveFiles} from "./business.ts";
import {giftCheckout,redeemGift,receivedGifts,cancelGiftDraft} from "./gifts.ts";
import {subscriptionGroups,createSubscriptionDraft} from "./subscription-groups.ts";
import {featureUsage,customerUsageHistory} from "./feature-usage.ts";
import {trialStatus,activateTrial,stripeTrialCheckout} from "./trials.ts";
import {shieldCheckout,shieldPrice,shieldBillingReady,changeSubscription,bundleCatalogue,bundleCheckout,petsCheckout,petsBillingReady,homeCheckout,homeBillingReady,estateCheckout,estateBillingReady,motorCheckout,motorBillingReady,financeCheckout,financeBillingReady,travelCheckout,travelBillingReady,heritageCheckout,heritageBillingReady,kitchenCheckout,kitchenBillingReady,lifeBillingIssue,signCheckout,signBillingStatus,lifeCompleteCheckout,lifeCompleteStatus,posPlusCheckout,posPlusStatus,pulsedeckCheckout} from "./central-billing.ts";
import {requirePremium,applicationEntitlement,applicationEntitlements,pulsedeckRecordingEntitlement} from "./entitlements.ts";
import {centralSubscriptions} from "./subscriptions.ts";
import {pulsedeckSubscriptionStatus,startPulsedeckTrial} from "./pulsedeck-subscriptions.ts";
import {setPhotoHidden,hiddenPhotoIds,setAlbumPassword,createAlbumAccess,verifyAlbumAccess,privacyActivity,recordPhotoRedaction} from "./photo-privacy.ts";
import {serviceFlags,serviceBlock,pageServices,musicFeatures, accountServices, adminRead, adminWrite, canAdminister, requireAdmin, requireService} from "./admin.ts";
import {createBackups, downloadBackup, listBackups, listBackupSets, removeBackup, restoreBackup, setBackupRetention} from "./backup.ts";
import {listBackupHistory, markBackupAlertsRead, reportBackupHistory} from "./backup-history.ts";
import {inspectSong, flowCatalogue, flowStream, updateFlow, publishFlow, copyPhotoFiles,copyDriveFiles} from "./drive-files.ts";
import {referralOverview,recordReferralAttribution,qualifyReferral} from "./referrals.ts";
import {exportPhotoZip,exportBackupSet} from "./backup-zip.ts";
import {exportAccountData} from "./data-export.ts";
import {requestAccountDeletion,cancelAccountDeletion,newDeletionToken,deletionTokenHash} from "./account-deletion.ts";
import {cleanupVaultObjects, createVaultShieldBackup, listVaultShieldBackups, restoreVaultShieldBackup, renameVaultItem, createVault, readVaultUpload, removeVaultFile, storeVaultFile, vaultDownload, vaultList, vaultState} from "./vault.ts";
import {officeAdmin,officeRead,officeWrite} from "./office.ts";
import {readOfficeWorkspaces,writeOfficeWorkspaces} from "./office-workspaces.ts";
import {readForms, readPublishedForm, submitForm, writeForm} from "./office-forms.ts";
import {readNotes, writeNote} from "./office-notes.ts";
import {listSnapshots, previewSnapshot, restoreSnapshot} from "./backup-snapshots.ts";
import {readBackupPart, uploadBackupFile} from "./backup-upload.ts";
import {backupSetAction, requireBackupSet, saveDeviceBackup} from "./device-backup.ts";
import {manageDevice,syncManifest,deviceOwner,authenticatedDevice} from "./sync.ts";
import {resumable, cleanupUploads} from "./resumable.ts";
import {photosBilling,photosPlans,photosReady} from "./photos-billing.ts";
import {officeBilling} from "./office-billing.ts";
import {billingOverview, startCheckout, startStudentCheckout, billingPortal, billingHistory} from "./billing.ts";
import {brand} from "../../packages/shared/brand.ts";
import {purgePhotoTrash, purgeTrash} from "./drive-trash.ts";
import {sharedAlbumFiles,sharedAlbumActivity,sharedAlbumMediaOwner,albumCollaboration,changeAlbumCollaboration,albums,changeAlbum,photoPreferences,savePhotoPreferences,savePhotoMetadata,photoThumbnail,savePhotoThumbnail} from "./photos.ts";
import {collaboration} from "./playlist-collaboration.ts";
import {changePlaylist, listPlaylists, playlistDetails} from "./playlists.ts";
import type {IncomingMessage, ServerResponse} from "node:http";
import type {Pool, PoolClient} from "pg";
import {readOfficeSource, changeSharing, listSharedLinks, downloadFile, downloadSharedFile, sharedFileDetails, listFiles, listPhotoTrash, listVersions, openFileMedia, mediaContentType, readOfficePreview, manageFile, manageFiles, moveFiles, readUpload, restorePhotoTrash, restoreVersion, revokeTransfer, saveFile, searchFileMedia, storageUsage, uploadDetails} from "./drive-files.ts";
import {skipDuplicateSongUpload} from "./song-duplicates.ts";
import type {FileStorage} from "./drive-files.ts";
import {restorePhotoFolder,changeFolder, DriveError, listFolders, trashFolder, searchDrive, folderId} from "./drive.ts";
import {
  checkPassword, digest, hashPassword, makeTotpSecret, matchingStep,
  openSecret, sealSecret, token,
} from "./account-crypto.ts";
import {companionConsentPage,issueCompanionCode,exchangeCompanionCode,companionOwner,revokeCompanionToken,validateCompanionClient,companionExtensionId} from "./companion-auth.ts";

const prefix = "/api/account/";
const sessionAge = 60 * 60 * 24 * 7;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
type Fields = Record<string, unknown>;
type Purpose = "verify" | "reset" | "deletion-cancel";
type User = {
  id: string;
  email: string;
  display_name: string | null;
  username: string | null;
  verified_at: Date | null;
  suspended_at?: Date | null;
  admin_require_totp?:boolean;
  admin_reset_required?:boolean;
  admin_read_only?:boolean;
  admin_blocked_apps?:string[];
  password_hash: string | null;
  totp_secret: string | null;
  pending_totp_secret: string | null;
  last_totp_step: string;
};
export type AccountOptions = {
  pool: Pool;
  storage?: FileStorage;
  studentVerificationStorage?: FileStorage;
  origin: string;
  key: Buffer;
  sendLink: (email: string, purpose: Purpose | "change-email" | "transfer", url: string) => Promise<void>;
  sendWelcome?: (email: string, name: string, username: string) => Promise<void>;
  sendSignInvitation?: (email:string,name:string,title:string,message:string,link:string,expiresAt:string|null) => Promise<void>;
  sendOfficeInvitation?: (email:string,inviter:string,title:string,role:string,link:string,expiresAt:string) => Promise<void>;
  onError?: (error: unknown) => void;
};

class AccountError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function fail(status: number, message: string): never {
  throw new AccountError(status, message);
}

function field(body: Fields, name: string) {
  return typeof body[name] === "string" ? body[name] as string : "";
}

function password(body: Fields, setting = false, name = "password") {
  const value = field(body, name);
  if (!value || Buffer.byteLength(value) > 1024 || (setting && [...value].length < 12)) {
    fail(400, setting ? "Use a password of at least 12 characters and at most 1024 bytes." : "Enter a valid password.");
  }
  return value;
}

const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,29}$/;

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\x00-\x1f\x7f]/.test(value);
}

function conflict(error: unknown, constraint: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505" &&
    "constraint" in error && error.constraint === constraint;
}

function accountProfile(user: User) {
  return {id: user.id, email: user.email, name: user.display_name ?? "", username: user.username ?? "",
    ...(user.admin_require_totp?{authenticatorRequired:true}:{}),twoFactorEnabled: Boolean(user.totp_secret)};
}

async function readBody(req: IncomingMessage, maxBytes=8192): Promise<Fields> {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
    fail(415, "Expected a JSON request.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn: false})) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      fail(413, "Request is too large.");
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Invalid JSON receives the same response as other invalid request bodies.
  }
  return fail(400, "Invalid request body.");
}

export function requestSessionHash(req:IncomingMessage,origin:string) {
  const prefix=(origin.startsWith("https:")?"__Host-zunko_session":"zunko_session")+"=";
  const session=req.headers.cookie?.split(";").map(part=>part.trim()).find(part=>part.startsWith(prefix))?.slice(prefix.length)??"";
  return tokenPattern.test(session)?digest(session):"";
}

export function createAccounts({pool, origin, key, sendLink, storage, studentVerificationStorage, sendWelcome, sendOfficeInvitation, onError}: AccountOptions) {
  let activeUploads = 0;
  const secure = origin.startsWith("https:");
  const cookieName = secure ? "__Host-zunko_session" : "zunko_session";

  function cookie(value: string, maxAge: number) {
    return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  }

  async function transaction<T>(work: (db: PoolClient) => Promise<T>) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  async function rateLimit(scope: string, identity: string, max: number, seconds: number) {
    const result = await pool.query<{hits: number}>(`
      INSERT INTO account_rate_limits (key, hits, expires_at)
      VALUES ($1, 1, now() + make_interval(secs => $2))
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN account_rate_limits.expires_at <= now() THEN 1
          ELSE LEAST(account_rate_limits.hits + 1, $3 + 1) END,
        expires_at = CASE WHEN account_rate_limits.expires_at <= now()
          THEN EXCLUDED.expires_at ELSE account_rate_limits.expires_at END
      RETURNING hits`, [`${scope}:${digest(identity)}`, seconds, max]);
    if (result.rows[0].hits > max) fail(429, "Too many attempts. Try again later.");
  }

  async function requestLink(email: string, purpose: Purpose, next?: unknown, displayName?: string, referralCode?: string) {
    const value = token();
    const name = typeof displayName === "string" ? displayName.trim().slice(0,80) : "";
    const account = await transaction(async db => {
      if (purpose === "verify") {
        await db.query("INSERT INTO users (email, display_name) VALUES ($1, $2) ON CONFLICT DO NOTHING", [email, name || null]);
        if (name) await db.query("UPDATE users SET display_name = COALESCE(NULLIF(display_name,''), $2) WHERE lower(email) = $1 AND verified_at IS NULL", [email, name]);
      }
      const {rows: [user]} = await db.query<User>("SELECT * FROM users WHERE lower(email) = $1 FOR UPDATE", [email]);
      if (!user || user.suspended_at || Boolean(user.verified_at) !== (purpose === "reset")) return null;
      if (purpose === "verify" && referralCode) await recordReferralAttribution(db,user.id,referralCode);
      await db.query(`
        INSERT INTO account_tokens (token_hash, owner_id, purpose, expires_at)
        VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [digest(value), user.id, purpose, purpose === "verify" ? 60 : 30]);
      return user;
    });
    if (account) {
      // Fragments keep one-time secrets out of HTTP request URLs and reverse proxy logs.
      const path = purpose === "reset" && next === "/admin" ? "/account?next=%2Fadmin" : purpose === "verify" && next === "/student/portal" ? "/account?next=%2Fstudent%2Fportal" : purpose === "verify" && typeof next === "string" && /^\/office\/accept#token=[a-f0-9]{64}$/.test(next) ? "/account?next="+encodeURIComponent(next) : "/account";
      await sendLink(email, purpose, `${origin}${path}#${purpose}=${value}`);
    }
  }

  async function redeem(body: Fields, purpose: Purpose) {
    const value = field(body, "token");
    if (!tokenPattern.test(value)) fail(400, "This link is invalid or expired.");
    const tokenHash = digest(value);
    const {rows: [link]} = await pool.query<{owner_id: string}>(`
      SELECT owner_id FROM account_tokens WHERE token_hash = $1 AND purpose = $2 AND expires_at > now()`,
    [tokenHash, purpose]);
    if (!link) fail(400, "This link is invalid or expired.");
    const hash = await hashPassword(password(body, true));
    const completed = await transaction(async db => {
      const {rows: [user]} = await db.query<User>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [link.owner_id]);
      const used = await db.query(`
        DELETE FROM account_tokens WHERE token_hash = $1 AND purpose = $2 AND expires_at > now()`,
      [tokenHash, purpose]);
      if (!used.rowCount || !user || user.suspended_at || Boolean(user.verified_at) !== (purpose === "reset")) {
        fail(400, "This link is invalid or expired.");
      }
      await db.query("UPDATE users SET admin_reset_required=false, verified_at = COALESCE(verified_at, now()), password_hash = $1, pending_totp_secret = NULL WHERE id = $2", [hash, user.id]);
      if (purpose === "verify") await qualifyReferral(db,user.id);
      await db.query("DELETE FROM account_tokens WHERE owner_id = $1 AND purpose = $2", [user.id, purpose]);
      await db.query("DELETE FROM pending_email_changes WHERE owner_id = $1", [user.id]);
      await db.query("DELETE FROM sessions WHERE owner_id = $1", [user.id]);
      const {rows:[profile]} = await db.query<{display_name:string|null;username:string|null}>(
        "SELECT display_name, username FROM user_profiles WHERE user_id=$1", [user.id]);
      return {email:user.email, name:profile?.display_name ?? user.display_name ?? "", username:profile?.username ?? ""};
    });
    if (purpose === "verify" && sendWelcome) {
      try { await sendWelcome(completed.email, completed.name, completed.username); }
      catch { console.warn("OneDock welcome email delivery failed."); }
    }
  }

  function useCode(user: User, encrypted: string, code: string) {
    const step = matchingStep(openSecret(encrypted, key, user.id), code, Number(user.last_totp_step));
    if (step === null) fail(401, "Enter a valid, unused authenticator code.");
    return step;
  }

  async function login(body: Fields, identifier: string) {
    const pass = password(body);
    const byEmail = identifier.includes("@");
    const {rows: [account]} = await pool.query<User>(`
      SELECT users.* FROM users
      WHERE ${byEmail ? "lower(email) = $1" : "id = (SELECT user_id FROM user_profiles WHERE username = $1)"}`,
    [identifier]);
    if (!await checkPassword(pass, account?.password_hash ?? null) || !account?.verified_at || account.suspended_at) {
      fail(401, "Sign-in details are incorrect.");
    }
    return transaction(async db => {
      const {rows: [user]} = await db.query<User>("SELECT * FROM users WHERE id = $1 FOR UPDATE", [account.id]);
      const matches = byEmail ? user.email.toLowerCase() === identifier : (await db.query(
        "SELECT 1 FROM user_profiles WHERE user_id = $1 AND username = $2", [user.id, identifier],
      )).rowCount;
      if (user.suspended_at || !matches || user.password_hash !== account.password_hash) fail(401, "Sign-in details are incorrect.");
      if(user.admin_reset_required)fail(403,"Reset your password using Forgot password before signing in.");
      if (user.totp_secret) {
        const code = field(body, "code");
        if (!code) return null;
        const step = useCode(user, user.totp_secret, code);
        await db.query("UPDATE users SET last_totp_step = $1 WHERE id = $2", [step, user.id]);
      }
      const value = token();
      await db.query(`
        INSERT INTO sessions (owner_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
      [user.id, digest(value), sessionAge]);
      return value;
    });
  }

  async function sessionUser(db: Pool | PoolClient, hash: string) {
    const {rows: [user]} = await db.query<User>(`
      SELECT users.*, user_profiles.display_name, user_profiles.username
      FROM users JOIN sessions ON sessions.owner_id = users.id
      LEFT JOIN user_profiles ON user_profiles.user_id = users.id
      WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`, [hash]);
    if (!user || user.suspended_at) fail(401, "Sign in to continue.");
    return user;
  }

  async function updateProfile(sessionHash: string, body: Fields) {
    if (typeof body.name !== "string" || typeof body.username !== "string") fail(400, "Enter valid profile details.");
    const name = field(body, "name").trim().normalize("NFC");
    const username = field(body, "username").trim().toLowerCase();
    if ([...name].length > 80 || /[\p{Cc}]/u.test(name)) fail(400, "Use a name of up to 80 characters.");
    if (username && !usernamePattern.test(username)) {
      fail(400, "Use 3–30 letters, numbers, dots, underscores or hyphens, starting with a letter or number.");
    }
    const account = await sessionUser(pool, sessionHash);
    try {
      return await transaction(async db => {
        await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [account.id]);
        const user = await sessionUser(db, sessionHash);
        await db.query(`
          INSERT INTO user_profiles (user_id, display_name, username) VALUES ($1, $2, $3)
          ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, username = EXCLUDED.username`,
        [user.id, name || null, username || null]);
        return accountProfile({...user, display_name: name, username});
      });
    } catch (error) {
      if (conflict(error, "user_profiles_username_key")) fail(409, "This username is already taken.");
      throw error;
    }
  }

  async function changeCredentials(action: "change-password" | "request-email-change", sessionHash: string, body: Fields) {
    const account = await sessionUser(pool, sessionHash);
    await rateLimit(action, account.id, 8, 900);
    const currentPassword = password(body);
    if (!await checkPassword(currentPassword, account.password_hash)) fail(401, "Current password is incorrect.");
    const changingPassword = action === "change-password";
    const email = field(body, "email").trim().toLowerCase();
    if (!changingPassword && !validEmail(email)) fail(400, "Enter a valid new email address.");
    const nextHash = changingPassword ? await hashPassword(password(body, true, "newPassword")) : null;
    const value = changingPassword ? null : token();
    await transaction(async db => {
      await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [account.id]);
      const user = await sessionUser(db, sessionHash);
      if (user.password_hash !== account.password_hash) fail(401, "Sign in again to continue.");
      if (user.totp_secret) {
        const step = useCode(user, user.totp_secret, field(body, "code"));
        await db.query("UPDATE users SET last_totp_step = $1 WHERE id = $2", [step, user.id]);
      }
      if (nextHash) {
        await db.query("UPDATE users SET password_hash = $1, pending_totp_secret = NULL WHERE id = $2", [nextHash, user.id]);
        await db.query("DELETE FROM account_tokens WHERE owner_id = $1", [user.id]);
        await db.query("DELETE FROM pending_email_changes WHERE owner_id = $1", [user.id]);
        await db.query("DELETE FROM sessions WHERE owner_id = $1 AND token_hash <> $2", [user.id, sessionHash]);
      } else if (value) {
        if (user.email.toLowerCase() === email) fail(400, "Enter a different email address.");
        if ((await db.query("SELECT 1 FROM users WHERE lower(email) = $1", [email])).rowCount) {
          fail(409, "This email address is already in use.");
        }
        await db.query(`
          INSERT INTO pending_email_changes (owner_id, email, token_hash, expires_at)
          VALUES ($1, $2, $3, now() + interval '30 minutes')
          ON CONFLICT (owner_id) DO UPDATE SET email = EXCLUDED.email, token_hash = EXCLUDED.token_hash,
            expires_at = EXCLUDED.expires_at`, [user.id, email, digest(value)]);
      }
    });
    if (value) {
      try {
        await sendLink(email, "change-email", `${origin}/account#change-email=${value}`);
      } catch {
        await pool.query("DELETE FROM pending_email_changes WHERE owner_id = $1 AND token_hash = $2", [account.id, digest(value)]);
        fail(503, "We couldn’t send the confirmation email. Try again later.");
      }
    }
  }

  async function confirmEmailChange(body: Fields, sessionHash: string) {
    const value = field(body, "token");
    if (!tokenPattern.test(value)) fail(400, "This link is invalid or expired.");
    const tokenHash = digest(value);
    const {rows: [change]} = await pool.query<{owner_id: string}>(`
      SELECT owner_id FROM pending_email_changes WHERE token_hash = $1 AND expires_at > now()`, [tokenHash]);
    if (!change) fail(400, "This link is invalid or expired.");
    try {
      await transaction(async db => {
        await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [change.owner_id]);
        const {rows: [pending]} = await db.query<{email: string}>(`
          DELETE FROM pending_email_changes WHERE owner_id = $1 AND token_hash = $2 AND expires_at > now()
          RETURNING email`, [change.owner_id, tokenHash]);
        if (!pending) fail(400, "This link is invalid or expired.");
        await db.query("UPDATE users SET email = $1, verified_at = now() WHERE id = $2", [pending.email, change.owner_id]);
        await db.query("DELETE FROM account_tokens WHERE owner_id = $1", [change.owner_id]);
        await db.query("DELETE FROM sessions WHERE owner_id = $1 AND token_hash <> $2", [change.owner_id, sessionHash]);
      });
    } catch (error) {
      if (conflict(error, "users_email_normalized") || conflict(error, "users_email_key")) fail(409, "This email address is already in use.");
      throw error;
    }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, pathname: string) {
    const action = pathname.slice(prefix.length);
    const sessionHash = requestSessionHash(req,origin);
    const respond = (value: object) => res.end(JSON.stringify(value));
    const extensionOrigin="chrome-extension://"+companionExtensionId(),pulsedeckOrigins=new Set(["https://pulsedeck.onedock.cloud","https://pulsedeck-ym2j.onrender.com"]);
    const requestOrigin=req.headers.origin??"";
    const allowedClientOrigin=requestOrigin===extensionOrigin&&Boolean(companionExtensionId())?extensionOrigin:pulsedeckOrigins.has(requestOrigin)?requestOrigin:"";
    if(allowedClientOrigin){res.setHeader("Access-Control-Allow-Origin",allowedClientOrigin);res.setHeader("Access-Control-Allow-Methods","GET,POST,OPTIONS");res.setHeader("Access-Control-Allow-Headers","Authorization,Content-Type,Range");res.setHeader("Access-Control-Expose-Headers","Content-Length,Content-Range,Accept-Ranges,Content-Type");res.setHeader("Vary","Origin");}
    if(req.method==="OPTIONS"&&allowedClientOrigin){res.statusCode=204;res.end();return;}
    try {
      if(action==="companion/authorize"&&req.method==="GET"){
        const q=new URL(req.url??"/",origin).searchParams,clientId=q.get("client_id")??"",redirectUri=q.get("redirect_uri")??"",challenge=q.get("code_challenge")??"",state=q.get("state")??"";
        validateCompanionClient(clientId,redirectUri);
        if(q.get("code_challenge_method")!=="S256")fail(400,"Unsupported PKCE method.");
        if(!/^[A-Za-z0-9_-]{43}$/.test(challenge)||!/^[A-Za-z0-9_-]{16,128}$/.test(state))fail(400,"Invalid authorisation request.");
        try{await sessionUser(pool,sessionHash);}catch(error){if(error instanceof AccountError&&error.status===401){const next=req.url??"/api/account/companion/authorize";res.writeHead(302,{Location:new URL("/account?next="+encodeURIComponent(next),origin).toString(),"Cache-Control":"no-store"}).end();return;}throw error;}
        res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}).end(companionConsentPage(clientId,redirectUri,challenge,state));return;
      }
      if(action==="companion/approve"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const body=await readBody(req,4096),clientId=field(body,"clientId"),redirectUri=field(body,"redirectUri"),challenge=field(body,"challenge"),state=field(body,"state");
        const user=await sessionUser(pool,sessionHash);await rateLimit("companion-approve",user.id,10,900);
        const code=await issueCompanionCode(pool,user.id,clientId,redirectUri,challenge);
        return respond({redirect:redirectUri+"?code="+encodeURIComponent(code)+"&state="+encodeURIComponent(state)});
      }
      if(action==="companion/token"&&req.method==="POST"){
        if(req.headers.origin!==extensionOrigin&&!pulsedeckOrigins.has(req.headers.origin??""))fail(403,"Unregistered application origin.");
        const body=await readBody(req,4096);
        return respond(await exchangeCompanionCode(pool,field(body,"code"),field(body,"code_verifier"),field(body,"client_id"),field(body,"redirect_uri")));
      }
      if(action==="companion/revoke"&&req.method==="POST"){
        if(req.headers.origin!==extensionOrigin&&!pulsedeckOrigins.has(req.headers.origin??""))fail(403,"Unregistered application origin.");
        return respond(await revokeCompanionToken(pool,req.headers.authorization));
      }
      if(action==="companion/entitlements"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"music.read");res.setHeader("Cache-Control","private, no-store");return respond(await pulsedeckRecordingEntitlement(pool,owner));}
      if(action==="pulsedeck/music/files"&&req.method==="GET"){
        const owner=await companionOwner(pool,req.headers.authorization,"music.read");
        if(!storage)fail(404,"Music storage is unavailable.");
        const query=new URLSearchParams(req.url?.split("?")[1]);query.set("view","music");
        return respond(await listFiles(pool,owner,query));
      }
      if(action==="pulsedeck/music/playlists"&&req.method==="GET"){
        const owner=await companionOwner(pool,req.headers.authorization,"music.read");
        if(!storage)fail(404,"Music storage is unavailable.");
        const query=new URLSearchParams(req.url?.split("?")[1]);query.set("kind","audio");
        return respond(query.has("id")?await playlistDetails(pool,owner,query.get("id")):await listPlaylists(pool,owner,query));
      }
      if(action==="pulsedeck/music/flow"&&req.method==="GET"){
        await companionOwner(pool,req.headers.authorization,"music.read");
        await requireService(pool,["music"]);
        res.setHeader("Cache-Control","private, no-store");
        return respond({tracks:await flowCatalogue(pool)});
      }
      if(action==="pulsedeck/music/stream"&&req.method==="GET"){
        const owner=await companionOwner(pool,req.headers.authorization,"music.read");
        if(!storage)fail(404,"Music storage is unavailable.");
        await requireService(pool,["music"]);
        const query=new URLSearchParams(req.url?.split("?")[1]),isFlow=query.get("source")==="flow",id=folderId(query.get("id"),isFlow?"track":"file");
        const url=isFlow?await flowStream(pool,storage,id):await openFileMedia(pool,storage,owner,new URLSearchParams({id}),"audio");
        const mediaType=isFlow?"audio/mpeg":await mediaContentType(pool,owner,new URLSearchParams({id}),"audio");
        const range=req.headers.range;if(range&&!/^bytes=\d*-\d*$/.test(range))fail(416,"Invalid media range.");
        const controller=new AbortController(),abort=()=>controller.abort();res.once("close",abort);
        try{
          const upstream=await fetch(url,{headers:range?{Range:range}:{},signal:controller.signal,redirect:"error"});
          if(![200,206,416].includes(upstream.status)){await upstream.body?.cancel();fail(502,"Music stream unavailable.");}
          res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Type",mediaType||"application/octet-stream");
          for(const key of ["content-length","content-range","accept-ranges"]){const value=upstream.headers.get(key);if(value)res.setHeader(key,value);}
          res.statusCode=upstream.status;
          if(upstream.body){const reader=upstream.body.getReader();try{while(!controller.signal.aborted){const {done,value}=await reader.read();if(done)break;if(!res.write(value))await new Promise<void>(resolve=>{const finish=()=>{res.off("drain",finish);res.off("close",finish);resolve();};res.once("drain",finish);res.once("close",finish);});}}finally{await reader.cancel().catch(()=>{});}}
          res.end();
        }catch(error){if(res.headersSent||controller.signal.aborted){res.destroy();return;}throw error;}finally{res.off("close",abort);}
        return;
      }
      const serviceQuery = new URLSearchParams(req.url?.split("?")[1]);
      if(action==="cancel-deletion"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const payload=await readBody(req,8192),value=field(payload,"token");
        if(!tokenPattern.test(value))fail(400,"This cancellation link is invalid or expired.");
        return respond(await cancelAccountDeletion(pool,deletionTokenHash(value)));
      }
      const portalCookie=origin.startsWith("https:")?"__Host-onedock_business_portal":"onedock_business_portal";
      const portalSession=req.headers.cookie?.split(";").map(part=>part.trim()).find(part=>part.startsWith(portalCookie+"="))?.slice(portalCookie.length+1)??"";
      if(action==="business-portal-session"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const body=await readBody(req,4096),session=await createBusinessPortalSession(pool,field(body,"token"));
        res.setHeader("Set-Cookie",portalCookie+"="+session+"; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400"+(origin.startsWith("https:")?"; Secure":""));
        res.setHeader("Referrer-Policy","no-referrer");return respond({ok:true});
      }
      if(action==="business-portal"&&req.method==="GET"){
        res.setHeader("Cache-Control","private, no-store");res.setHeader("Referrer-Policy","no-referrer");
        return respond(await businessPortalRead(pool,portalSession));
      }
      if(action==="business-portal-file"&&req.method==="GET"){
        if(!storage)fail(503,"File storage is unavailable.");
        const file=await businessPortalFileRead(pool,portalSession,serviceQuery.get("id")??"");
        const url=await downloadFile(pool,storage,file.file_owner_id,new URLSearchParams([["id",file.file_id]]));
        res.writeHead(302,{Location:url,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}).end();return;
      }
      const policy=await sessionPolicy(pool,sessionHash);
      const apps=action.startsWith("convert/")?["convert"]:accountServices(action,serviceQuery);
      enforceAccount(policy,action,req.method,apps);
      if(action==="office/events"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        const id=folderId(serviceQuery.get("id"),"document");
        const read=()=>officeRead(pool,user.id,"collaboration",new URLSearchParams([["id",id]]));
        const initial=await read();
        res.writeHead(200,{
          "Content-Type":"text/event-stream; charset=utf-8",
          "Cache-Control":"private, no-store, no-transform",
          "Connection":"keep-alive",
          "X-Accel-Buffering":"no",
          "X-Content-Type-Options":"nosniff",
        });
        res.write("retry: 3000\n");
        res.write("event: update\ndata: "+JSON.stringify(initial)+"\n\n");
        const fingerprint=(value:any)=>JSON.stringify({revision:value.revision,role:value.role,comments:value.comments,mentions:value.mentions,presence:value.presence.map(({user_id,email,position,revision}:any)=>({user_id,email,position,revision}))});let previous=fingerprint(initial),busy=false;
        const timer=setInterval(()=>{if(busy||res.destroyed)return;busy=true;void (async()=>{
          try{
            await sessionUser(pool,sessionHash);
            const next=await read(),serialized=JSON.stringify(next),nextFingerprint=fingerprint(next);
            if(nextFingerprint!==previous){previous=nextFingerprint;res.write("event: update\ndata: "+serialized+"\n\n");}
          }catch(error){
            if(!res.destroyed){res.write("event: unavailable\ndata: {}\n\n");res.end();}
            clearInterval(timer);
          }finally{busy=false;}
        })();},2000);
        const heartbeat=setInterval(()=>{if(!res.destroyed)res.write(": keep-alive\n\n");else clearInterval(heartbeat);},15000);
        res.once("close",()=>{clearInterval(timer);clearInterval(heartbeat);});
        return;
      }
      if(action.startsWith("convert/")){
        if(action!=="convert/status")await requireService(pool,["convert"]);
        res.setHeader("Cache-Control","private, no-store");
        if(action==="convert/status"&&req.method==="GET"){
          let owner:string|undefined; if(sessionHash)try{owner=(await sessionUser(pool,sessionHash)).id;}catch(e){if(!(e instanceof AccountError)||e.status!==401)throw e;}
          await rateLimit("convert-status",owner??req.socket.remoteAddress??"unknown",120,60);
          return respond(await convertStatus(pool,owner,!!storage));
        }
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("convert-account",user.id,240,60);
        const status=await convertStatus(pool,user.id,!!storage);
        if(action==="convert/account"&&req.method==="GET")return respond(await convertAccount(pool,user.id));
        if(action==="convert/account"&&req.method==="POST"){
          if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
          const body=await readBody(req);
          if(!status.enabled&&!["clear","preset-delete"].includes(String(body.operation)))fail(503,"Convert is paused.");
          return respond(await transaction(async db=>{await sessionUser(db,sessionHash);const current=await convertStatus(db,user.id,!!storage);if(!current.enabled&&!["clear","preset-delete"].includes(String(body.operation)))fail(503,"Convert is paused.");return convertWrite(db,user.id,body,current.premium);}));
        }
        if(action==="convert/drive"&&req.method==="GET"){
          if(!status.drive||!storage)fail(503,"Drive is unavailable.");
          const term=(serviceQuery.get("q")??"").trim().slice(0,100);
          const {rows}=await pool.query(`SELECT f.id,f.name,v.bytes::float8 AS bytes FROM files f JOIN LATERAL (SELECT o.bytes,o.provider FROM file_versions v JOIN storage_objects o ON o.owner_id=v.owner_id AND o.id=v.object_id WHERE v.owner_id=f.owner_id AND v.file_id=f.id ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1) v ON true WHERE f.owner_id=$1 AND f.deleted_at IS NULL AND v.provider='r2' AND v.bytes BETWEEN 1 AND $2 AND ($3='' OR strpos(lower(f.name),lower($3))>0) ORDER BY lower(f.name),f.id LIMIT 50`,[user.id,status.limits.largeImage,term]);
          return respond({files:rows});
        }
        fail(404,"Unknown Convert action.");
      }
      if (action.startsWith("admin/")) {
        res.setHeader("Cache-Control","private, no-store");
        const actor = await sessionUser(pool,sessionHash);
        const grant=await permissions(pool,actor);
        if(!grant.owner&&!grant.roles.length)requireAdmin(actor);
        if (req.method === "GET") {
          if(action==="admin/capabilities")return respond(grant);
          authorize(grant,action.slice(6));
          await rateLimit("admin-read",actor.id,120,60);
          return respond(await adminRead(pool,action.slice(6),serviceQuery,action.slice(6)==="student-verifications"?studentVerificationStorage:storage,action.slice(6)==="student-verifications"?storage:undefined));
        }
        if (req.method !== "POST" || req.headers.origin !== origin || action !== "admin/action") {
          fail(403,"Admin action requires a same-origin request.");
        }
        await rateLimit("admin-write",actor.id,60,60);
        const body = await readBody(req,1500000);
        authorize(grant,body.action,true);
        const mail=body.action==="account-reset"?"reset":body.action==="account-verification"?"verify":null;
        if(mail)await rateLimit("admin-account-email",String(body.id),4,900);
        const result=await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[actor.id]);
          const result=await adminWrite(db,await sessionUser(db,sessionHash),body);
          const email=mail?(await db.query("SELECT email FROM users WHERE id=$1",[body.id])).rows[0].email:null;
          return {result,email};
        });
        if(mail){
          try{await requestLink(result.email,mail);}
          catch{fail(503,mail==="reset"?"Reset required, but delivery failed. The user can request a new reset email.":"Verification email delivery failed.");}
        }
        return respond(result.result);
      }
      if(action==="student-verification-status"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        res.setHeader("Cache-Control","private, no-store");
        const {rows:[record]}=await pool.query(`SELECT id,institution_email,email_verified_at,status,submitted_at,reviewed_at,rejection_reason,application_details
          FROM student_verifications WHERE owner_id=$1 ORDER BY submitted_at DESC LIMIT 1`,[user.id]);
        return respond({verification:record?{status:record.status,institutionEmail:record.institution_email,emailVerifiedAt:record.email_verified_at,submittedAt:record.submitted_at,reviewedAt:record.reviewed_at,rejectionReason:record.rejection_reason,details:record.application_details??{}}:null});
      }
      if(action==="student-verification-submit"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const user=await sessionUser(pool,sessionHash);
        if(!studentVerificationStorage)fail(503,"Student verification document storage is unavailable.");
        await rateLimit("student-verification-submit",user.id,3,86400);
        const body=await readBody(req,9*1024*1024);
        const institutionName=field(body,"institutionName").trim();
        const institutionEmail=field(body,"institutionEmail").trim().toLowerCase();
        const course=field(body,"course").trim();
        const graduationYear=Number(body.graduationYear);
        if(institutionName.length<2||institutionName.length>160)fail(400,"Enter your college or university name.");
        if(!validEmail(institutionEmail))fail(400,"Enter a valid college or university email address.");
        if(course.length<2||course.length>160)fail(400,"Enter your course or programme.");
        if(!Number.isInteger(graduationYear)||graduationYear<2026||graduationYear>2045)fail(400,"Enter a valid expected graduation year.");
        if(body.consent!==true)fail(400,"Confirm the student verification declaration before submitting.");
        const applicationDetails:Record<string,unknown>={institutionName,course,graduationYear,consent:true,consentedAt:new Date().toISOString()};
        const decode=(value:unknown,label:string,allowed:string[])=>{
          if(typeof value!=="string"||value.length>4*1024*1024*1.4)fail(400,label+" file is too large or invalid.");
          const match=/^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
          if(!match||!allowed.includes(match[1]))fail(400,"Upload "+label.toLowerCase()+" as a PDF, JPG or PNG file.");
          const bytes=Buffer.from(match[2],"base64");
          if(!bytes.length||bytes.length>3*1024*1024||bytes.toString("base64").replace(/=+$/,"")!==match[2].replace(/=+$/,""))fail(400,label+" file must be no larger than 3 MB.");
          const pdf=bytes.subarray(0,5).toString()==="%PDF-";
          const jpeg=bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
          const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
          if(!(match[1]==="application/pdf"&&pdf)&&!(match[1]==="image/jpeg"&&jpeg)&&!(match[1]==="image/png"&&png))fail(400,label+" file contents do not match the selected file type.");
          return {bytes,mimeType:match[1]};
        };
        const idFile=decode(body.studentId,"Student ID",["application/pdf","image/jpeg","image/png"]);
        const selfieFile=decode(body.selfie,"Selfie",["image/jpeg","image/png"]);
        applicationDetails.studentIdMimeType=idFile.mimeType;
        applicationDetails.selfieMimeType=selfieFile.mimeType;
        const idKey="student-verification/"+user.id+"/"+token();
        const selfieKey="student-verification/"+user.id+"/"+token();
        let idStored=false,selfieStored=false;
        try{
          await studentVerificationStorage.upload(idKey,idFile.bytes,idFile.mimeType);idStored=true;
          await studentVerificationStorage.upload(selfieKey,selfieFile.bytes,selfieFile.mimeType);selfieStored=true;
          const result=await transaction(async db=>{
            await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);
            await sessionUser(db,sessionHash);
            const {rows:[latest]}=await db.query("SELECT status,student_id_object_key,selfie_object_key FROM student_verifications WHERE owner_id=$1 ORDER BY submitted_at DESC LIMIT 1 FOR UPDATE",[user.id]);
            if(latest?.status==="approved")fail(409,"Your student status is already approved.");
            if(latest?.status==="pending")fail(409,"Your student verification is already awaiting review.");
            const {rows:[created]}=await db.query(`INSERT INTO student_verifications(owner_id,institution_email,student_id_object_key,selfie_object_key,application_details,status)
              VALUES($1,$2,$3,$4,$5::jsonb,'pending') RETURNING id,status,submitted_at`,[user.id,institutionEmail,idKey,selfieKey,JSON.stringify(applicationDetails)]);
            return {created,previous:latest?{id:latest.student_id_object_key,selfie:latest.selfie_object_key}:null};
          });
          if(result.previous){await studentVerificationStorage.remove(result.previous.id).catch(()=>{});await studentVerificationStorage.remove(result.previous.selfie).catch(()=>{});}
          res.statusCode=201;
          return respond({verification:{status:result.created.status,submittedAt:result.created.submitted_at}});
        }catch(error){
          if(idStored)await studentVerificationStorage.remove(idKey).catch(()=>{});
          if(selfieStored)await studentVerificationStorage.remove(selfieKey).catch(()=>{});
          throw error;
        }
      }
      await requireService(pool,accountServices(action,serviceQuery));
      const gatedFeature=endpointFeature(action,req.method);
      if(gatedFeature&&action!=="drive/musicbrainz"){const owner=await sessionUser(pool,sessionHash);if(req.method==="POST"&&req.headers.origin!==origin)fail(403,"Same-origin request required.");await enforceConfiguredAccess(pool,owner.id,gatedFeature); }
      if (action.startsWith("office/notes/")) {
        const operation = action.slice("office/notes/".length);
        const user = await sessionUser(pool, sessionHash);
        if (req.method === "GET") return respond(await readNotes(pool, user.id, operation, serviceQuery));
        if (req.method !== "POST" || req.headers.origin !== origin) fail(403, "Request origin is invalid.");
        await rateLimit("notes-write", user.id, 120, 60);
        const body = await readBody(req, 262_144);
        return respond(await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return writeNote(db, user.id, operation, body, Boolean(storage));
        }));
      }
      if (action.startsWith("office/forms/")) {
        const operation = action.slice("office/forms/".length);
        if (operation === "public" && req.method === "GET") {
          return respond(await readPublishedForm(pool, serviceQuery));
        }
        if (operation === "submit" && req.method === "POST") {
          if (req.headers.origin !== origin) fail(403, "Request origin is invalid.");
          await rateLimit("forms-submit", req.socket.remoteAddress ?? "unknown", 240, 60);
          const body = await readBody(req, 65_536);
          return respond(await transaction(db => submitForm(db, body)));
        }
        const user = await sessionUser(pool, sessionHash);
        if (req.method === "GET") return respond(await readForms(pool, user.id, operation, serviceQuery));
        if (req.method !== "POST" || req.headers.origin !== origin) fail(403, "Request origin is invalid.");
        await rateLimit("forms-owner-write", user.id, 120, 60);
        const body = await readBody(req, 262_144);
        return respond(await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return writeForm(db, user.id, operation, body);
        }));
      }
      if(action==="companion/drive/files"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"drive.read");const q=new URLSearchParams(req.url?.split("?")[1]);res.setHeader("Cache-Control","private, no-store");return respond(await listFiles(pool,owner,q));}
      if(action==="companion/drive/search"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"drive.read");const q=new URLSearchParams(req.url?.split("?")[1]);res.setHeader("Cache-Control","private, no-store");return respond(await searchDrive(pool,owner,q,true));}
      if(action==="companion/drive/usage"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"drive.read");res.setHeader("Cache-Control","private, no-store");return respond(await storageUsage(pool,owner));}
      if(action==="companion/drive/share"&&req.method==="POST"){const owner=await companionOwner(pool,req.headers.authorization,"drive.upload");const body=await readBody(req,8192);const result=await transaction(async db=>{const active=await companionOwner(db,req.headers.authorization,"drive.upload");if(active!==owner)fail(409,"Companion account changed.");const link=await changeSharing(db,owner,field(body,"id"),true,key,{hours:body.hours??168,downloadLimit:body.downloadLimit??null,password:body.password??""},false);if(!link)fail(500,"Share link could not be created.");return {...link,url:origin+"/share#"+link.value};});return respond(result);}
      if(action==="companion/drive/download"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"drive.read");if(!storage)fail(503,"Drive storage is unavailable.");const q=new URLSearchParams(req.url?.split("?")[1]);const url=await downloadFile(pool,storage,owner,q);return respond({url});}
      if(action==="companion/drive/upload"&&req.method==="POST"){const owner=await companionOwner(pool,req.headers.authorization,"drive.upload");if(!storage)fail(503,"Drive storage is unavailable.");await rateLimit("companion-drive-upload",owner,120,900);const details=uploadDetails(req);const payload=await readUpload(req,storage,owner,details);const stagedKey="key" in payload?payload.key:undefined;let kept=false;try{const result=await transaction(async db=>{const active=await companionOwner(db,req.headers.authorization,"drive.upload");if(active!==owner)fail(409,"Companion account changed.");await checkConfiguredAccess(db,owner,"drive.upload");const duplicate=await skipDuplicateSongUpload(db,owner,details,payload);if(duplicate)return duplicate;const saved=await saveFile(db,storage,owner,details,payload,{});kept=saved.created;await qualifyReferral(db,owner);return saved;});if("skipped" in result){res.statusCode=200;return respond(result);}return respond(result);}finally{if(stagedKey&&!kept)await storage.remove(stagedKey).catch(()=>console.error("OneDock upload cleanup failed."));}}
      if(action==="companion/vault/state"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"vault.write");res.setHeader("Cache-Control","private, no-store");return respond({...await vaultState(pool,owner),premium:(await applicationEntitlement(pool,owner,"vault")).premium});}
      if(action==="companion/vault/files"&&req.method==="GET"){const owner=await companionOwner(pool,req.headers.authorization,"vault.write");res.setHeader("Cache-Control","private, no-store");return respond(await vaultList(pool,owner));}
      if(action==="companion/vault/save"&&req.method==="POST"){const owner=await companionOwner(pool,req.headers.authorization,"vault.write");await rateLimit("companion-vault-write",owner,30,60);const query=new URLSearchParams(req.url?.split("?")[1]);const id=folderId(query.get("id"),"file");const upload=await readVaultUpload(req);const result=await transaction(async db=>{const active=await companionOwner(db,req.headers.authorization,"vault.write");if(active!==owner)fail(409,"Companion account changed.");const premium=(await applicationEntitlement(db,owner,"vault")).premium;return storeVaultFile(db,owner,id,upload,storage,premium);});await cleanupVaultObjects(pool,storage);return respond(result);}
      if (action.startsWith("vault/")) {
        const user = await sessionUser(pool, sessionHash);
        if (req.method === "GET" && action === "vault/state") return respond({...await vaultState(pool,user.id),premium:(await applicationEntitlement(pool,user.id,"vault")).premium});
        if (req.method === "GET" && action === "vault/backups") { await requirePremium(pool,user.id,"vault"); return respond(await listVaultShieldBackups(pool,user.id)); }
        if (req.headers["x-vault-owner"] !== user.id) fail(409, "The signed-in account changed. Reload Vault.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        if (req.method === "GET" && action === "vault/files") return respond(await vaultList(pool, user.id));
        if (req.method === "GET" && action === "vault/file") {
          const {content_iv, ciphertext} = await vaultDownload(pool, user.id, folderId(query.get("id"), "file"),storage);
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Content-Length", ciphertext.length);
          res.setHeader("Content-Disposition", "attachment");
          res.setHeader("X-Vault-Content-Iv", content_iv.toString("base64url"));
          return res.end(ciphertext);
        }
        if (req.method !== "POST" || req.headers.origin !== origin) fail(403, "Request origin is invalid.");
        await rateLimit("vault-write", user.id, 100, 60);
        if (action === "vault/setup") {
          const body = await readBody(req);
          return respond(await transaction(async db => {
            await sessionUser(db, sessionHash);
            return createVault(db, user.id, body);
          }));
        }
        if(action==="vault/rename") {const id=folderId(query.get("id"),"file"),body=await readBody(req);return respond(await transaction(async db=>{const active=await sessionUser(db,sessionHash);if(active.id!==user.id)fail(409,"The signed-in account changed.");await requirePremium(db,user.id,"vault");return renameVaultItem(db,user.id,id,body);}));}
        if(action==="vault/details"){
          const id=folderId(query.get("id"),"file"),body=await readBody(req);
          return respond(await transaction(async db=>{
            const active=await sessionUser(db,sessionHash);
            if(active.id!==user.id)fail(409,"The signed-in account changed.");
            return renameVaultItem(db,user.id,id,body);
          }));
        }
        if(action==="vault/backup"){
          const mode=query.get("mode")==="daily"?"daily":"manual";
          if(mode==="manual")await rateLimit("vault-manual-backup",user.id,3,3600);
          const createdObjects:string[]=[];
          let result:Awaited<ReturnType<typeof createVaultShieldBackup>>;
          try{
            result=await transaction(async db=>{
              const active=await sessionUser(db,sessionHash);
              if(active.id!==user.id)fail(409,"The signed-in account changed.");
              await requirePremium(db,user.id,"vault");
              return createVaultShieldBackup(db,user.id,storage,mode,createdObjects);
            });
          }catch(error){
            if(storage)await Promise.allSettled(createdObjects.map(key=>storage.remove(key)));
            throw error;
          }
          await cleanupVaultObjects(pool,storage);
          return respond(result);
        }
        if(action==="vault/restore"){
          const body=await readBody(req);
          await rateLimit("vault-restore",user.id,5,3600);
          const createdObjects:string[]=[];
          let result:Awaited<ReturnType<typeof restoreVaultShieldBackup>>;
          try{
            result=await transaction(async db=>{
              const active=await sessionUser(db,sessionHash);
              if(active.id!==user.id)fail(409,"The signed-in account changed.");
              await requirePremium(db,user.id,"vault");
              return restoreVaultShieldBackup(db,user.id,storage,body,createdObjects);
            });
          }catch(error){
            if(storage)await Promise.allSettled(createdObjects.map(key=>storage.remove(key)));
            throw error;
          }
          await cleanupVaultObjects(pool,storage);
          return respond(result);
        }
        if (action === "vault/save" || action === "vault/remove") {
          const id = folderId(query.get("id"), "file");
          const upload = action === "vault/save" ? await readVaultUpload(req) : null;
          const result=await transaction(async db=>{
            const active=await sessionUser(db,sessionHash);
            if(active.id!==user.id)fail(409,"The signed-in account changed.");
            const premium=(await applicationEntitlement(db,user.id,"vault")).premium;
            if(upload&&query.get("premium")==="1"&&!premium)fail(403,"Premium Vault required.");
            if(upload&&!premium&&query.get("premium")!==null)fail(403,"Premium Vault required.");
            return upload?storeVaultFile(db,user.id,id,upload,storage,premium):removeVaultFile(db,user.id,id);
          });
          await cleanupVaultObjects(pool,storage);
          return respond(result);
        }
        fail(404, "Vault action not found.");
      }
      if(action==="notification-read"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const user=await sessionUser(pool,sessionHash);
        const fields=await readBody(req);
        return respond(await markAnnouncement(pool,user.id,fields.id));
      }
      if(req.method==="GET"&&action==="notifications"){const user=await sessionUser(pool,sessionHash);const playlist=await pool.query("SELECT n.id,n.message,n.created_at,n.read_at FROM playlist_collaboration_notifications n JOIN media_playlists p ON p.id=n.playlist_id WHERE n.user_id=$1 AND (p.owner_id=$1 OR EXISTS(SELECT 1 FROM playlist_collaborators c WHERE c.playlist_id=p.id AND c.user_id=$1)) ORDER BY n.created_at DESC LIMIT 100",[user.id]);const office=await officeRead(pool,user.id,"notifications",new URLSearchParams());return respond({playlist:playlist.rows,office,announcements:await listAnnouncements(pool,user.id)});}
      if(req.method==="GET"&&["office/workspaces","office/workspace"].includes(action)){const user=await sessionUser(pool,sessionHash);return respond(await readOfficeWorkspaces(pool,user.id,action.slice(7),new URLSearchParams(req.url?.split("?")[1])));}
      if(req.method==="GET"&&action==="office/admin"){const user=await sessionUser(pool,sessionHash);return respond(await officeAdmin(pool,user.id,undefined,new URLSearchParams(req.url?.split("?")[1])));}
      if(req.method==="GET"&&["office/list","office/open","office/history","office/revision","office/members","office/shared","office/entitlements","office/collaboration","office/notifications"].includes(action)){const user=await sessionUser(pool,sessionHash);return respond(await officeRead(pool,user.id,action.slice(7),new URLSearchParams(req.url?.split("?")[1])));}
      if(action==="delete-account"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("delete-account",user.id,3,86400);
        const body=await readBody(req,8192);
        if(!await checkPassword(password(body),user.password_hash))fail(401,"Your current password is incorrect.");
        if(user.totp_secret){const step=useCode(user,user.totp_secret,field(body,"code"));await pool.query("UPDATE users SET last_totp_step=$1 WHERE id=$2",[step,user.id]);}
        const value=newDeletionToken();
        await requestAccountDeletion(pool,user.id,user.email,deletionTokenHash(value));
        try{await sendLink(user.email,"deletion-cancel",origin+"/account#cancel-deletion="+value);}
        catch{await cancelAccountDeletion(pool,deletionTokenHash(value));fail(503,"We couldn’t send your cancellation link, so the deletion request was cancelled. Please try again later.");}
        res.setHeader("Cache-Control","private, no-store");
        return respond({ok:true,graceDays:30});
      }
      if (action === "session" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        return respond({user: accountProfile(user)});
      }
      if (action === "referrals" && req.method === "GET") {
        const user = await sessionUser(pool,sessionHash);
        await rateLimit("referral-overview",user.id,60,900);
        res.setHeader("Cache-Control","private, no-store");
        return respond(await referralOverview(pool,user.id,origin));
      }
      if (action === "dashboard" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        const usage = await storageUsage(pool,user.id);
        const flags=await serviceFlags(pool);
        const blocked=(path:string)=>pageServices(path).some(app=>user.admin_blocked_apps?.includes(app))?{status:403}:serviceBlock(flags,pageServices(path));
        const disabled=["/drive","/photos","/music","/videos","/drive?view=music","/drive?view=videos","/office","/backup","/sync","/transfer","/vault","/convert","/tools"]
          .filter(path=>blocked(path)?.status===403);
        const recent = storage && !blocked("/drive") ? await pool.query("SELECT f.id,f.name,f.folder_id,v.updated_at FROM files f JOIN LATERAL (SELECT created_at AS updated_at FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC LIMIT 1) v ON true WHERE f.owner_id=$1 AND f.deleted_at IS NULL ORDER BY v.updated_at DESC LIMIT 8",[user.id]) : {rows:[]};
        const photos = storage && !blocked("/photos") ? await pool.query("SELECT f.id,f.name,d.viewed_at FROM photo_library_details d JOIN files f ON f.owner_id=d.owner_id AND f.id=d.file_id WHERE d.owner_id=$1 AND f.deleted_at IS NULL AND d.viewed_at IS NOT NULL AND lower(f.name) ~ '[.](jpg|jpeg|png|gif|webp|avif)$' ORDER BY d.viewed_at DESC LIMIT 6",[user.id]) : {rows:[]};
        const music = storage && !blocked("/drive?view=music") ? await pool.query("SELECT f.id,f.name,p.last_played FROM music_track_plays p JOIN files f ON f.owner_id=p.owner_id AND f.id=p.file_id WHERE p.owner_id=$1 AND f.deleted_at IS NULL ORDER BY p.last_played DESC LIMIT 6",[user.id]) : {rows:[]};
        const uploads = storage && !blocked("/drive") ? await pool.query("SELECT f.id,f.name,f.folder_id,v.created_at AS uploaded_at,v.revision FROM file_versions v JOIN files f ON f.owner_id=v.owner_id AND f.id=v.file_id WHERE v.owner_id=$1 AND f.deleted_at IS NULL ORDER BY v.created_at DESC LIMIT 8",[user.id]) : {rows:[]};
        return respond({disabled,usage,recent:recent.rows,uploads:uploads.rows,photos:photos.rows,music:music.rows,storageAvailable:Boolean(storage)});
      }
      if(action==="data-export"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("account-data-export",user.id,2,3600);
        res.setHeader("Referrer-Policy","no-referrer");
        return await exportAccountData(pool,storage,user.id,res);
      }
      if(action==="vault-shield"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);await rateLimit("vault-shield-status",user.id,30,900);res.setHeader("Cache-Control","private, no-store");const entitlement=await applicationEntitlement(pool,user.id,"vault");const ready=process.env.STRIPE_BILLING_READY==="true";return respond({premium:entitlement.premium,plan:entitlement.plan,status:entitlement.status,periods:ready?["monthly","annual"].filter(period=>Boolean(shieldPrice(period))):[]});}
      if(action==="bundle-plans"&&req.method==="GET"){await sessionUser(pool,sessionHash);return respond(await bundleCatalogue(pool));}
      if(action==="trial"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await trialStatus(pool,user.id));}
      if(action==="membership-prices"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);await rateLimit("membership-prices",user.id,30,900);res.setHeader("Cache-Control","private, no-store");return respond(await membershipPrices(pool));}
      if(action==="family"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await familyRead(pool,user.id));}
      if(action==="family-write"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("family-write",user.id,60,900);const body=await readBody(req,8192);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return familyWrite(db,user.id,body,origin);}));}
      if(action==="received-gifts"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);return respond(await receivedGifts(pool,user.id));}
      if(["gift-checkout","gift-redeem","gift-cancel-draft"].includes(action)&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("gift-action",user.id,10,900);const body=await readBody(req,8192);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return action==="gift-checkout"?giftCheckout(db,user.id,origin,body):action==="gift-cancel-draft"?cancelGiftDraft(db,user.id,body):redeemGift(db,user.id,body);}));}
      if(action==="business-files"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        return respond(await businessDriveFiles(pool,user.id,serviceQuery.get("id")??""));
      }
      if(action==="business-file"&&req.method==="GET"){
        if(!storage)fail(503,"File storage is unavailable.");
        const user=await sessionUser(pool,sessionHash),file=await businessFileRead(pool,user.id,serviceQuery.get("id")??"");
        const url=await downloadFile(pool,storage,file.file_owner_id,new URLSearchParams([["id",file.file_id]]));
        res.writeHead(302,{Location:url,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}).end();return;
      }
      if(["business","business-details","business-invoices"].includes(action)&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");const id=new URL(req.url??"/",origin).searchParams.get("id")??"";return respond(action==="business"?await businessRead(pool,user.id):action==="business-details"?await businessDetails(pool,user.id,folderId(id)):await businessInvoices(pool,user.id,folderId(id)));}
      if(action==="business-write"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("business-write",user.id,60,900);const body=await readBody(req,24576);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return businessWrite(db,user.id,body,origin);}));}
      if(action==="subscription-groups"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await subscriptionGroups(pool,user.id));}
      if(action==="subscription-draft"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("subscription-draft",user.id,10,900);const body=await readBody(req,8192);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return createSubscriptionDraft(db,user.id,body);}));}
      if(action==="feature-access"&&req.method==="GET"){res.setHeader("Cache-Control","no-store");const user=await sessionUser(pool,sessionHash);const policies=await accessPolicies(pool);const features=await Promise.all(Object.entries(policies).map(async([key,policy])=>({key,...policy,...await configuredAccess(pool,user.id,key)})));return respond({features,...await featureUsage(pool,user.id)});}
      if(action==="feature-usage-history"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await customerUsageHistory(pool,user.id));}
      if(action==="feature-usage"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await featureUsage(pool,user.id));}
      if(action==="entitlements"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await applicationEntitlements(pool,user.id));}
      if(action==="subscriptions"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await centralSubscriptions(pool,user.id));}
      if(action==="pulsedeck-subscription"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);res.setHeader("Cache-Control","private, no-store");return respond(await pulsedeckSubscriptionStatus(pool,user.id));}
      if(action==="pulsedeck-trial-start"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("pulsedeck-trial-start",user.id,3,3600);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return startPulsedeckTrial(db,user.id);}));}
      if (action === "billing" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        return respond(await billingOverview(pool, user.id));
      }
      if (action === "services" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        const {rows} = await pool.query<{service_key: string; plan_id: string; status: string}>(`
          SELECT p.service_key, s.plan_id, s.status
          FROM subscriptions s JOIN plans p ON p.id = s.plan_id
          WHERE s.owner_id = $1 ORDER BY s.plan_id`, [user.id]);
        const services = brand.products.map(name => {
          const key = name.toLowerCase();
          const url = key === "drive" ? "/drive" : key === "vault" ? "/vault" : key === "sync" ? "/sync" : key === "backup" && storage ? "/sync" : key === "transfer" && storage ? "/transfer" : key === "music" && storage ? "/drive?view=music" : null;
          return {key, name, url, infoUrl: key === "backup" ? "/#service-sync" : "/#service-" + key,
            subscriptions: rows.filter(row => row.service_key === key).map(({plan_id, status}) => ({planId: plan_id, status}))};
        });
        return respond({services,...(canAdminister(user)||(await permissions(pool,user)).roles.length?{administrator:true}:{})});
      }
      if(action==="drive/photos-entitlements"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);const entitlement=await applicationEntitlement(pool,user.id,"photos");const premium=entitlement.premium;return respond({plan:premium?"premium":"standard",status:entitlement.status,checkoutAvailable:photosReady(),prices:photosPlans().map(({period,amount,price})=>({period,amount,available:photosReady()&&/^price_[A-Za-z0-9]+$/.test(price)})),features:{basicEditing:true,albums:true,sharing:true,smartAlbums:true,advancedEditing:premium,ai:premium,bulkConversion:premium,advancedSearch:premium,storageOptimisation:premium}});}
      if (action === "drive/settings" && req.method === "GET") {
        const owner=req.headers.authorization?.startsWith("Bearer ")?await companionOwner(pool,req.headers.authorization,"drive.read"):(await sessionUser(pool,sessionHash)).id;
        const {rows: [profile]} = await pool.query<{trash_retention_days: number | null}>(
          "SELECT trash_retention_days FROM user_profiles WHERE user_id = $1", [owner]);
        return respond({trashRetentionDays: profile?.trash_retention_days ?? null, filesEnabled: Boolean(storage)});
      }
      if (action === "drive/folders" && req.method === "GET") {
        const owner=req.headers.authorization?.startsWith("Bearer ")?await companionOwner(pool,req.headers.authorization,"drive.read"):(await sessionUser(pool,sessionHash)).id;
        const query = new URLSearchParams(req.url?.split("?")[1]);
        return respond({...await listFolders(pool, owner, query), filesEnabled: Boolean(storage)});
      }
      if(action==="drive/photo-thumbnail" && req.method==="GET"){const user=await sessionUser(pool,sessionHash);const q=new URLSearchParams(req.url?.split("?")[1]);return respond(await photoThumbnail(pool,user.id,q.get("id"),q.get("version")));}
      if(action==="drive/photo-library-details"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        const {rows}=await pool.query("SELECT d.file_id,d.tags,d.viewed_at FROM photo_library_details d JOIN files f ON f.owner_id=d.owner_id AND f.id=d.file_id WHERE d.owner_id=$1 AND f.deleted_at IS NULL ORDER BY d.viewed_at DESC NULLS LAST",[user.id]);
        return respond({tags:Object.fromEntries(rows.map(r=>[r.file_id,r.tags])),recent:rows.filter(r=>r.viewed_at).slice(0,200).map(r=>r.file_id)});
      }
      if(action==="appearance"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);const result=await pool.query("SELECT preferences FROM account_appearance WHERE owner_id=$1",[user.id]);return respond({preferences:result.rows[0]?.preferences||null});}
      if (action === "drive/photo-preferences" && req.method === "GET") {const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"File storage is unavailable.");return respond(await photoPreferences(pool,user.id));}
      if(["drive/shared-album","drive/shared-album-activity","drive/shared-album-media"].includes(action)&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash),q=new URLSearchParams(req.url?.split("?")[1]),owner=folderId(q.get("owner"),"owner"),album=folderId(q.get("album"),"album");
        await rateLimit("shared-album",user.id,300,60);
        if(action==="drive/shared-album")return respond(await sharedAlbumFiles(pool,user.id,owner,album,Math.max(1,Math.min(10000,Number(q.get("page"))||1))|0,q.get("accessToken")??""));
        if(action==="drive/shared-album-activity")return respond(await sharedAlbumActivity(pool,user.id,owner,album,q.get("accessToken")??""));
        if(!storage)fail(404,"Storage unavailable.");
        const id=folderId(q.get("id"),"file");await sharedAlbumMediaOwner(pool,user.id,owner,album,id,q.get("accessToken")??"");
        const kind=q.get("kind")==="video"?"video":"image";
        const url=await openFileMedia(pool,storage,owner,new URLSearchParams({id}),kind);
        res.writeHead(302,{Location:url,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}).end();return;
      }
      if(action==="drive/album-collaboration"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);return respond(await albumCollaboration(pool,user.id));}
      if (action === "drive/photo-albums" && req.method === "GET") {
        const user=await sessionUser(pool,sessionHash); if(!storage) fail(404,"File storage is unavailable."); return respond(await albums(pool,user.id));
      }
      if ((action === "drive/playlists" || action === "drive/playlist") && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        if (action === "drive/playlists") return respond(await listPlaylists(pool, user.id, query));
        return respond(await playlistDetails(pool, user.id, query.get("id")));
      }
      if (action === "drive/office-preview" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        await rateLimit("drive-office-preview", user.id, 30, 60);
        const {name, bytes, converted} = await readOfficePreview(pool, storage, user.id, new URLSearchParams(req.url?.split("?")[1]));
        res.setHeader("Cache-Control", "private, no-store");
        if (converted) res.setHeader("X-Zunko-Office-Converted", "1");
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Length", bytes.length);
        res.setHeader("Content-Disposition", "attachment");
        res.setHeader("X-Zunko-File-Name", encodeURIComponent(name));
        return res.end(bytes);
      }
      if (req.method === "GET" && ["backup/list", "backup/download", "backup/sets", "backup/export", "backup/history", "backup/recovery-points", "backup/recovery-files"].includes(action)) {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "Backup storage is unavailable.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        if (action === "backup/list") return respond(await listBackups(pool, user.id, query));
        if (action === "backup/recovery-points") return respond(await listSnapshots(pool, user.id, query));
        if (action === "backup/recovery-files") return respond(await previewSnapshot(pool, user.id, query));
        if (action === "backup/history") return respond(await listBackupHistory(pool, user.id, query));
        if (action === "backup/sets") return respond(await listBackupSets(pool, user.id, query));
        if (action === "backup/export") {
          await rateLimit("backup-export", user.id, 12, 900);
          return await exportBackupSet(pool, storage, user.id, query.get("id"), res);
        }
        const url = await downloadBackup(pool, storage, user.id, query.get("id"));
        res.setHeader("Referrer-Policy", "no-referrer");
        if(action==="drive/download")res.setHeader("Cache-Control","private, no-store");
        res.writeHead(303, {Location: url}).end();
        return;
      }
      if(action==="drive/photo-folder-details"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);const {rows}=await pool.query("SELECT d.* FROM photo_folder_details d JOIN folders f ON f.owner_id=d.owner_id AND f.id=d.folder_id WHERE d.owner_id=$1",[user.id]);return respond({folders:rows});}
      if(action==="drive/photo-folder-trash"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);const {rows}=await pool.query("SELECT id,name,deleted_at FROM photo_folder_trash WHERE owner_id=$1 ORDER BY deleted_at DESC LIMIT 100",[user.id]);return respond({folders:rows});}
      if(action==="drive/photo-zip"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"Storage unavailable.");return exportPhotoZip(pool,storage,user.id,new URLSearchParams(req.url?.split("?")[1]),res);}
      if (action === "drive/photo-trash" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        return respond(await listPhotoTrash(pool, user.id, new URLSearchParams(req.url?.split("?")[1])));
      }
 if(action==="drive/radio-library"&&req.method==="GET"){
 const user=await sessionUser(pool,sessionHash);
 const result=await pool.query("SELECT station,favourite,last_played FROM radio_stations_user WHERE owner_id=$1 ORDER BY last_played DESC NULLS LAST LIMIT 500",[user.id]);
 return respond({favourites:result.rows.filter(r=>r.favourite).map(r=>r.station),recent:result.rows.filter(r=>r.last_played).slice(0,50).map(r=>({...r.station,last:r.last_played}))});
 }
 if(action==="drive/musicbrainz"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);await requireService(pool,["music","musicMetadata"]);await checkConfiguredAccess(pool,user.id,"music.metadataLookup");const result=await lookupMusicBrainz(new URLSearchParams(req.url?.split("?")[1]));await enforceConfiguredAccess(pool,user.id,"music.metadataLookup");return respond(result);}
 if(action==="drive/music-features"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);const base=await musicFeatures(pool);const keys=["discoveryRecommendations","similarArtists","similarSongs","rediscover","discoveryMixes","listeningMemories"];const access=await Promise.all(keys.map(key=>configuredAccess(pool,user.id,"music."+key)));return respond({...base,...Object.fromEntries(keys.map((key,i)=>[key,access[i].allowed])),discoveryLimits:Object.fromEntries(keys.map((key,i)=>[key,access[i].limit]))});}
      if(action==="drive/music-artwork"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"Storage unavailable.");const q=new URLSearchParams(req.url?.split("?")[1]);const {rows:[art]}=await pool.query("SELECT a.object_key FROM music_embedded_artwork a JOIN files f ON f.id=a.file_id AND f.owner_id=a.owner_id WHERE a.owner_id=$1 AND a.file_id=$2 AND a.version_id=$3 AND f.deleted_at IS NULL",[user.id,q.get("id"),q.get("version")]);if(!art)fail(404,"Artwork unavailable.");const source=await fetch(await storage.mediaUrl(art.object_key,"image/jpeg"),{signal:AbortSignal.timeout(10000)});if(!source.ok)fail(404,"Artwork unavailable.");const bytes=Buffer.from(await source.arrayBuffer());if(bytes.length>2097152)fail(413,"Artwork too large.");res.writeHead(200,{"Content-Type":"image/jpeg","Cache-Control":"private, max-age=300","X-Content-Type-Options":"nosniff"}).end(bytes);return;}
 if(action==="drive/music-library"&&req.method==="GET"){
        const user=await sessionUser(pool,sessionHash);
        const features=await musicFeatures(pool);
        const keys=["discoveryRecommendations","similarArtists","similarSongs","rediscover","discoveryMixes","listeningMemories"];const access=await Promise.all(keys.map(key=>configuredAccess(pool,user.id,"music."+key)));const featureSet:Record<string,unknown>={...features,...Object.fromEntries(keys.map((key,i)=>[key,access[i].allowed])),discoveryLimits:Object.fromEntries(keys.map((key,i)=>[key,access[i].limit]))};
        const [prefs,tags,plays,history]=await Promise.all([
          pool.query("SELECT groups FROM music_library_preferences WHERE owner_id=$1",[user.id]),
          pool.query("SELECT file_id,version_id,tags FROM music_track_metadata WHERE owner_id=$1",[user.id]),
          pool.query("SELECT file_id,play_count,last_played FROM music_track_plays WHERE owner_id=$1",[user.id]),
          featureSet.listeningMemories?pool.query("SELECT file_id,played_at FROM music_listening_history WHERE owner_id=$1 ORDER BY played_at DESC LIMIT 500",[user.id]):Promise.resolve({rows:[]})
        ]);
        return respond({groups:prefs.rows[0]?.groups??[],tags:Object.fromEntries(tags.rows.map(r=>[r.file_id+":"+r.version_id,r.tags])),features:featureSet,plays:Object.fromEntries((features.musicHistory?plays.rows:[]).map(r=>[r.file_id,{count:r.play_count,last:new Date(r.last_played).getTime()}])),history:history.rows});
      }
      if (action === "drive/edit-image" && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        const url = await openFileMedia(pool, storage, user.id, query, "image");
        const source = await fetch(url, {signal: AbortSignal.timeout(30000)});
        if (!source.ok || !source.body) fail(502, "Original image unavailable.");
        const limit = 100 * 1024 * 1024;
        const reader = source.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.byteLength;
            if (size > limit) { await reader.cancel(); fail(413, "Image exceeds editor size limit."); }
            chunks.push(part.value);
          }
        } finally { reader.releaseLock(); }
        res.writeHead(200, {"Content-Type":"application/octet-stream","Content-Length":size,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}).end(Buffer.concat(chunks));
        return;
      }
      if (action === "drive/flow-uploads" || action === "drive/flow-listen") {
        await requireService(pool,["music","musicHistory"]);
        if(action === "drive/flow-uploads"){
          const actor=await sessionUser(pool,sessionHash);
          res.setHeader("Cache-Control","private, no-store");
          if(req.method==="GET") return respond({admin:canAdminister(actor),tracks:await flowCatalogue(pool)});
          requireAdmin(actor);
          if(req.method!=="POST" || req.headers.origin!==origin) fail(403,"Same-origin request required.");
          await rateLimit("flow-publish",actor.id,120,60);
          if(!storage)fail(404,"Storage unavailable.");
          const details=await readBody(req);
          if(["edit","repair","suggest"].includes(String(details.action))){
            return respond(await updateFlow(pool,storage,details));
          }
          const published=await publishFlow(pool,actor.id,details,storage);
          return respond(published ?? {ok:true});
        }
      }
      if(action==="drive/photo-hidden"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);return respond(await hiddenPhotoIds(pool,user.id));}
      if(action==="drive/privacy-activity"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);await requirePremium(pool,user.id,"photos");const q=new URLSearchParams(req.url?.split("?")[1]);return respond(await privacyActivity(pool,user.id,q.get("page")));}
      if ((action === "drive/files" || action === "drive/download" || action === "drive/listen" || action === "drive/flow-listen" || action === "drive/shared-listen" || action === "drive/watch" || action === "drive/preview" || action === "drive/read-pdf" || action === "drive/usage" || action === "drive/versions") && req.method === "GET") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        if(action==="drive/files"&&query.get("view")==="photos"&&!await mediaFeatureEnabled(pool,"photos.dashboard"))fail(403,"Photos dashboard is disabled.");
        if (action === "drive/usage") {
          const quota = await storageUsage(pool, user.id);
          const usage = await pool.query("SELECT COALESCE(used,0)::text AS used FROM central_feature_usage WHERE owner_id=$1 AND feature_key='transfer.bytes' AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date",[user.id]);
          const policy = await configuredAccess(pool,user.id,"transfer.bytes");
          return respond({...quota,transfer:{used_bytes:usage.rows[0]?.used??"0",limit_bytes:policy.limit,allowed:policy.allowed,period:"month"}});
        }
        if (action === "drive/versions") return respond(await listVersions(pool, user.id, query));
        if (action === "drive/files") { if(query.has("album"))await verifyAlbumAccess(pool,user.id,user.id,query.get("album"),query.get("albumAccessToken")??""); return respond(await listFiles(pool, user.id, query)); }
        let mediaOwner=user.id;
        if(action==="drive/shared-listen"){const playlist=folderId(query.get("playlist"),"playlist"),file=folderId(query.get("id"),"file");const {rows:[grant]}=await pool.query("SELECT p.owner_id FROM media_playlists p JOIN playlist_approved_tracks a ON a.playlist_id=p.id JOIN media_playlist_items i ON i.playlist_id=p.id AND i.file_id=a.file_id AND i.owner_id=p.owner_id LEFT JOIN playlist_collaborators c ON c.playlist_id=p.id AND c.user_id=$3 WHERE p.id=$1 AND a.file_id=$2 AND p.kind=\'audio\' AND (p.owner_id=$3 OR c.accepted)",[playlist,file,user.id]);if(!grant)fail(404,"Shared track unavailable.");mediaOwner=grant.owner_id;query.delete("version");}
        const mediaKind = action === "drive/read-pdf" ? "pdf" : action === "drive/preview" ? "image" : action === "drive/watch" ? "video" : "audio";
        const url = action === "drive/flow-listen"
          ? await flowStream(pool,storage,folderId(query.get("id"),"track"))
          : action === "drive/download"
          ? await downloadFile(pool, storage, user.id, query)
          : await openFileMedia(pool, storage, mediaOwner, query, mediaKind);
        const mediaType = action === "drive/download" ? null : action === "drive/flow-listen" ? "audio/mpeg" : await mediaContentType(pool, mediaOwner, query, mediaKind);
        if(action==="drive/listen" || action==="drive/flow-listen" || action==="drive/shared-listen" || action==="drive/read-pdf"){
          const range=req.headers.range;
          if(range&&!/^bytes=\d*-\d*$/.test(range))fail(416,"Invalid media range.");
          const controller=new AbortController();
          const abort=()=>controller.abort();
          res.once("close",abort);
          try{
            const upstream=await fetch(url,{headers:range?{Range:range}:{},signal:controller.signal,redirect:"error"});
            if(![200,206,416].includes(upstream.status)){await upstream.body?.cancel();fail(502,"Media unavailable.");}
            res.setHeader("Cache-Control","private, no-store");
            res.setHeader("X-Content-Type-Options","nosniff");
            res.setHeader("Content-Type",mediaType || "application/octet-stream");
            for(const key of ["content-length","content-range","accept-ranges"]){const value=upstream.headers.get(key);if(value)res.setHeader(key,value);}
            res.statusCode=upstream.status;
            if(upstream.body){const reader=upstream.body.getReader();try{while(!controller.signal.aborted){const {done,value}=await reader.read();if(done)break;if(!res.write(value))await new Promise<void>(resolve=>{const finish=()=>{res.off("drain",finish);res.off("close",finish);resolve();};res.once("drain",finish);res.once("close",finish);});}}finally{await reader.cancel().catch(()=>{});}}
            res.end();
          }catch(error){if(res.headersSent||controller.signal.aborted){res.destroy();return;}throw error;}finally{res.off("close",abort);}
          return;
        }
        res.writeHead(303, {Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"}).end();
        return;
      }
      if(action==="drive/office-source"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"File storage unavailable.");return respond(await readOfficeSource(pool,storage,user.id,new URLSearchParams(req.url?.split("?")[1])));}
      if (action === "sync-download" && req.method === "GET") {
        if (!storage) fail(404,"File storage unavailable.");
        await rateLimit("sync-download",req.socket.remoteAddress ?? "unknown",300,900);
        const owner=await deviceOwner(pool,req.headers.authorization);
        const query=new URLSearchParams(req.url?.split("?")[1]);
        res.setHeader("Cache-Control","private, no-store");
        return respond({url:await downloadFile(pool,storage,owner,query)});
      }
      if (action === "sync-drive-folders" && req.method === "GET") {
        const owner=await deviceOwner(pool,req.headers.authorization);
        await enforceConfiguredAccess(pool,owner,"drive");
        const query=new URLSearchParams(req.url?.split("?")[1]);
        return respond({...await listFolders(pool,owner,query),filesEnabled:Boolean(storage)});
      }
      if (action === "sync-drive-files" && req.method === "GET") {
        const owner=await deviceOwner(pool,req.headers.authorization);
        await enforceConfiguredAccess(pool,owner,"drive");
        const query=new URLSearchParams(req.url?.split("?")[1]);
        return respond(await listFiles(pool,owner,query));
      }
      if (action === "sync-manifest" && req.method === "GET") {
        await rateLimit("sync-manifest",req.socket.remoteAddress ?? "unknown",300,900);
        return respond(await syncManifest(pool,req.headers.authorization));
      }
      if(action==="vault-shield"&&req.method==="GET"){const user=await sessionUser(pool,sessionHash);return respond({...(await applicationEntitlement(pool,user.id,"vault")),monthly:199,annual:1999,currency:"USD",periods:shieldBillingReady()?["monthly","annual"]:[]});}
       if (req.method !== "POST" || (req.headers.origin !== origin && !["sync-backup","sync-backup-upload","sync-backup-multipart","sync-upload","sync-folder","sync-drive-folder","sync-drive-manage-file","sync-login","sync-disconnect"].includes(action))) fail(403, "Request origin is invalid.");
      if (action === "sync-drive-folder") {
        const owner=await deviceOwner(pool,req.headers.authorization);
        await rateLimit("sync-drive-folder",owner,120,900);
        await enforceConfiguredAccess(pool,owner,"drive");
        const payload=await readBody(req);
        const requested=payload.action??"create";
        if(typeof requested!=="string"||!["create","rename","move"].includes(requested))fail(400,"Choose a supported folder operation.");
        const operation=requested as "create"|"rename"|"move";
        return respond(await transaction(async db=>{
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
          await authenticatedDevice(db,req.headers.authorization);
          return changeFolder(db,owner,operation,payload);
        }));
      }
      if (action === "sync-drive-manage-file") {
        const owner=await deviceOwner(pool,req.headers.authorization);
        await rateLimit("sync-drive-manage",owner,120,900);
        await enforceConfiguredAccess(pool,owner,"drive");
        const payload=await readBody(req);
        const requested=payload.action;
        if(typeof requested!=="string"||!["rename-file","move-file","trash-file"].includes(requested))fail(400,"Choose a supported file operation.");
        const operation=requested as "rename-file"|"move-file"|"trash-file";
        return respond(await transaction(async db=>{
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
          await authenticatedDevice(db,req.headers.authorization);
          return manageFile(db,owner,operation,payload);
        }));
      }
      if (["drive/upload-start","drive/upload-part","drive/upload-finish","drive/upload-cancel"].includes(action)) {
        if (!storage) fail(404, "File storage is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        const operation = action.slice("drive/upload-".length);
        const body = operation === "part" ? Object.fromEntries(new URLSearchParams(req.url?.split("?")[1])) : await readBody(req);
        await rateLimit("drive-resumable", user.id, 1000, 900);
        if (activeUploads >= 4) fail(503,"Too many uploads are running.");
        activeUploads++;
        try {
          if (operation === "start") await transaction(db => cleanupUploads(db,storage));
          req.setTimeout(120000, () => req.destroy());
          const result = await transaction(async db => {
            await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);
            await sessionUser(db,sessionHash);
            if(operation!=="cancel")await checkConfiguredAccess(db,user.id,"drive.upload");
            const completed=await resumable(db,storage,user.id,operation,body,req);
            if(operation==="finish")await qualifyReferral(db,user.id);
            return completed;
          });
          return respond(result);
        } finally {activeUploads--;req.setTimeout(0);}
      }
      if (action === "sync-backup-multipart") {
        if (!storage) fail(404, "Backup storage is unavailable.");
        const query = new URLSearchParams(req.url?.split("?")[1]);
        const operation = query.get("operation");
        if (!operation || !["start", "part", "copy", "finish"].includes(operation)) fail(400, "Invalid backup upload action.");
        const device = await authenticatedDevice(pool, req.headers.authorization);
        if (activeUploads >= 4) fail(503, "Too many uploads are running. Try again shortly.");
        activeUploads++;
        try {
          const body = operation === "part" ? Object.fromEntries(query) : await readBody(req, 131_072);
          const input = operation === "part" ? await readBackupPart(req) : undefined;
          return respond(await transaction(async db => {
            await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [device.owner_id]);
            const verified = await authenticatedDevice(db, req.headers.authorization);
            await checkConfiguredAccess(db,device.owner_id,"backup.devices");
            if(operation==="start"||operation==="copy")await enforceConfiguredAccess(db,device.owner_id,"backup.create");else await checkConfiguredAccess(db,device.owner_id,"backup.create");
            return uploadBackupFile(db, storage, verified, operation, body, input);
          }));
        } finally {
          activeUploads--;
        }
      }
      if (action === "sync-backup") {
        const body = await readBody(req, 24_576);
        const device = await authenticatedDevice(pool, req.headers.authorization);
        return respond(await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [device.owner_id]);
          const verified = await authenticatedDevice(db, req.headers.authorization);
          if (body.action === "history") return reportBackupHistory(db, verified, body.events);
          await checkConfiguredAccess(db,device.owner_id,"backup.devices");
          return backupSetAction(db, verified, body);
        }));
      }
      if (action === "drive/upload" || action === "sync-upload" || action === "sync-backup-upload") {
        if (!storage) fail(404, "File storage is unavailable.");
        const backupUpload = action === "sync-backup-upload";
        const deviceUpload = action === "sync-upload" || backupUpload;
        const device = deviceUpload ? await authenticatedDevice(pool,req.headers.authorization) : null;
        const companion = action==="drive/upload"&&req.headers.authorization?.startsWith("Bearer ")?await companionOwner(pool,req.headers.authorization,"drive.upload"):null;
        const user = device ? {id:device.owner_id} : companion ? {id:companion} : await sessionUser(pool, sessionHash);
        const details = uploadDetails(req);
        const syncQuery=new URLSearchParams(req.url?.split("?")[1]);
        const backupSet = backupUpload && device ? await requireBackupSet(pool, device, syncQuery.get("set")) : null;
        const restoreMissing = action === "sync-upload" && syncQuery.get("ifAbsent") === "1" && "name" in details;
        const expected=deviceUpload && syncQuery.has("replace") ? folderId(syncQuery.get("baseVersion"),"base version") : null;
        if(deviceUpload && syncQuery.has("replace") && !expected) fail(409,"Base version required.");
        if (activeUploads >= 4) fail(503, "Too many uploads are running. Try again shortly.");
        activeUploads++;
        const staged: {key?: string} = {};
        let stored = false;
        try {
          if (!backupUpload) await rateLimit(restoreMissing ? "drive-sync-recovery" : "drive-upload", user.id, restoreMissing ? 500 : 60, 900);
          req.setTimeout(120_000);
          const stalled = () => req.destroy();
          req.once("timeout", stalled);
          const data = await readUpload(req, storage, user.id, details).finally(() => {
            req.off("timeout", stalled);
            req.setTimeout(0);
          });
          if ("key" in data) staged.key = data.key;
          const result = await transaction(async db => {
            await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
            if (deviceUpload) {
              const valid=await db.query("SELECT 1 FROM sync_devices WHERE owner_id=$1 AND token_hash=$2 AND revoked_at IS NULL FOR UPDATE",[user.id,digest((req.headers.authorization || "").slice(7))]);
              if (!valid.rowCount) fail(401,"Device revoked.");
              if (restoreMissing && "name" in details) {
                const existing = await db.query(`SELECT 1 FROM files WHERE owner_id=$1
                  AND folder_id IS NOT DISTINCT FROM $2::uuid AND lower(name)=lower($3)
                  AND id<>$4 AND deleted_at IS NULL LIMIT 1`,[user.id,details.parent,details.name,details.id]);
                if (existing.rowCount) fail(409,"A file with this name is already in Drive. Sync again to review it.");
              }
              if(expected){
                const {rows:[current]}=await db.query("SELECT v.id FROM file_versions v JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id WHERE v.owner_id=$1 AND v.file_id=$2 AND f.deleted_at IS NULL ORDER BY v.revision DESC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 1",[user.id,syncQuery.get("replace")]);
                if(current?.id!==expected){
                  const retry=await db.query("SELECT 1 FROM file_versions WHERE owner_id=$1 AND file_id=$2 AND request_id=$3 AND request_fingerprint=$4",[user.id,syncQuery.get("replace"),syncQuery.get("upload"),data.fingerprint]);
                  if(!current||!retry.rowCount)fail(409,"Cloud version changed; preserve local copy.");
                }
              }
            } else if(companion){await companionOwner(db,req.headers.authorization,"drive.upload");}else await sessionUser(db, sessionHash);
            if(!backupUpload) await checkConfiguredAccess(db,user.id,"drive.upload");
            if(action==="drive/upload"&&syncQuery.get("musicId3")==="1"){const id=folderId(syncQuery.get("replace"));const media=await searchFileMedia(db,user.id,[id]);if(!media.get(id)?.playable)fail(404,"Track unavailable.");await enforceConfiguredAccess(db,user.id,"music.id3");}
            if (action === "drive/upload" && !backupUpload) {
              const duplicate = await skipDuplicateSongUpload(db, user.id, details, data);
              if (duplicate) return duplicate;
            }
            const saved = backupSet && device
              ? await saveDeviceBackup(db, storage, device, backupSet, req.headers["x-zunko-backup-path"], req.headers["x-zunko-backup-hash"], details, data, staged)
              : await saveFile(db, storage, user.id, details, data, staged);
            if (saved.created && details.size > 0) await enforceConfiguredAccess(db, user.id, "transfer.bytes", details.size);
            stored = saved.created;
            if(saved.created && !backupUpload)await qualifyReferral(db,user.id);
            return saved;
          });
          if (!stored && staged.key) {
            await storage.remove(staged.key).catch(() => console.error("OneDock upload cleanup failed."));
          }
          if ("skipped" in result && result.skipped) {
            res.statusCode = 200;
            return respond(result);
          }
          const savedResult = result as {created: boolean; file: unknown};
          res.statusCode = savedResult.created ? 201 : 200;
          return respond({file: savedResult.file});
        } catch (error) {
          if (staged.key && !stored) {
            await storage.remove(staged.key).catch(() => console.error("OneDock upload cleanup failed."));
          }
          throw error;
        } finally {
          activeUploads--;
        }
      }
      const bodyLimit = ["drive/import-playlist","drive/preview-playlist-import","drive/playlist-backup-restore"].includes(action) ? 262144 : action === "drive/music-batch" ? 262144 : action === "office/save" || action === "office/create" ? 524288 : action === "backup/recovery-restore" ? 65536 : 8192;
      const body = await readBody(req, bodyLimit);

      if(action==="drive/music-batch"){if(req.method!=="POST"||req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await requireService(pool,["music","musicMetadata"]);await rateLimit("music-batch",user.id,30,900);if(body.kind!=="tags"&&body.kind!=="rename")fail(400,"Invalid music operation.");const kind=body.kind as "tags"|"rename";return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return musicBatch(db,user.id,kind,body.items);}));}
      if(action==="office/admin"){const user=await sessionUser(pool,sessionHash);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return officeAdmin(db,user.id,body);}));}
      if(action.startsWith("office/workspace-")){const user=await sessionUser(pool,sessionHash);return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return writeOfficeWorkspaces(db,user.id,action.slice(7),body);}));}

      if ([
        "office/create", "office/save", "office/rename", "office/duplicate",
        "office/move", "office/star", "office/trash", "office/restore",
        "office/recover", "office/share", "office/unshare", "office/presence", "office/comment", "office/resolve-comment", "office/read-mentions",
        "office/workspace-create","office/workspace-rename","office/workspace-delete","office/workspace-invite","office/workspace-remove-member","office/workspace-add-document","office/workspace-remove-document",
      ].includes(action)) {
        const user = await sessionUser(pool, sessionHash);
        const result=await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return officeWrite(db, user.id, action.slice(7), body);
        });
        if(action==="office/share"&&"token" in result){
          const invitation=(result as any).invitation,raw=(result as any).token;
          try{
            if(!sendOfficeInvitation)throw new Error("Office invitation email is not configured.");
            const {rows:[sender]}=await pool.query("SELECT COALESCE(display_name,email) AS name FROM users WHERE id=$1",[user.id]);
            await sendOfficeInvitation(invitation.email,sender?.name||"A OneDock user",(result as any).documentTitle,invitation.role,origin+"/office/accept#token="+raw,new Date(invitation.expires_at).toISOString());
            await pool.query("UPDATE office_invitations SET status='sent',sent_at=now(),delivery_error=NULL,updated_at=now() WHERE id=$1 AND status='pending'",[invitation.id]);
            return respond({ok:true,invitation:{...invitation,status:"sent",sent_at:new Date().toISOString()}});
          }catch(error){
            const reason=error instanceof Error?error.message:"Email delivery failed.";
            await pool.query("UPDATE office_invitations SET status='failed',delivery_error=$2,updated_at=now() WHERE id=$1",[invitation.id,reason.slice(0,300)]);
            return respond({ok:false,invitation:{...invitation,status:"failed"},error:"The invitation was saved, but the email could not be sent. Please try again."});
          }
        }
        return respond(result as object);
      }
      if(action==="office/accept"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const user=await sessionUser(pool,sessionHash),value=field(body,"token");
        if(!/^[a-f0-9]{64}$/.test(value))fail(400,"This invitation link is invalid or expired.");
        const tokenHash=digest(value);
        await pool.query("UPDATE office_invitations SET status='expired',updated_at=now() WHERE token_hash=$1 AND status IN ('pending','sent') AND expires_at<=now()",[tokenHash]);
        const accepted=await transaction(async db=>{
          const {rows:[inv]}=await db.query("SELECT * FROM office_invitations WHERE token_hash=$1 FOR UPDATE",[tokenHash]);
          if(!inv||!["pending","sent"].includes(inv.status))fail(400,"This invitation link is invalid, expired or already used.");
          if(new Date(inv.expires_at).getTime()<=Date.now())fail(400,"This invitation has expired.");
          if(String(inv.email).toLowerCase()!==user.email.toLowerCase())fail(403,"Sign in with the email address this invitation was sent to.");
          await db.query("INSERT INTO office_members(document_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(document_id,user_id) DO UPDATE SET role=EXCLUDED.role",[inv.document_id,user.id,inv.role]);
          await db.query("UPDATE office_invitations SET status='accepted',accepted_at=now(),token_hash=token_hash||'revoked',updated_at=now() WHERE id=$1",[inv.id]);
          const {rows:[document]}=await db.query("SELECT id,title,kind FROM office_documents WHERE id=$1 AND deleted_at IS NULL",[inv.document_id]);
          if(!document)fail(404,"The shared document is no longer available.");
          return {document,role:inv.role};
        });
        res.setHeader("Cache-Control","private, no-store");return respond({ok:true,...accepted});
      }
      if(action==="sync-login"){
        if(req.headers.origin && req.headers.origin!==origin)fail(403,"Request origin is invalid.");
        const email=field(body,"email").trim().toLowerCase();
        if(!validEmail(email))fail(400,"Enter a valid email address.");
        await rateLimit("login-address",req.socket.remoteAddress ?? "unknown",100,900);
        await rateLimit("login-account",email,10,900);
        const value=await login(body,email);
        if(!value)return respond({twoFactorRequired:true});
        const hash=digest(value);
        try{
          const user=await sessionUser(pool,hash);
          enforceAccount(await sessionPolicy(pool,hash),"sync-register","POST",["sync","drive"]);
          await enforceConfiguredAccess(pool,user.id,"sync.devices");
          return respond(await manageDevice(pool,user.id,"sync-register",body));
        }finally{await pool.query("DELETE FROM sessions WHERE token_hash=$1",[hash]);}
      }
      if(action==="sync-disconnect"){
        const authorization=req.headers.authorization||"";
        if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))fail(401,"Device authentication required.");
        await rateLimit("sync-disconnect",req.socket.remoteAddress??"unknown",60,900);
        await pool.query("UPDATE sync_devices SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL",[digest(authorization.slice(7))]);
        return respond({ok:true});
      }
      if(action==="sync-folder"){
        const owner=await deviceOwner(pool,req.headers.authorization);
        
        await rateLimit("sync-folder",owner,120,900);
        return respond(await transaction(async db=>{
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[owner]);
          const valid=await db.query("SELECT 1 FROM sync_devices WHERE owner_id=$1 AND token_hash=$2 AND revoked_at IS NULL FOR UPDATE",[owner,digest((req.headers.authorization||"").slice(7))]);
          if(!valid.rowCount)fail(401,"Device revoked.");
          await checkConfiguredAccess(db,owner,"sync.devices");await enforceConfiguredAccess(db,owner,"sync.folders");
          return changeFolder(db,owner,"create",body);
        }));
      }
      if (["sync-register","sync-devices","sync-revoke"].includes(action)) {
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("sync-management",user.id,60,900);
        if(action==="sync-register")await enforceConfiguredAccess(pool,user.id,"sync.devices");
        return respond(await manageDevice(pool,user.id,action,body));
      }
      if(["drive/photos-checkout","drive/photos-portal","drive/photos-history"].includes(action)&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);await rateLimit("photos-billing",user.id,20,900);return respond(await photosBilling(pool,user.id,origin,action.slice("drive/photos-".length),body));}
      if (["office/billing-checkout","office/billing-portal","office/billing-history"].includes(action)&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);await rateLimit("office-billing",user.id,20,900);return respond(await officeBilling(pool,user.id,origin,action));}
      if(action==="life-sign-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);return respond(await signBillingStatus(pool,user.id));}
      if(action==="life-sign-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-sign-checkout",user.id,5,900);return respond(await signCheckout(pool,user.id,origin));}
      if(action==="life-home-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-home-checkout",user.id,5,900);return respond(await homeCheckout(pool,user.id,origin));}
      if(action==="life-pets-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-pets-checkout",user.id,5,900);return respond(await petsCheckout(pool,user.id,origin));}
      if(action==="life-estate-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-estate-checkout",user.id,5,900);return respond(await estateCheckout(pool,user.id,origin));}
      if(action==="life-motor-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-motor-checkout",user.id,5,900);return respond(await motorCheckout(pool,user.id,origin));}
      if(action==="life-finance-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-finance-checkout",user.id,5,900);return respond(await financeCheckout(pool,user.id,origin));}
      if(action==="life-travel-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-travel-checkout",user.id,5,900);return respond(await travelCheckout(pool,user.id,origin));}
      if(action==="life-heritage-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-heritage-checkout",user.id,5,900);return respond(await heritageCheckout(pool,user.id,origin));}
      if(action==="life-kitchen-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-kitchen-checkout",user.id,5,900);return respond(await kitchenCheckout(pool,user.id,origin));}
      if(action==="vault-shield-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("vault-shield-checkout",user.id,5,900);return respond(await shieldCheckout(pool,user.id,origin,String(body.period)));}
      if(action==="bundle-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("bundle-checkout",user.id,5,900);return respond(await bundleCheckout(pool,user.id,origin,body));}
      if(action==="life-home-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_home_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:homeBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_HOME_MONTHLY")});}
      if(action==="life-pets-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_pets_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:petsBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_PETS_MONTHLY")});}
      if(action==="life-estate-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_estate_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:estateBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_ESTATE_MONTHLY")});}
      if(action==="life-motor-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_motor_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:motorBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_MOTOR_MONTHLY")});}
      if(action==="life-finance-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_finance_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:financeBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_FINANCE_MONTHLY")});}
      if(action==="life-travel-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_travel_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:travelBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_TRAVEL_MONTHLY")});}
      if(action==="life-heritage-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_heritage_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:heritageBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_HERITAGE_MONTHLY")});}
      if(action==="life-kitchen-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const {rows:[row]}=await pool.query("SELECT status FROM life_kitchen_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) ORDER BY updated_at DESC LIMIT 1",[user.id]);const complete=await pool.query("SELECT 1 FROM life_complete_subscriptions WHERE owner_id=$1 AND status IN ('active','trialing') AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",[user.id]);return respond({active:!!row||!!complete.rowCount,status:row?.status??null,available:kitchenBillingReady(),reason:lifeBillingIssue("STRIPE_PRICE_LIFE_KITCHEN_MONTHLY")});}
      if(action==="life-complete-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);return respond(await lifeCompleteStatus(pool,user.id));}
      if(action==="life-complete-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("life-complete-checkout",user.id,5,900);return respond(await lifeCompleteCheckout(pool,user.id,origin,String(body.period)));}
      if(action==="pos-plus-status"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);return respond(await posPlusStatus(pool,user.id));}
      if(action==="pos-plus-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("pos-plus-checkout",user.id,5,900);return respond(await posPlusCheckout(pool,user.id,origin,String(body.plan),String(body.period)));}
      if(action==="pulsedeck-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("pulsedeck-checkout",user.id,5,900);return respond(await pulsedeckCheckout(pool,user.id,origin,String(body.period)));}
      if(action==="trial-checkout"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("trial-checkout",user.id,5,900);return respond(await stripeTrialCheckout(pool,user.id,origin,body));}
      if(action==="trial-activate"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("trial-activate",user.id,5,900);return respond(await activateTrial(pool,user.id));}
      if(action==="subscription-change"&&req.method==="POST"){if(req.headers.origin!==origin)fail(403,"Same-origin request required.");const user=await sessionUser(pool,sessionHash);await rateLimit("subscription-change",user.id,20,900);return respond(await changeSubscription(pool,user.id,origin,body));}
      if(action==="student-checkout"&&req.method==="POST"){
        if(req.headers.origin!==origin)fail(403,"Same-origin request required.");
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("student-checkout",user.id,5,900);
        return respond(await startStudentCheckout(pool,user.id,origin,String(body.plan)));
      }
      if (["billing-checkout","billing-portal","billing-history"].includes(action)) {
        const user=await sessionUser(pool,sessionHash);
        await rateLimit("billing",user.id,20,900);
        if(action==="billing-checkout") return respond(await startCheckout(pool,user.id,origin,String(body.plan),String(body.period),body));
        if(action==="billing-portal") return respond(await billingPortal(pool,user.id,origin));
        return respond(await billingHistory(pool,user.id));
      }
      if(action==="drive/save-photo-thumbnail"){const user=await sessionUser(pool,sessionHash);if(!await mediaFeatureEnabled(pool,"photos.thumbnail_regeneration"))fail(403,"Photo thumbnail regeneration is disabled.");return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return savePhotoThumbnail(db,user.id,body);}));}
      if(action==="drive/save-photo-metadata"){const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"File storage is unavailable.");return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return savePhotoMetadata(db,user.id,body);}));}
 if(action==="drive/radio-library"){
 const user=await sessionUser(pool,sessionHash);await rateLimit("radio-library",user.id,120,60);
 const raw=body.station;if(!raw||typeof raw!=="object"||Array.isArray(raw))fail(400,"Invalid station.");
 const s=raw as Record<string,unknown>;
 const safe=(v:unknown)=>{if(typeof v!=="string"||v.length>2048)return "";try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password?u.href:"";}catch{return "";}};
 const url=safe(s.url);if(!url)fail(400,"Invalid station URL.");
 const station={url,name:String(s.name||"Radio station").slice(0,150),country:String(s.country||"").slice(0,100),tags:String(s.tags||"").slice(0,120),logo:safe(s.logo)};
 if(body.kind!=="play"&&(body.kind!=="favourite"||typeof body.favourite!=="boolean"))fail(400,"Invalid radio action.");
 await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await db.query("INSERT INTO radio_stations_user(owner_id,url,station,favourite,last_played) VALUES($1,$2,$3::jsonb,$4,CASE WHEN $5 THEN now() ELSE NULL END) ON CONFLICT(owner_id,url) DO UPDATE SET station=excluded.station,favourite=CASE WHEN $5 THEN radio_stations_user.favourite ELSE excluded.favourite END,last_played=CASE WHEN $5 THEN now() ELSE radio_stations_user.last_played END",[user.id,url,JSON.stringify(station),body.kind==="favourite"&&body.favourite===true,body.kind==="play"]);await db.query("DELETE FROM radio_stations_user WHERE owner_id=$1 AND NOT favourite AND url NOT IN (SELECT url FROM radio_stations_user WHERE owner_id=$1 AND NOT favourite ORDER BY last_played DESC NULLS LAST LIMIT 100)",[user.id]);});
 return respond({ok:true});
 }
 if(action==="drive/music-library"){
        const user=await sessionUser(pool,sessionHash);
        if(body.kind==="discovery"){
          const feature=String(body.feature);if(!["discoveryRecommendations","similarArtists","similarSongs","rediscover","discoveryMixes","listeningMemories"].includes(feature))fail(400,"Invalid discovery feature.");
          const units=Number(body.units);if(!Number.isSafeInteger(units)||units<1||units>100)fail(400,"Invalid discovery selection.");
          await enforceConfiguredAccess(pool,user.id,"music."+feature,units);
          return respond({ok:true});
        }else if(body.kind==="groups"){
          if(!Array.isArray(body.groups)||body.groups.length>1000||body.groups.some((v:unknown)=>typeof v!=="string"||v.length>260||! /^(artist|album):/.test(v)))fail(400,"Invalid music favourites.");
          await pool.query("INSERT INTO music_library_preferences(owner_id,groups) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO UPDATE SET groups=excluded.groups,updated_at=now()",[user.id,JSON.stringify(body.groups)]);
        }else{
          const id=typeof body.id==="string"?body.id:"";if(!/^[0-9a-f-]{36}$/i.test(id))fail(400,"Invalid track.");
          const media=await searchFileMedia(pool,user.id,[id]);if(!media.get(id)?.playable)fail(404,"Track unavailable.");
          if(body.kind==="play"){
            if(!(await musicFeatures(pool)).musicHistory)return respond({ok:true,recorded:false});
            await pool.query("WITH recorded AS (INSERT INTO music_track_plays(owner_id,file_id,play_count) VALUES($1,$2,1) ON CONFLICT(owner_id,file_id) DO UPDATE SET play_count=music_track_plays.play_count+1,last_played=now() WHERE music_track_plays.last_played<now()-interval '30 seconds' RETURNING owner_id,file_id), daily AS (INSERT INTO music_daily_plays(owner_id,file_id,day,plays) SELECT owner_id,file_id,(now() AT TIME ZONE 'UTC')::date,1 FROM recorded ON CONFLICT(owner_id,file_id,day) DO UPDATE SET plays=music_daily_plays.plays+1 RETURNING file_id) INSERT INTO music_listening_history(owner_id,file_id) SELECT owner_id,file_id FROM recorded",[user.id,id]);
            await pool.query("DELETE FROM music_listening_history WHERE owner_id=$1 AND id NOT IN (SELECT id FROM music_listening_history WHERE owner_id=$1 ORDER BY played_at DESC,id DESC LIMIT 2000)",[user.id]);
          }else if(body.kind==="scan"){
            await requireService(pool,["musicMetadata"]);
            if(!storage)fail(404,"Storage unavailable.");
            await rateLimit("music-header",user.id,200,60);
            const version=folderId(body.version,"version");
            const {name,embedded}=await inspectSong(pool,storage,user.id,id,version);
            return respond(await transaction(async db=>{
              await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);
              const ids=[user.id,id,version];
              const {rows:[existing]}=await db.query("SELECT tags FROM music_track_metadata WHERE owner_id=$1 AND file_id=$2 AND version_id=$3 FOR UPDATE",ids);
              const previous=existing?.tags||{};
              const tags={...previous};
              for(const [k,v] of Object.entries(repairMusic(name,previous,embedded)))if(v)tags[k]=v;
              if(JSON.stringify(tags)===JSON.stringify(previous))return {tags,changed:false};
              await enforceConfiguredAccess(db,user.id,"music.metadataEdit");
              if(tags.track!==previous.track||tags.disc!==previous.disc)await enforceConfiguredAccess(db,user.id,"music.numbering");
              await db.query("INSERT INTO music_track_metadata(owner_id,file_id,version_id,tags) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(owner_id,file_id,version_id) DO UPDATE SET tags=excluded.tags",[...ids,JSON.stringify(tags)]);
              return {tags,changed:true};
            }));
          }else if(body.kind==="tags"){
            await requireService(pool,["musicMetadata"]);
            const version=typeof body.version==="string"?body.version:"";if(!/^[0-9a-f-]{36}$/i.test(version))fail(400,"Invalid version.");
            const tags:Record<string,string>={};const raw=body.tags;
            if(!raw||typeof raw!=="object"||Array.isArray(raw))fail(400,"Invalid tags.");
            for(const key of ["title","artist","album","genre","year","track","disc","replaygain_track_gain"]){const value=(raw as Record<string,unknown>)[key];if(typeof value==="string")tags[key]=value.slice(0,250);}
            const artwork=(raw as Record<string,unknown>).artwork_id;
            if(typeof artwork==="string"){if(artwork){if(!/^[0-9a-f-]{36}$/i.test(artwork))fail(400,"Invalid artwork.");const images=await searchFileMedia(pool,user.id,[artwork]);if(!images.get(artwork)?.image_preview)fail(404,"Artwork unavailable.");}tags.artwork_id=artwork;}
            await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);const prior=await db.query("SELECT tags FROM music_track_metadata WHERE owner_id=$1 AND file_id=$2 AND version_id=$3",[user.id,id,version]);const previous=prior.rows[0]?.tags??{};if(prior.rowCount&&Object.keys(previous).length===Object.keys(tags).length&&Object.entries(tags).every(([key,value])=>previous[key]===value))return;await enforceConfiguredAccess(db,user.id,"music.metadataEdit");
            if(typeof artwork==="string"&&previous.artwork_id!==artwork)await enforceConfiguredAccess(db,user.id,"music.artwork");
            if((tags.track!==undefined&&previous.track!==tags.track)||(tags.disc!==undefined&&previous.disc!==tags.disc))await enforceConfiguredAccess(db,user.id,"music.numbering");
            const result=await db.query("INSERT INTO music_track_metadata(owner_id,file_id,version_id,tags) SELECT $1,$2,$3,$4::jsonb WHERE EXISTS(SELECT 1 FROM file_versions WHERE owner_id=$1 AND file_id=$2 AND id=$3) ON CONFLICT(owner_id,file_id,version_id) DO UPDATE SET tags=excluded.tags",[user.id,id,version,JSON.stringify(tags)]);if(!result.rowCount)fail(404,"Version unavailable.");});
          }else fail(400,"Invalid music operation.");
        }
        return respond({ok:true});
      }
      if(action==="drive/photo-library-details"){
        const user=await sessionUser(pool,sessionHash);
        const id=typeof body.id==="string"?body.id:"";if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))fail(400,"Invalid media ID.");
        const media=await searchFileMedia(pool,user.id,[id]);const file=media.get(id);if(!file||!(file.image_preview||file.video_playable))fail(404,"Media unavailable.");
        if(body.kind==="view"){await pool.query("INSERT INTO photo_library_details(owner_id,file_id,viewed_at) VALUES($1,$2,now()) ON CONFLICT(owner_id,file_id) DO UPDATE SET viewed_at=now()",[user.id,id]);}
        else if(body.kind==="tags"){if(!Array.isArray(body.tags)||body.tags.length>20||body.tags.some((t:unknown)=>typeof t!=="string"||t.length>100))fail(400,"Invalid tags.");await pool.query("INSERT INTO photo_library_details(owner_id,file_id,tags) VALUES($1,$2,$3::jsonb) ON CONFLICT(owner_id,file_id) DO UPDATE SET tags=excluded.tags",[user.id,id,JSON.stringify(body.tags)]);}
        else fail(400,"Invalid operation.");
        return respond({ok:true});
      }
      if(action==="drive/album-collaboration"){const user=await sessionUser(pool,sessionHash);await rateLimit("album-collaboration",user.id,60,900);return respond(await transaction(async db=>changeAlbumCollaboration(db,user.id,body)));}
      if(action==="appearance"&&req.method==="POST"){const user=await sessionUser(pool,sessionHash);const theme=String(body.theme),density=String(body.density);if(!["light","dark","system","contrast"].includes(theme)||!["compact","comfortable","spacious"].includes(density))fail(400,"Invalid appearance preferences.");await pool.query("INSERT INTO account_appearance(owner_id,preferences) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO UPDATE SET preferences=excluded.preferences",[user.id,JSON.stringify({theme,density})]);return respond({ok:true});}
      if(action==="drive/hide-photo"){const user=await sessionUser(pool,sessionHash);if(req.method!=="POST"||req.headers.origin!==origin)fail(403,"Same-origin request required.");await rateLimit("photo-privacy",user.id,60,60);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return setPhotoHidden(db,user.id,body);}));}
      if(action==="drive/record-redaction"){const user=await sessionUser(pool,sessionHash);if(req.method!=="POST"||req.headers.origin!==origin)fail(403,"Same-origin request required.");return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return recordPhotoRedaction(db,user.id,body.id);}));}
      if(action==="drive/album-access"){const user=await sessionUser(pool,sessionHash);if(req.method!=="POST"||req.headers.origin!==origin)fail(403,"Same-origin request required.");await rateLimit("album-access",user.id,20,300);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return createAlbumAccess(db,user.id,typeof body.owner==="string"?folderId(body.owner,"owner"):user.id,body.id,typeof body.password==="string"?body.password:"");}));}
            if(action==="drive/album-password"){const user=await sessionUser(pool,sessionHash);if(req.method!=="POST"||req.headers.origin!==origin)fail(403,"Same-origin request required.");await rateLimit("album-password",user.id,30,300);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);return setAlbumPassword(db,user.id,body);}));}
      if(action==="drive/save-photo-preferences"){const user=await sessionUser(pool,sessionHash);if(!storage)fail(404,"File storage is unavailable.");return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return savePhotoPreferences(db,user.id,body);}));}
      if (["drive/smart-album","drive/organise-album","drive/set-album-cover","drive/create-album","drive/rename-album","drive/delete-album","drive/add-album-items","drive/remove-album-items"].includes(action)) {
        const user=await sessionUser(pool,sessionHash); if(!storage) fail(404,"File storage is unavailable.");
        return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);await sessionUser(db,sessionHash);return changeAlbum(db,user.id,action.slice(6),body);}));
      }
      if(action==="drive/playlist-collaboration"){const user=await sessionUser(pool,sessionHash);return respond(await transaction(async db=>{await sessionUser(db,sessionHash);await db.query("SELECT set_config(\'zunko.playlist_collaboration\',\'on\',true)");return collaboration(db,user.id,body);}));}
      if (["drive/create-playlist", "drive/add-playlist-file", "drive/remove-playlist-file", "drive/delete-playlist", "drive/rename-playlist", "drive/reorder-playlist","drive/duplicate-playlist","drive/merge-playlist","drive/export-playlist","drive/configure-playlist","drive/import-playlist","drive/playlist-folder","drive/playlist-restore","drive/playlist-bulk","drive/playlist-track-batch","drive/playlist-add-group","drive/playlist-playback-settings","drive/playlist-generate-collections","drive/preview-playlist-import","drive/playlist-backup","drive/playlist-audius","drive/playlist-backup-restore","drive/playlist-mixed-order"].includes(action)) {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const result = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return changePlaylist(db, user.id, action.slice("drive/".length), body);
        });
        return respond(result);
      }
      if (action === "drive/star-file") {
        if (!storage) fail(404, "File storage is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        const id = folderId(body.id, "file");
        if (typeof body.starred !== "boolean") fail(400, "Choose a valid star status.");
        const {rows} = await pool.query<{starred: boolean}>(
          "UPDATE files SET starred = $3 WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM file_versions v WHERE v.owner_id = files.owner_id AND v.file_id = files.id) RETURNING starred",
          [user.id, id, body.starred]);
        if (!rows.length) fail(404, "File not found.");
        return respond(rows[0]);
      }
      if (action === "drive/search") {
        const user = await sessionUser(pool, sessionHash);
        if (body.page !== undefined && typeof body.page !== "number") fail(400, "Choose a valid page.");
        const query = new URLSearchParams({q: field(body, "q"), page: String(body.page ?? 1)});
        for (const key of ["type", "scope", "folder", "days", "recent", "starred"]) {
          if (typeof body[key] === "string") query.set(key, body[key]);
        }
        const {hits, hasMore} = await searchDrive(pool, user.id, query, Boolean(storage));
        const flags = await searchFileMedia(pool, user.id, hits.filter(hit => hit.kind === "file").map(hit => hit.id));
        return respond({hits: hits.map(hit => ({...hit, ...flags.get(hit.id)})), hasMore});
      }
      if (action === "drive/restore-version") {
        if (!storage) fail(404, "File storage is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        await rateLimit("drive-restore-version", user.id, 120, 900);
        const version = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return restoreVersion(db, user.id, body);
        });
        return respond(version);
      }
      if (action === "drive/shared-details") {
        const value = field(body, "token");
        if (!tokenPattern.test(value)) fail(404, "This share link is invalid or has expired.");
        await rateLimit("shared-file-details", req.socket.remoteAddress ?? "unknown", 60, 900);
        return respond(await sharedFileDetails(pool, value));
      }
      if (action === "drive/shared-download") {
        if (!storage) fail(404, "File sharing is unavailable.");
        const value = field(body, "token");
        if (!tokenPattern.test(value)) fail(404, "This share link is invalid or has expired.");
        return respond({url: await downloadSharedFile(pool, storage, value, typeof body.password === "string" ? body.password.slice(0,128) : "")});
      }
      if (action === "backup/read-alerts") {
        const user = await sessionUser(pool, sessionHash);
        await rateLimit("backup-alerts", user.id, 30, 900);
        return respond(await markBackupAlertsRead(pool, user.id));
      }
      if (["backup/create", "backup/restore", "backup/remove", "backup/retention", "backup/recovery-restore"].includes(action)) {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "Backup storage is unavailable.");
        if (action === "backup/retention" && body.days !== null && body.confirm !== true) fail(400, "Confirm backup retention.");
        if (action === "backup/remove" && body.confirm !== true) fail(400, "Confirm backup removal.");
        await rateLimit("backup-write", user.id, 60, 900);
        return respond(await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          if (action === "backup/recovery-restore") return restoreSnapshot(db, user.id, body);
          if (action === "backup/create") return createBackups(db, user.id, body.ids);
          if (action === "backup/restore") return restoreBackup(db, user.id, body.id, body.requestId);
          if (action === "backup/retention") return setBackupRetention(db, user.id, body);
          return removeBackup(db, user.id, body.id);
        }));
      }
      if (action === "transfer/list" || action === "transfer/create" || action === "transfer/revoke") {
        if (!storage) fail(404, "File transfers are unavailable.");
        const user = await sessionUser(pool, sessionHash);
        if (action === "transfer/list") {
          if (body.page !== undefined && typeof body.page !== "number") fail(400, "Choose a valid page.");
          const links=await listSharedLinks(pool, user.id, new URLSearchParams({page: String(body.page ?? 1)}), key, origin, true);
          const usage=await pool.query("SELECT COALESCE(used,0)::text AS used FROM central_feature_usage WHERE owner_id=$1 AND feature_key='transfer.bytes' AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date",[user.id]);
          const policy=await configuredAccess(pool,user.id,"transfer.bytes");
          return respond({...links,allowance:{used_bytes:usage.rows[0]?.used??"0",limit_bytes:policy.limit,allowed:policy.allowed,period:"month"}});
        }
        if (action === "transfer/revoke") {
          return respond(await transaction(async db => {
            await sessionUser(db, sessionHash);
            return revokeTransfer(db, user.id, body.id);
          }));
        }
        const email = field(body, "email").trim().toLowerCase();
        if ((body.email !== undefined && typeof body.email !== "string") || (email && !validEmail(email))) {
          fail(400, "Enter a valid recipient email address.");
        }
        await rateLimit("transfer-create", user.id, 40, 3600);
        if (email) {
          await rateLimit("transfer-email-sender", user.id, 10, 3600);
          await rateLimit("transfer-email-recipient", email, 5, 3600);
        }
        const link = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return changeSharing(db, user.id, body.id, true, key, body, true);
        });
        if (!link) fail(500, "Could not create the transfer.");
        const url = `${origin}/share#${link.value}`;
        let delivery = "link";
        if (email) {
          try {
            await sendLink(email, "transfer", url);
            delivery = "sent";
          } catch (error) {
            console.warn("OneDock transfer email could not be sent.", error instanceof MailDeliveryError ? error.reason : "delivery_error");
            delivery = "failed";
          }
        }
        return respond({id: link.id, url, expiresAt: link.expiresAt, delivery});
      }
      if (action === "drive/shared-links") {
        if (!storage) fail(404, "File sharing is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        if (body.page !== undefined && typeof body.page !== "number") fail(400, "Choose a valid page.");
        return respond(await listSharedLinks(pool, user.id, new URLSearchParams({page: String(body.page ?? 1)}), key, origin));
      }
      if (action === "drive/share" || action === "drive/revoke-share") {
        if (!storage) fail(404, "File sharing is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        await rateLimit("drive-share", user.id, 120, 900);
        const link = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return changeSharing(db, user.id, body.id, action === "drive/share", key, body);
        });
        return respond(link
          ? {url: `${origin}/share#${link.value}`, expiresAt: link.expiresAt}
          : {ok: true});
      }
      if(action==="drive/restore-photo-folder"){const user=await sessionUser(pool,sessionHash);return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);return restorePhotoFolder(db,user.id,body.id);}));}
      if(action==="drive/photo-folder-details"){const user=await sessionUser(pool,sessionHash);const id=folderId(body.id),colour=String(body.colour),thumb=body.thumbnailId==null?null:folderId(body.thumbnailId);if(!["blue","green","orange","red","grey"].includes(colour))fail(400,"Invalid colour.");if(thumb){const media=await searchFileMedia(pool,user.id,[thumb]);if(!media.get(thumb)?.image_preview)fail(404,"Thumbnail unavailable.");}const result=await pool.query("INSERT INTO photo_folder_details(owner_id,folder_id,colour,thumbnail_id) SELECT owner_id,id,$3,$4 FROM folders WHERE owner_id=$1 AND id=$2 ON CONFLICT(owner_id,folder_id) DO UPDATE SET colour=excluded.colour,thumbnail_id=excluded.thumbnail_id",[user.id,id,colour,thumb]);if(!result.rowCount)fail(404,"Folder unavailable.");return respond({ok:true});}
      if(action==="drive/copy-photos"||action==="drive/copy-files"){const user=await sessionUser(pool,sessionHash);return respond(await transaction(async db=>{await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[user.id]);return action==="drive/copy-photos"?copyPhotoFiles(db,user.id,body):copyDriveFiles(db,user.id,body);}));}
      if (action === "drive/delete-folder") {
        const user = await sessionUser(pool, sessionHash);
        const result = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return trashFolder(db, user.id, body.id, body.confirmed === true);
        });
        return respond({ok: true, ...result});
      }
      if (action === "drive/create" || action === "drive/rename" || action === "drive/move-folder") {
        const user = await sessionUser(pool, sessionHash);
        const folder = await transaction(async db => {
          // Serialize folder writes within one account to keep sibling names unique.
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          const operation = action === "drive/move-folder" ? "move" : action === "drive/create" ? "create" : "rename";
          return changeFolder(db, user.id, operation, body);
        });
        res.statusCode = action === "drive/create" ? 201 : 200;
        return respond({folder});
      }
      if (action === "drive/trash-files" || action === "drive/restore-files" || action === "drive/move-files") {
        if (!storage) fail(404, "File storage is unavailable.");
        const user = await sessionUser(pool, sessionHash);
        const result = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          if (action === "drive/move-files") return moveFiles(db, user.id, body);
          return manageFiles(db, user.id, body.ids, action === "drive/trash-files");
        });
        return respond(result);
      }
      const fileAction = action.slice("drive/".length);
      if (action.startsWith("drive/") &&
          (fileAction === "rename-file" || fileAction === "trash-file" || fileAction === "restore-file" || fileAction === "move-file")) {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const file = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return manageFile(db, user.id, fileAction, body);
        });
        return respond({file});
      }
      const address = req.socket.remoteAddress ?? "unknown";
      if (["register", "forgot", "login"].includes(action)) {
        const signingIn = action === "login";
        const email = (signingIn ? field(body, "identifier") || field(body, "email") : field(body, "email")).trim().toLowerCase();
        if (!validEmail(email) && !(signingIn && usernamePattern.test(email))) {
          fail(400, signingIn ? "Enter your email address or username." : "Enter a valid email address.");
        }
        await rateLimit(action + "-address", address, signingIn ? 100 : 50, 900);
        await rateLimit(action + "-account", email, signingIn ? 10 : 4, 900);
        if (signingIn) {
          const value = await login(body, email);
          if (!value) return respond({twoFactorRequired: true});
          const previous = sessionHash;
          if (previous) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [previous]);
          res.setHeader("Set-Cookie", cookie(value, sessionAge));
        } else {
          try {
            await requestLink(email, action === "register" ? "verify" : "reset", body.next, action === "register" ? field(body,"name") : undefined, action === "register" ? field(body,"referralCode") : undefined);
          } catch (error) {
            if (!(error instanceof MailDeliveryError)) throw error;
            console.error("OneDock account mail delivery failed.", {
              purpose: action === "register" ? "verify" : "reset",
              reason: error.reason,
              status: error.status,
            });
          }
        }
        return respond({ok: true});
      }

      if (action === "verify" || action === "reset") {
        await rateLimit(action, address, 50, 900);
        await redeem(body, action);
        return respond({ok: true});
      }

      if (action === "drive/restore-photo-trash" || action === "drive/empty-photo-trash") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        const empty = action === "drive/empty-photo-trash";
        if (empty && body.confirm !== true) fail(400, "Confirm permanent deletion.");
        const id = empty || body.all === true ? null : folderId(body.id, "photo");
        const count = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          return empty ? purgePhotoTrash(db, user.id) : restorePhotoTrash(db, user.id, id);
        });
        return respond({count});
      }
      if (action === "drive/settings" || action === "drive/empty-trash") {
        const user = await sessionUser(pool, sessionHash);
        if (!storage) fail(404, "File storage is unavailable.");
        if (action === "drive/empty-trash" && body.confirm !== true) fail(400, "Confirm permanent deletion.");
        const days = body.trashRetentionDays;
        if (action === "drive/settings" && days !== null && days !== 7 && days !== 30 && days !== 90) {
          fail(400, "Choose a supported Trash retention period.");
        }
        const result = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
          await sessionUser(db, sessionHash);
          if (action === "drive/empty-trash") return {count: await purgeTrash(db, user.id, null)};
          await db.query(`
            INSERT INTO user_profiles (user_id, trash_retention_days) VALUES ($1, $2)
            ON CONFLICT (user_id) DO UPDATE SET trash_retention_days = EXCLUDED.trash_retention_days`,
          [user.id, days]);
          return {trashRetentionDays: days};
        });
        return respond(result);
      }

      if (action === "update-profile") {
        return respond({user: await updateProfile(sessionHash, body)});
      }
      if (action === "change-password" || action === "request-email-change") {
        await changeCredentials(action, sessionHash, body);
        return respond({ok: true});
      }
      if (action === "change-email") {
        await rateLimit(action, address, 50, 900);
        await confirmEmailChange(body, sessionHash);
        return respond({ok: true});
      }

      if (action === "logout") {
        await pool.query("DELETE FROM sessions WHERE token_hash = $1", [sessionHash]);
        res.setHeader("Set-Cookie", cookie("", 0));
        return respond({ok: true});
      }

      if (action === "totp/start" || action === "totp/confirm" || action === "totp/disable") {
        const account = await sessionUser(pool, sessionHash);
        await rateLimit("totp-settings", account.id, 12, 900);
        if (!await checkPassword(password(body), account.password_hash)) fail(401, "Password is incorrect.");
        const result = await transaction(async db => {
          await db.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [account.id]);
          const user = await sessionUser(db, sessionHash);
          if (user.password_hash !== account.password_hash) fail(401, "Sign in again to continue.");
          if (action === "totp/start") {
            if (user.totp_secret) fail(409, "Two-factor authentication is already enabled.");
            const secret = makeTotpSecret();
            await db.query("UPDATE users SET pending_totp_secret = $1 WHERE id = $2",
              [sealSecret(secret.bytes, key, user.id), user.id]);
            return {manualKey: secret.manualKey};
          }
          if (action === "totp/confirm") {
            if (!user.pending_totp_secret || user.totp_secret) fail(409, "Start authenticator setup first.");
            const step = useCode(user, user.pending_totp_secret, field(body, "code"));
            await db.query(`
              UPDATE users SET totp_secret = pending_totp_secret, pending_totp_secret = NULL, last_totp_step = $1
              WHERE id = $2`, [step, user.id]);
            await db.query("DELETE FROM sessions WHERE owner_id = $1 AND token_hash <> $2", [user.id, sessionHash]);
          } else {
            if(user.admin_require_totp)fail(403,"An authenticator is required for this account.");
            if (!user.totp_secret) fail(409, "Two-factor authentication is already off.");
            useCode(user, user.totp_secret, field(body, "code"));
            await db.query("UPDATE users SET totp_secret = NULL, last_totp_step = -1 WHERE id = $1", [user.id]);
          }
          return {ok: true};
        });
        return respond(result);
      }
      fail(404, "Account endpoint not found.");
    } catch (error) {
      if (action === "drive/upload" && !req.complete) {
        res.setHeader("Connection", "close");
      }
      if (error instanceof AccountError || error instanceof DriveError) {
        res.statusCode = error.status;
        return respond({error: error.message});
      }
      const diagnostic = error instanceof Error
        ? {name: error.name, code: "code" in error && typeof error.code === "string" ? error.code : undefined,
          message: error.message.slice(0, 500), stack: error.stack?.split("\n").slice(0, 6).join("\n")}
        : {name: typeof error, message: String(error).slice(0, 500)};
      console.error("OneDock account request failed.", JSON.stringify({
        method: req.method, action, diagnostic,
      }));
      captureException(error,{source:"account-api",action});
      if (onError) onError(error);
      res.statusCode = 500;
      return respond({error: "The account service is temporarily unavailable."});
    }
  };
}

export class MailDeliveryError extends Error {
  readonly reason: string;
  readonly status: number | undefined;

  constructor(reason: string, status?: number) {
    super("Account email delivery failed.");
    this.reason = reason;
    this.status = status;
  }
}

import {brandedEmail, brandedWelcomeEmail, brandedSignInvitationEmail, oneDockSender, recipientHash} from "./email.ts";
import pg from "pg";
import {required, storageConfig} from "../../packages/config/index.ts";
import {S3Storage} from "../../packages/storage/index.ts";
import {MailDeliveryError} from "./accounts.ts";
import type {AccountOptions} from "./accounts.ts";

async function resendFailure(response: Response) {
  const body = await response.json().catch(() => null);
  const code = typeof body?.name === "string" ? body.name : "";
  const detail = typeof body?.message === "string" ? body.message : "";
  if (/only send testing emails|resend\.dev.*test/i.test(detail)) return "test_sender_restriction";
  if (/domain.*not verified|verify (a|your) domain/i.test(detail)) return "sender_domain_unverified";
  if (/invalid.*from|from.*valid email/i.test(detail)) return "invalid_sender";
  if (/api key.*(invalid|not active)|missing api key/i.test(detail) || response.status === 401) return "invalid_api_key";
  if (code === "restricted_api_key" || code === "invalid_permission" || code === "suspended_api_key") return code;
  if (response.status === 429) return "rate_limit_or_quota";
  return response.status >= 500 ? "provider_unavailable" : "provider_rejected";
}

export function accountConfig(env = process.env): AccountOptions | undefined {
  if (env.ACCOUNTS_ENABLED !== "true") return undefined;
  const url = new URL(required(env, "APP_URL"));
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (loopback && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("APP_URL must be an HTTPS origin or a local HTTP origin.");
  }
  const secret = required(env, "ACCOUNT_ENCRYPTION_KEY");
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw new Error("ACCOUNT_ENCRYPTION_KEY must contain 64 hex characters.");
  const apiKey = required(env, "RESEND_API_KEY");
  const from = oneDockSender(required(env, "ACCOUNT_EMAIL_FROM"));
  const key = Buffer.from(secret, "hex");
  const pool = new pg.Pool({connectionString: required(env, "DATABASE_URL"), connectionTimeoutMillis: 5000, statement_timeout: 8000, query_timeout: 10000, idleTimeoutMillis: 30000, max: 10});
  return {
    origin: url.origin,
    storage: env.DRIVE_FILES_ENABLED === "true" ? new S3Storage(storageConfig(env)) : undefined,
    studentVerificationStorage: env.STUDENT_VERIFICATION_R2_ENDPOINT?.trim() && env.STUDENT_VERIFICATION_R2_BUCKET_NAME?.trim() && env.STUDENT_VERIFICATION_R2_ACCESS_KEY_ID?.trim() && env.STUDENT_VERIFICATION_R2_SECRET_ACCESS_KEY?.trim()
      ? new S3Storage({
          endpoint: new URL(required(env, "STUDENT_VERIFICATION_R2_ENDPOINT")).href,
          bucket: required(env, "STUDENT_VERIFICATION_R2_BUCKET_NAME"),
          accessKeyId: required(env, "STUDENT_VERIFICATION_R2_ACCESS_KEY_ID"),
          secretAccessKey: required(env, "STUDENT_VERIFICATION_R2_SECRET_ACCESS_KEY"),
          region: "auto",
        }) : undefined,
    key, pool,
    async sendLink(email, purpose, link) {
      const subject = purpose === "verify" ? "Verify your OneDock email"
        : purpose === "reset" ? "Reset your OneDock password"
        : purpose === "transfer" ? "A file was sent to you with OneDock Transfer" : purpose === "deletion-cancel" ? "Your OneDock account deletion request" : "Confirm your new OneDock email";
      if (purpose === "transfer") {
        const blocked = await pool.query("SELECT 1 FROM email_unsubscriptions WHERE recipient_hash=$1", [recipientHash(email)]);
        if (blocked.rowCount) throw new MailDeliveryError("delivery_unavailable");
      }
      const action = {verify:"Verify email", reset:"Reset password", "change-email":"Confirm new email", "deletion-cancel":"Cancel account deletion", transfer:"Download file"}[purpose];
      const message = purpose === "transfer" ? "Use this time-limited link to download the file. Ask the sender separately for any required password." : purpose === "deletion-cancel" ? "Your account is suspended and scheduled for permanent deletion after 30 days. Use this secure link before the grace period ends if you want to cancel deletion and restore access."
        : (purpose === "reset" ? "Your password reset link expires in 30 minutes. " : "") +
          "If you didn’t request this, you can ignore this email.";
      let response: Response;
      try {
        response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {"Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json"},
          body: JSON.stringify({
            from,
            ...brandedEmail(url.origin, key, email, subject, message, action, link),
          }),
          signal: AbortSignal.timeout(8000),
        });
      } catch (error) {
        throw new MailDeliveryError(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network_error");
      }
      if (!response.ok) throw new MailDeliveryError(await resendFailure(response), response.status);
      await response.body?.cancel().catch(() => {});
      console.info("OneDock account mail accepted by provider.", {purpose});
    },
    async sendOfficeInvitation(email,inviter,title,role,link,expiresAt) {
      const safe=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
      const subject="You have been invited to a OneDock Office document";
      const html=`<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033"><h1>Document shared with you</h1><p>${safe(inviter)} invited you to access <strong>${safe(title)}</strong> as <strong>${safe(role)}</strong>.</p><p><a href="${safe(link)}" style="display:inline-block;background:#1674d1;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none">Accept invitation</a></p><p>This secure link expires ${safe(expiresAt)}. Sign in or create a OneDock account using this invited email address to accept.</p><p>If you were not expecting this invitation, you can ignore this email.</p><p>OneDock · Your World. Stored.</p></div>`;
      let response:Response;
      try {
        response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({from,to:[email],subject,html,text:`${inviter} invited you to ${title} as ${role}. Accept: ${link}. Link expires ${expiresAt}.`}),signal:AbortSignal.timeout(8000)});
      } catch(error) {
        throw new MailDeliveryError(error instanceof Error&&error.name==="TimeoutError"?"timeout":"network_error");
      }
      if(!response.ok)throw new MailDeliveryError(await resendFailure(response),response.status);
      await response.body?.cancel().catch(()=>{});
      console.info("OneDock Office invitation accepted by email provider.");
    },
    async sendSignInvitation(email,name,title,message,link,expiresAt) {
      let response:Response;
      try {
        response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},body:JSON.stringify({from,...brandedSignInvitationEmail(url.origin,email,name,title,message,link,expiresAt)}),signal:AbortSignal.timeout(8000)});
      } catch(error) { throw new MailDeliveryError(error instanceof Error&&error.name==="TimeoutError"?"timeout":"network_error"); }
      if(!response.ok)throw new MailDeliveryError(await resendFailure(response),response.status);
      await response.body?.cancel().catch(()=>{});
      console.info("OneDock Sign invitation accepted by email provider.");
    },
    async sendWelcome(email, name, username) {
      let response: Response;
      try {
        response = await fetch("https://api.resend.com/emails", {
          method:"POST",
          headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},
          body:JSON.stringify({from,...brandedWelcomeEmail(url.origin,email,name,username)}),
          signal:AbortSignal.timeout(8000),
        });
      } catch { throw new MailDeliveryError("network_error"); }
      if(!response.ok) throw new MailDeliveryError(await resendFailure(response),response.status);
      await response.body?.cancel().catch(()=>{});
      console.info("OneDock welcome email accepted by provider.");
    },
  };
}

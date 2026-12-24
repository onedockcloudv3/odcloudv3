import {createHash, createHmac, timingSafeEqual} from "node:crypto";
import type {IncomingMessage, ServerResponse} from "node:http";
import type {Pool} from "pg";

const scope = "Account security emails are essential service messages. Optional marketing preferences do not affect security notifications.";

/** Force the sender display name to the current OneDock brand while preserving the verified mailbox. */
export function oneDockSender(configured:string) {
  const match=/<\s*([^<>]+?)\s*>/.exec(configured.trim());
  const address=(match?.[1]??configured).trim();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address))throw new Error("ACCOUNT_EMAIL_FROM must contain a valid verified email address.");
  return "OneDock <"+address+">";
}


export function recipientHash(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function signature(key: Buffer, hash: string) {
  return createHmac("sha256", key).update("zunko:unsubscribe:v1:" + hash).digest("hex");
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function shell(origin: string, preheader: string, content: string) {
  const site = escapeHtml(origin);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
  <body style="margin:0;padding:0;background:#f3f6fb;color:#172033;font-family:Arial,Helvetica,sans-serif">
    <div style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f6fb"><tr><td align="center" style="padding:28px 12px">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5eaf1;border-radius:16px;overflow:hidden">
        <tr><td style="padding:25px 32px;border-bottom:1px solid #edf0f5">
          <a href="${site}/" style="text-decoration:none"><img src="${site}/onedock-logo.svg" width="148" alt="OneDock" style="display:block;width:148px;height:auto;border:0"></a>
          <div style="margin-top:8px;color:#64748b;font-size:12px;letter-spacing:.5px">YOUR WORLD. STORED.</div>
        </td></tr>
        <tr><td style="padding:30px 32px 26px">${content}</td></tr>
        <tr><td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e8edf4;color:#64748b;font-size:12px;line-height:1.7">
          <strong style="color:#334155">OneDock</strong> · Your World. Stored.<br>
          <a href="${site}/" style="color:#245db5;text-decoration:none">onedock.cloud</a> &nbsp;·&nbsp;
          <a href="${site}/terms" style="color:#245db5;text-decoration:none">Terms</a> &nbsp;·&nbsp;
          <a href="${site}/privacy" style="color:#245db5;text-decoration:none">Privacy</a>
          <p style="margin:10px 0 0">${scope}</p>
        </td></tr>
      </table>
      <div style="padding:14px 8px;color:#94a3b8;font-size:11px">© OneDock. All rights reserved.</div>
    </td></tr></table>
  </body></html>`;
}

function button(label: string, link: string) {
  return `<p style="margin:26px 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#f3a51b;color:#172033;padding:13px 22px;border-radius:8px;font-size:15px;font-weight:bold;text-decoration:none">${escapeHtml(label)}</a></p>`;
}

export function brandedEmail(origin: string, key: Buffer, email: string, subject: string,
  message: string, action: string, link: string) {
  const hash = recipientHash(email);
  const unsubscribe = origin + "/unsubscribe?token=" + hash + "." + signature(key, hash);
  const isReset = /reset/i.test(subject);
  const heading = isReset ? "Reset your password" : /verify/i.test(subject) ? "Verify your email address" :
    /confirm/i.test(subject) ? "Confirm your email address" : subject;
  const content = `<p style="margin:0 0 8px;color:#b77912;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">ACCOUNT SECURITY</p>
    <h1 style="margin:0 0 14px;color:#172033;font-size:26px;line-height:1.25">${escapeHtml(heading)}</h1>
    <p style="margin:0;color:#475569;font-size:15px;line-height:1.7">${escapeHtml(message)}</p>
    ${button(action,link)}
    <div style="padding:14px 16px;background:#f8fafc;border:1px solid #e8edf4;border-radius:10px;color:#64748b;font-size:13px;line-height:1.6">
      If the button doesn’t work, copy and paste this link into your browser:<br>
      <a href="${escapeHtml(link)}" style="color:#245db5;word-break:break-all">${escapeHtml(link)}</a>
    </div>
    <p style="margin:18px 0 0;color:#64748b;font-size:13px;line-height:1.6">If you didn’t request this, you can safely ignore this email. For your protection, never share this link with anyone.</p>
    <p style="margin:18px 0 0;color:#94a3b8;font-size:12px">To stop optional OneDock emails, <a href="${escapeHtml(unsubscribe)}" style="color:#64748b">Unsubscribe</a>.</p>`;
  const html = shell(origin, message, content);
  const text = [heading, message, action + ": " + link,
    "If you didn’t request this, you can safely ignore this email.",
    "Unsubscribe: " + unsubscribe,
    "OneDock — Your World. Stored.", origin].join("\n\n");
  return {to:[email], subject, html, text, headers:{"List-Unsubscribe":"<" + unsubscribe + ">"}};
}

export function brandedWelcomeEmail(origin: string, email: string, name: string, username: string) {
  const displayName = name.trim() || "there";
  const accountUsername = username.trim() || "your-username";
  const subject = "Welcome to OneDock — Your World. Stored.";
  const features: [string,string][] = [
    ["Drive","Store, organise, preview, search and share your files."],
    ["OneDock Office","Create documents, spreadsheets, presentations, PDFs, forms and notes."],
    ["Photos & Music","Keep your photo library, playlists and music together."],
    ["Vault","Keep private files and saved secrets in an encrypted space."],
    ["Transfer","Send files with secure, time-limited sharing links."],
    ["Backup & Sync","Protect your files and keep devices in sync."],
    ["Family & Business","Tools to organise work and share services."]
  ];
  const rows = features.map(([title,description]) =>
    `<tr><td style="padding:12px 14px;border:1px solid #e8edf4;border-radius:8px;background:#ffffff">
      <strong style="color:#172033;font-size:14px">${escapeHtml(title)}</strong><br>
      <span style="color:#64748b;font-size:13px;line-height:1.6">${escapeHtml(description)}</span>
    </td></tr><tr><td style="height:8px;font-size:0;line-height:0">&nbsp;</td></tr>`
  ).join("");
  const home = origin + "/home";
  const plans = origin + "/storage";
  const content = `<p style="margin:0 0 8px;color:#b77912;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">WELCOME EMAIL</p>
    <h1 style="margin:0 0 12px;color:#172033;font-size:28px;line-height:1.25">Welcome to OneDock, ${escapeHtml(displayName)}!</h1>
    <p style="margin:0;color:#475569;font-size:15px;line-height:1.7">Your account is ready. OneDock brings your files, photos, documents and everyday digital tools together in one place.</p>
    <h2 style="margin:24px 0 10px;color:#172033;font-size:18px">Your account</h2>
    <div style="padding:16px;background:#f8fafc;border:1px solid #e8edf4;border-radius:10px;color:#475569;font-size:14px;line-height:1.9">
      Username: <strong style="color:#172033">${escapeHtml(accountUsername)}</strong><br>
      Email: <a href="mailto:${escapeHtml(email)}" style="color:#245db5;text-decoration:none">${escapeHtml(email)}</a><br>
      Password: <span style="color:#64748b">Hidden for your security — never included in emails.</span>
    </div>
    <div style="margin:20px 0;padding:18px;background:#fff8e8;border:1px solid #f4dfae;border-radius:10px">
      <strong style="font-size:20px;color:#172033">20 GB free cloud storage</strong>
      <p style="margin:5px 0 0;color:#64748b;font-size:14px;line-height:1.6">Your free allowance is ready to use. No subscription required.</p>
    </div>
    <h2 style="margin:25px 0 12px;color:#172033;font-size:19px">Explore your OneDock workspace</h2>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows}</table>
    ${button("Open my OneDock",home)}
    <p style="margin:0;color:#475569;font-size:14px;line-height:1.7">Need more room? Compare storage plans and upgrade whenever you’re ready.</p>
    <p style="margin:12px 0 0"><a href="${escapeHtml(plans)}" style="color:#245db5;font-size:14px;font-weight:bold;text-decoration:none">View plans and upgrade →</a></p>`;
  const html = shell(origin, "Welcome to OneDock. Your account is ready with 20 GB free cloud storage.", content);
  const text = [
    "Welcome to OneDock, " + displayName + "!",
    "Your account is ready. OneDock brings your files, photos, documents and everyday digital tools together in one place.",
    "Your account",
    "Username: " + accountUsername,
    "Email: " + email,
    "Password: Hidden for your security — never included in emails.",
    "20 GB free cloud storage",
    "Your free allowance is ready to use. No subscription required.",
    "Explore your OneDock workspace",
    ...features.map(([title,description])=>title + "\\n" + description),
    "Open my OneDock: " + home,
    "Need more room? Compare storage plans and upgrade whenever you’re ready.",
    "View plans and upgrade: " + plans,
    "OneDock · Your World. Stored.",
    "Terms: " + origin + "/terms",
    "Privacy: " + origin + "/privacy"
  ].join("\n\n");
  return {to:[email],subject,html,text};
}

export async function unsubscribePage(req: IncomingMessage, res: ServerResponse, search: string,
  pool: Pick<Pool,"query">, key: Buffer) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  const page = (status: number, heading: string, body: string) => {
    res.statusCode = status;
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${heading} | OneDock</title><main style="max-width:480px;margin:8vh auto;padding:20px;font:16px/1.55 system-ui;color:#172033">
      <a href="/"><img width="144" src="/onedock-logo.svg" alt="OneDock"></a><h1>${heading}</h1>${body}
      <p><a href="/">Visit OneDock</a> · <a href="/terms">Terms of Service</a></p></main></html>`);
  };
  const token = new URLSearchParams(search).get("token") || "";
  const parts = /^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(token);
  if (!parts || !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(key, parts[1])))) {
    return page(400, "Invalid unsubscribe link", "Please use the link in your latest OneDock email.");
  }
  if (req.method === "GET") return page(200, "Unsubscribe from optional emails?",
    `<p>${scope}</p><form method="post"><button style="background:#f3a51b;color:#172033;border:0;padding:14px 20px;border-radius:8px;font:inherit;font-weight:bold">Unsubscribe</button></form>`);
  if (req.method !== "POST") return page(405, "Unsupported request", "");
  try {
    await pool.query("INSERT INTO email_unsubscriptions(recipient_hash) VALUES ($1) ON CONFLICT DO NOTHING", [parts[1]]);
    page(200, "You’re unsubscribed", "You’ll no longer receive optional OneDock emails.");
  } catch {
    page(503, "Couldn’t save your preference", "Please reopen the link and try again.");
  }
}


export function brandedSignInvitationEmail(origin:string,email:string,name:string,title:string,message:string,link:string,expiresAt:string|null){
  const safeName=escapeHtml(name.trim()||"there"),safeTitle=escapeHtml(title),safeMessage=escapeHtml(message.trim());
  const expiry=expiresAt?new Date(expiresAt).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"})+" UTC":"No expiry date has been set.";
  const subject="Signature requested: "+title;
  const content=`<p style="margin:0 0 8px;color:#b77912;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">ONEDOCK SIGN · SIGNATURE REQUEST</p>
    <h1 style="margin:0 0 14px;color:#172033;font-size:26px;line-height:1.25">A document needs your signature</h1>
    <p style="margin:0;color:#475569;font-size:15px;line-height:1.7">Hello ${safeName},</p>
    <p style="margin:12px 0;color:#475569;font-size:15px;line-height:1.7">You have been invited to review and sign the following document using OneDock Sign.</p>
    <div style="padding:16px;background:#f8fafc;border:1px solid #e8edf4;border-radius:10px">
      <strong style="display:block;color:#172033;font-size:16px">${safeTitle}</strong>
      ${safeMessage?'<p style="margin:10px 0 0;color:#475569;font-size:14px;line-height:1.6;white-space:pre-wrap">'+safeMessage+'</p>':""}
      <p style="margin:12px 0 0;color:#64748b;font-size:12px">Signing deadline: ${escapeHtml(expiry)}</p>
    </div>
    ${button("Review and sign document",link)}
    <div style="padding:14px 16px;background:#f8fafc;border:1px solid #e8edf4;border-radius:10px;color:#64748b;font-size:13px;line-height:1.6">
      If the button doesn’t work, copy and paste this link into your browser:<br>
      <a href="${escapeHtml(link)}" style="color:#245db5;word-break:break-all">${escapeHtml(link)}</a>
    </div>
    <p style="margin:18px 0 0;color:#64748b;font-size:13px;line-height:1.6">This is a secure, personal invitation. Do not forward the link or share it with anyone. If you weren’t expecting this request, contact the sender before taking action.</p>`;
  const html=shell(origin,"A document titled "+title+" is waiting for your review and signature.",content);
  const text=["A document needs your signature","Hello "+(name.trim()||"there")+",","You have been invited to review and sign: "+title,message.trim(),"Signing deadline: "+expiry,"Review and sign: "+link,"This is a personal invitation. Do not forward the link or share it with anyone.","OneDock — Your World. Stored.",origin].filter(Boolean).join("\\n\\n");
  return {to:[email],subject,html,text};
}

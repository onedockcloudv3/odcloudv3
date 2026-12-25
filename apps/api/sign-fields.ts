import {PDFDocument, StandardFonts, rgb} from "pdf-lib";
import type {Pool, PoolClient} from "pg";
import type {IncomingMessage, ServerResponse} from "node:http";
import {DriveError} from "./drive.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, message: string): never {
  throw new DriveError(status, message);
}

export type SignField = {
  id?: string;
  page: number;
  field_type: "signature" | "initials" | "date" | "text" | "checkbox";
  x: number;
  y: number;
  width: number;
  height: number;
  required?: boolean;
  recipient_id?: string | null;
  value?: string | null;
};

function validateField(f: unknown): SignField {
  if (!f || typeof f !== "object") fail(400, "Invalid field.");
  const o = f as Record<string, unknown>;
  const page = Number(o.page);
  const type = String(o.field_type || o.type || "");
  const x = Number(o.x), y = Number(o.y), w = Number(o.width), h = Number(o.height);
  if (!Number.isInteger(page) || page < 1 || page > 200) fail(400, "Invalid page.");
  if (!["signature", "initials", "date", "text", "checkbox"].includes(type)) fail(400, "Invalid field type.");
  if (![x, y, w, h].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || w <= 0 || h <= 0) fail(400, "Invalid field bounds.");
  return {
    id: typeof o.id === "string" && uuid.test(o.id) ? o.id : undefined,
    page,
    field_type: type as SignField["field_type"],
    x, y, width: w, height: h,
    required: o.required !== false,
    recipient_id: typeof o.recipient_id === "string" && uuid.test(o.recipient_id) ? o.recipient_id : null,
    value: typeof o.value === "string" ? o.value.slice(0, 500) : null,
  };
}

export async function listSignFields(db: Pool | PoolClient, owner: string, envelopeId: string) {
  if (!uuid.test(envelopeId)) fail(400, "Invalid envelope.");
  const {rows} = await db.query(
    `SELECT id, page, field_type, x, y, width, height, required, recipient_id, value
     FROM sign_fields WHERE owner_id=$1 AND envelope_id=$2 ORDER BY page, created_at`,
    [owner, envelopeId],
  );
  return rows;
}

export async function saveSignFields(db: PoolClient, owner: string, envelopeId: string, fields: unknown[]) {
  if (!uuid.test(envelopeId)) fail(400, "Invalid envelope.");
  const {rows: [env]} = await db.query(
    "SELECT id FROM sign_envelopes WHERE owner_id=$1 AND id=$2 AND status IN ('draft','prepared') FOR UPDATE",
    [owner, envelopeId],
  );
  if (!env) fail(409, "Fields can only be edited on draft or prepared requests.");
  const valid = fields.map(validateField);
  await db.query("DELETE FROM sign_fields WHERE owner_id=$1 AND envelope_id=$2", [owner, envelopeId]);
  for (const f of valid) {
    await db.query(
      `INSERT INTO sign_fields(owner_id, envelope_id, recipient_id, page, field_type, x, y, width, height, required, value)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [owner, envelopeId, f.recipient_id, f.page, f.field_type, f.x, f.y, f.width, f.height, f.required ?? true, f.value],
    );
  }
  return {ok: true, count: valid.length};
}

/** Stamp fields onto a PDF. Coordinates are normalized 0-1 from bottom-left. */
export async function stampSignFields(
  pdfBytes: Uint8Array,
  fields: SignField[],
  values: Record<string, string> = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(pdfBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  for (const f of fields) {
    const page = pages[f.page - 1];
    if (!page) continue;
    const {width, height} = page.getSize();
    const px = f.x * width;
    const py = (1 - f.y - f.height) * height; // convert from top-origin to PDF bottom-origin
    const pw = f.width * width;
    const ph = f.height * height;
    const label = values[f.id || ""] || f.value || (f.field_type === "signature" ? "Signed" : f.field_type === "date" ? new Date().toLocaleDateString() : f.field_type);
    page.drawRectangle({x: px, y: py, width: pw, height: ph, borderWidth: 0.5, borderColor: rgb(0.2, 0.4, 0.8), opacity: 0.15});
    page.drawText(String(label).slice(0, 40), {x: px + 2, y: py + Math.max(2, ph / 2 - 4), size: Math.min(10, ph * 0.6), font, color: rgb(0.1, 0.2, 0.4)});
  }
  return await pdf.save();
}

/** Mark expired envelopes and return candidates that need a reminder. */
export async function processSignExpiryAndReminders(pool: Pool, sendReminder?: (to: string, envelopeTitle: string, link: string) => Promise<void>) {
  // Expire overdue envelopes
  const {rows: expired} = await pool.query(
    `UPDATE sign_envelopes SET status='expired', updated_at=now()
     WHERE expires_at IS NOT NULL AND expires_at <= now()
       AND status IN ('sent','viewed','partially_signed')
     RETURNING id, owner_id, title`,
  );
  for (const e of expired) {
    await pool.query(
      "INSERT INTO sign_reminders(owner_id, envelope_id, kind, metadata) VALUES($1,$2,'expiry',$3::jsonb)",
      [e.owner_id, e.id, JSON.stringify({title: e.title})],
    );
  }

  // Reminder candidates: enabled, not yet reminded in last 24h, expiry within 3 days, still outstanding
  if (!sendReminder) return {expired: expired.length, reminded: 0};
  const {rows: candidates} = await pool.query(
    `SELECT e.id, e.owner_id, e.title, e.expires_at, r.id AS recipient_id, r.email, r.name
     FROM sign_envelopes e
     JOIN sign_recipients r ON r.envelope_id=e.id AND r.owner_id=e.owner_id
     WHERE e.reminders_enabled=true
       AND e.status IN ('sent','viewed','partially_signed')
       AND e.expires_at IS NOT NULL
       AND e.expires_at > now()
       AND e.expires_at < now() + interval '3 days'
       AND (e.last_reminder_at IS NULL OR e.last_reminder_at < now() - interval '24 hours')
       AND r.status NOT IN ('signed','declined','skipped')
       AND r.role <> 'cc'
     LIMIT 50`,
  );
  let reminded = 0;
  const seen = new Set<string>();
  for (const c of candidates) {
    try {
      await sendReminder(c.email, c.title, "/sign-recipient");
      await pool.query(
        "INSERT INTO sign_reminders(owner_id, envelope_id, recipient_id, kind, metadata) VALUES($1,$2,$3,'reminder',$4::jsonb)",
        [c.owner_id, c.id, c.recipient_id, JSON.stringify({email: c.email})],
      );
      if (!seen.has(c.id)) {
        await pool.query("UPDATE sign_envelopes SET last_reminder_at=now() WHERE id=$1", [c.id]);
        seen.add(c.id);
      }
      reminded++;
    } catch { /* swallow individual failures */ }
  }
  return {expired: expired.length, reminded};
}

export async function handleSignFieldRequest(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  pool: Pool,
  owner: string,
): Promise<boolean> {
  const fieldMatch = path.match(/^\/api\/sign\/envelopes\/([0-9a-f-]{36})\/fields$/i);
  if (!fieldMatch) return false;
  const envelopeId = fieldMatch[1];
  if (req.method === "GET") {
    const fields = await listSignFields(pool, owner, envelopeId);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({fields}));
    return true;
  }
  if (req.method === "PUT" || req.method === "POST") {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    let body: any;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail(400, "Invalid JSON."); }
    const fields = Array.isArray(body.fields) ? body.fields : [];
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const result = await saveSignFields(db, owner, envelopeId, fields);
      await db.query("COMMIT");
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(result));
    } catch (e) {
      await db.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { db.release(); }
    return true;
  }
  return false;
}

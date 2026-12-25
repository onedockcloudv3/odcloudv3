import type {Pool, PoolClient} from "pg";
import {DriveError} from "./drive.ts";

export type NotificationKind = "mention" | "share" | "sign" | "sync" | "announcement" | "system";

export async function listNotifications(pool: Pool, userId: string, limit = 50) {
  const items: Array<{
    id: string;
    kind: NotificationKind;
    title: string;
    body: string | null;
    link: string | null;
    created_at: string;
    read_at: string | null;
  }> = [];

  // 1. Office mentions
  const mentions = await pool.query(
    `SELECT n.comment_id::text AS id, 'mention' AS kind,
            'Mention in ' || COALESCE(d.title, 'a document') AS title,
            c.body AS body,
            '/office/' || d.kind || '?id=' || d.id AS link,
            c.created_at,
            n.read_at
     FROM office_comment_mentions n
     JOIN office_comments c ON c.id = n.comment_id
     JOIN office_documents d ON d.id = c.document_id
     WHERE n.user_id = $1 AND d.deleted_at IS NULL
     ORDER BY c.created_at DESC LIMIT 20`,
    [userId],
  );
  items.push(...mentions.rows);

  // 2. Recent shares (office documents shared with the user)
  const shares = await pool.query(
    `SELECT m.document_id::text AS id, 'share' AS kind,
            'Document shared with you' AS title,
            d.title AS body,
            '/office/' || d.kind || '?id=' || d.id AS link,
            m.created_at,
            NULL::timestamptz AS read_at
     FROM office_members m
     JOIN office_documents d ON d.id = m.document_id
     WHERE m.user_id = $1 AND d.deleted_at IS NULL
       AND m.created_at > now() - interval '14 days'
     ORDER BY m.created_at DESC LIMIT 15`,
    [userId],
  );
  items.push(...shares.rows);

  // 3. Sign events for envelopes the user owns or is a recipient of
  const signEvents = await pool.query(
    `SELECT e.id::text, 'sign' AS kind,
            'Signature request: ' || e.title AS title,
            CASE e.status
              WHEN 'completed' THEN 'All parties have signed'
              WHEN 'partially_signed' THEN 'Partially signed'
              WHEN 'viewed' THEN 'Viewed by a recipient'
              ELSE e.status
            END AS body,
            '/sign' AS link,
            e.updated_at AS created_at,
            NULL::timestamptz AS read_at
     FROM sign_envelopes e
     WHERE e.owner_id = $1
       AND e.status IN ('sent','viewed','partially_signed','completed')
       AND e.updated_at > now() - interval '14 days'
     ORDER BY e.updated_at DESC LIMIT 15`,
    [userId],
  );
  items.push(...signEvents.rows);

  // 4. Persisted user_notifications (system / sync / custom)
  const stored = await pool.query(
    `SELECT id::text, kind, title, body, link, created_at, read_at
     FROM user_notifications
     WHERE user_id = $1
     ORDER BY created_at DESC LIMIT 20`,
    [userId],
  );
  items.push(...stored.rows);

  // Sort combined list
  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return {notifications: items.slice(0, limit)};
}

export async function markNotificationRead(pool: Pool, userId: string, id: string, kind: string) {
  if (kind === "mention") {
    await pool.query(
      "UPDATE office_comment_mentions SET read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND comment_id = $2::uuid",
      [userId, id],
    );
  } else if (kind === "system" || kind === "sync" || kind === "announcement") {
    await pool.query(
      "UPDATE user_notifications SET read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND id = $2::uuid",
      [userId, id],
    );
  }
  // Shares and Sign events are derived; mark-read is best-effort via user_notifications if needed.
  return {ok: true};
}

export async function createNotification(
  db: Pool | PoolClient,
  userId: string,
  kind: NotificationKind,
  title: string,
  body?: string,
  link?: string,
  sourceId?: string,
) {
  await db.query(
    `INSERT INTO user_notifications(user_id, kind, title, body, link, source_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, kind, title, body ?? null, link ?? null, sourceId ?? null],
  );
}

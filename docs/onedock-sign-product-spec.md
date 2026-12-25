# OneDock Sign — product and implementation specification

## Product
OneDock Sign is the OneDock electronic-signature application. It uses the existing OneDock account/session model, shared navigation/page framework, theme tokens, PostgreSQL database and private object storage. It does not introduce a separate identity system or expose storage credentials to browsers.

## Implementation status (December 2025)

**Core product is substantially complete.** The following are implemented and operational:

- Full envelope lifecycle: draft → prepare → send → view → partially_signed → completed / cancelled / expired
- Up to 100 recipients with roles (signer, approver, witness, CC) and parallel or sequential signing order
- Private PDF upload (25 MB / 100-page limits) with SHA-256 integrity, or selection from OneDock Drive
- Secure recipient invitations via one-time high-entropy tokens (stored as hashes), HttpOnly session cookies, rate limiting
- Recipient portal (`/sign-recipient`) with PDF preview, typed or drawn signature, explicit consent, and download of completed documents
- Append-only HMAC-chained audit log with verification endpoint
- Completion certificate generation (PDF) with envelope details, parties, timestamps and audit summary
- Templates (create, edit, delete, use)
- Drive folder/file browser for source PDFs
- Subscription gating (Sign add-on with 3-day trial)
- Sender UI at `/sign` with overview metrics, request list, templates, audit trail, create/review/send flow

### Field placement
- Migration `2004.sql` creates the `sign_fields` table (normalized 0–1 coordinates for signature, initials, date, text and checkbox fields).
- `apps/api/sign-fields.ts` provides list/save endpoints and `stampSignFields` (pdf-lib) so fields can be burned into the PDF at signing time instead of only appending a signature page.
- Interactive placement UI is available from the request review flow (page selector + click-to-place overlay with live normalized coordinates).

### Reminders and expiry
- Envelopes already store `expires_at`. Migration `2005.sql` adds `reminders_enabled`, `last_reminder_at` and a `sign_reminders` delivery log.
- `processSignExpiryAndReminders` marks overdue envelopes as expired and returns (or sends) reminder candidates for outstanding signers whose deadline is within 3 days (rate-limited to once per 24 h).

## Remaining work for full production readiness

1. **Full visual PDF overlay** — wire the placer to a rendered PDF page (pdf.js) for pixel-perfect placement; currently uses a relative page canvas.
2. **Scheduled job** — call `processSignExpiryAndReminders` from a cron or worker and supply the existing email sender.
3. **Stronger identity verification** — optional OTP or third-party provider.
4. **Team / workspace roles** — reuse business/family groups for shared templates.
5. **Automated tests** — ownership isolation, token replay, concurrent completion, audit chain, field stamping.
6. **Independent security review** before marketing as production-ready.

## Security model (current)

- Owner isolation on every query
- Recipient tokens: 256-bit random, SHA-256 hashed, single-use consumption on authentication
- Short-lived (1 h) HttpOnly/SameSite=Strict recipient sessions
- Private storage only; short-lived signed access where needed
- Audit events sequenced and chained with domain-separated HMAC-SHA-256
- Explicit consent required before signature submission
- Rate limiting on authentication attempts

See the API implementation in `apps/api/sign.ts` and `apps/api/sign-fields.ts`, web UI in `apps/web/sign.html` + `sign.js`, and recipient portal in `sign-recipient.html` + `sign-recipient.js`.

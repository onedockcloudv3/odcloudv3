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

### Field placement (newly added)
Migration `2004.sql` introduces the `sign_fields` table for normalized (0–1) signature, initials, date, text and checkbox fields with page, position, dimensions and recipient assignment. Backend support for placing and stamping these fields onto the source PDF (instead of only appending a signature page) is the next incremental step.

## Remaining work for full production readiness

1. **Interactive field placement UI** — visual overlay on PDF preview to position fields; stamp them with pdf-lib during signing.
2. **Automatic reminders** — scheduled job using existing email infrastructure, with quiet hours, stop conditions and delivery history.
3. **Stronger identity verification** — optional OTP or third-party provider, recording method/result without excess PII.
4. **Team / workspace roles** — reuse existing business/family group model for shared templates and delegated sending.
5. **Automated tests** — ownership isolation, token replay, concurrent completion, audit chain, Drive isolation, field stamping.
6. **Independent security review** before marketing as production-ready.

## Security model (current)

- Owner isolation on every query
- Recipient tokens: 256-bit random, SHA-256 hashed, single-use consumption on authentication
- Short-lived (1 h) HttpOnly/SameSite=Strict recipient sessions
- Private storage only; short-lived signed access where needed
- Audit events sequenced and chained with domain-separated HMAC-SHA-256
- Explicit consent required before signature submission
- Rate limiting on authentication attempts

See the API implementation in `apps/api/sign.ts`, web UI in `apps/web/sign.html` + `sign.js`, and recipient portal in `sign-recipient.html` + `sign-recipient.js`.

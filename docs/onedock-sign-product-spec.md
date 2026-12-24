# OneDock Sign — product and implementation specification

## Product
OneDock Sign is the OneDock electronic-signature application. It must use the existing OneDock account/session model, shared navigation/page framework, theme tokens, PostgreSQL database and private object storage. It must not introduce a separate identity system or expose storage credentials to browsers.

## Core workflows
1. Upload or select a PDF from OneDock Drive.
2. Create a signature envelope with title, message, expiry, sender and one or more recipients.
3. Add signature, initials, date, text and checkbox fields to document pages.
4. Define recipient order: parallel or sequential; support signer, approver, witness and CC roles.
5. Send a secure, expiring recipient link. Recipients can review and sign without creating a OneDock account, subject to configurable identity verification.
6. Record each state transition and recipient event in an append-only audit log.
7. On completion, generate a flattened final PDF, completion certificate and SHA-256 hashes; store outputs privately in OneDock Drive.
8. Send status notifications and reminders; allow sender cancellation, expiry and resend with rate limits.

## Required data model
- sign_envelopes: owner, title, status, source document reference, expiry, message, timestamps.
- sign_recipients: envelope, name, email, role, signing order, secure token hash, status, viewed/signed timestamps.
- sign_fields: envelope, recipient, page, field type, normalized position and dimensions, required flag, value.
- sign_events: envelope, actor/recipient, event type, timestamp, IP, user agent, metadata; append-only.
- sign_templates: owner or system scope, title, category, source document and field definitions.
- sign_reminders: envelope, recipient, scheduled time, sent time and delivery status.
- sign_artifacts: envelope, original/final/certificate object references, SHA-256 and content metadata.

## Security requirements
- Enforce owner/account isolation on every query and storage operation.
- Store recipient bearer tokens only as cryptographic hashes; use high-entropy random tokens, expiry, revocation and one-time completion controls.
- Never place raw tokens, signature images or document contents in application logs.
- Validate MIME type and file signature, size limits, PDF page count and parser safety.
- Use private storage and short-lived signed URLs; malware scanning and safe PDF processing before production launch.
- Protect state changes against replay, duplicate submission and concurrent signing.
- Append-only audit events; restrict administrative mutation and preserve event integrity with chained hashes or equivalent tamper evidence.
- Require explicit consent and display signing intent before signature submission.
- Add retention, deletion, legal hold and privacy export handling.

## Legal and product safeguards
Electronic-signature validity depends on jurisdiction, transaction type, consent, identity evidence and record retention. Support UK eIDAS / UK Electronic Communications Act considerations and EU eIDAS workflows, but do not market qualified electronic signatures or claim universal legal enforceability without the required trust-service integrations and legal review.

## Release gates
- Backend API and PostgreSQL migrations with account-level authorization.
- PDF field placement and final document generation.
- Email delivery, reminders, bounce handling and rate limiting.
- Recipient signing portal and audit certificate.
- Automated tests for ownership isolation, token expiry/replay, signing order, concurrent completion, reminder schedules, tamper detection, document validation and account deletion.
- Independent security review before production availability.

## Requested workflow capabilities — included in product scope

All ten capabilities below are first-class OneDock Sign requirements, not optional future add-ons:

1. **Bulk signing:** one envelope can be distributed to a large recipient set, with per-recipient completion state, independent reminders and exportable recipient results. Define configurable batch limits and protect against accidental mass sends.
2. **Signing order:** support parallel, sequential and grouped signing stages. A later stage cannot sign until the required earlier stage has completed. Allow sender-defined routing and clearly show each participant's place in the workflow.
3. **Witness signatures:** model witnesses as a distinct recipient role, support witness-required fields and capture the witness attestation separately from the principal signer's acceptance. Do not imply a witness makes a document legally valid in every jurisdiction.
4. **Identity verification:** configurable email verification and one-time passcodes, with optional stronger identity checks through a vetted provider. Record the verification method and result without retaining unnecessary identity data.
5. **Document expiry:** configurable expiry date/time and timezone; automatically close expired envelopes, invalidate recipient links, notify participants and record the expiry event.
6. **Automatic reminders:** configurable reminder cadence, maximum attempts, quiet hours and stop conditions. Stop reminders after signing, decline, cancellation, expiry or bounce; retain delivery outcomes.
7. **Completion certificate:** generate a downloadable certificate linked to the final document hash, envelope ID, parties, roles, verification method, signing timestamps and audit event summary. Preserve the certificate and final PDF together.
8. **OneDock Drive integration:** browse/select eligible files from the user's Drive, create a protected working copy for signing, then save the completed PDF and certificate to a chosen Drive folder. Enforce account ownership and normal Drive quotas/permissions.
9. **Reusable templates:** system and user/team templates with versioning, categories, default recipients/roles, field placements, optional clauses and controlled sharing. Template changes must not silently alter already-created envelopes.
10. **Team management:** business workspaces, invitations, roles (owner, admin, sender, reviewer and auditor), shared templates, team-level activity reporting, delegated sending and revocation. Enforce workspace boundaries and least privilege on every operation.

### Workflow state and event requirements
Model envelope states (draft, prepared, sent, viewed, partially_signed, completed, declined, cancelled, expired, delivery_failed) and recipient states independently. Every meaningful transition must be validated server-side and appended to the audit log. Bulk operations must create traceable child recipient records rather than collapsing multiple signers into one event.

### Acceptance criteria for these capabilities
- Automated tests cover bulk recipient isolation, signing order enforcement, witness role permissions, verification expiry/replay, timezone-aware expiry, reminder stop conditions, certificate hash consistency, Drive cross-account isolation, template version immutability and team role authorization.
- No capability may be presented as operational in production until its backend, persistence, notifications and security tests are complete.

## Secure engine foundation — implementation notes

The first backend increment is tracked in PR #487. It introduces migration 1000 and the authenticated API under `/api/sign`.

### Implemented API surface

- `GET /api/sign/envelopes` — list only the signed-in account's envelopes.
- `POST /api/sign/envelopes` — create a draft with up to 100 recipients, role and signing order, expiry and message.
- `PUT /api/sign/envelopes/:id/document` — upload a private PDF source document (25 MB and 100-page limits), parse it and record its SHA-256.
- `GET /api/sign/envelopes/:id` — read the envelope and its recipients within the owning account.
- `POST /api/sign/envelopes/:id/prepare` — validate the draft has a source document and recipients, then lock it into prepared state.
- `GET /api/sign/envelopes/:id/audit` — return audit events and verify the event hash chain.
- `POST /api/sign/envelopes/:id/cancel` — cancel a non-terminal envelope and revoke recipient credentials/sessions.
- Recipient credential authentication and short-lived HttpOnly recipient-session primitives are implemented. Invitation delivery and dispatch are not yet enabled.

### Data and security controls

Migration 969 creates account-owned envelope/recipient records, recipient sessions and sequenced audit events. Recipient bearer credentials are 256-bit random values; only SHA-256 hashes are stored. A successful recipient authentication consumes the invitation credential and creates a separate short-lived session. Recipient sessions use a separate random secret, HttpOnly, SameSite=Strict cookies and a one-hour maximum lifetime, bounded by the invitation expiry. Authentication attempts are rate-limited by source IP hash.

The source PDF is accepted only as `application/pdf`, checked for its PDF header, parsed by pdf-lib, limited by byte size and page count, stored under an account-scoped private object key, and recorded with a SHA-256 digest. No public storage URL is returned.

Audit events are inserted in the same database transaction as the state change, sequenced per envelope, and chained using a keyed HMAC-SHA-256 over the previous event hash and canonical event fields. The audit key is domain-separated from the account encryption key. Rotating the root encryption key requires a versioned audit-key migration procedure before rotation. The API exposes verification results. Database triggers reject updates and direct deletion while permitting parent-account/envelope cascades for account deletion, including either cascade ordering.

### Not yet enabled

No endpoint dispatches invitations yet. The recipient authentication endpoints therefore cannot be used until a trusted dispatch service issues and delivers the one-time invitation link. Signature capture, field placement, identity verification provider integration, PDF finalisation, completion certificates, reminder scheduling, Drive save-back, and team roles remain subsequent milestones. The current UI's send controls must remain disabled.

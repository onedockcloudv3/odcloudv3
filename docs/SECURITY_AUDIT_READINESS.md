# OneDock security and audit readiness

**Prepared:** 30 December 2026  
**Status:** Internal readiness notes. This is not an independent security audit, penetration-test report, certification, or guarantee of security.

## Scope and evidence

This checklist covers the OneDock application repository, production deployment configuration visible through the Render integration, and selected production database metadata. It does not include a full source-code review, a live penetration test, a review of secret values, or an independent assessment.

| Area | Evidence reviewed | Current assessment |
|---|---|---|
| Authentication and authorization | Account API, companion authentication, entitlement and shared-access modules | Source contains authenticated API paths and feature/plan authorization helpers. Route-by-route enforcement still requires a complete test inventory. |
| Premium entitlements | `entitlements.ts`, `shared-access.ts`, `feature-matrix.ts`, plan publishing and entitlement tests | Server-side entitlement and configurable feature-policy mechanisms exist. Verify every premium operation is gated server-side, not only hidden in the UI. |
| Stripe billing | Billing source, live recurring prices, production plan catalogue | The central bundle catalogue matches its active Stripe prices for the plans reviewed. Homepage 100 GB display was inconsistent with the $2.99 Drive price; the homepage has been updated to $2.99 and a $1.50 first month. Confirm the change after deployment. |
| Referrals | `referrals.ts` and production referral tables | Code grants 10 GiB to both parties after the invitee verifies and uploads, once per attribution, with a five-successful-referral cap. No production referral records were present during this review, so end-to-end allocation was not empirically verified. |
| Antivirus | Render private ClamAV service and GitHub tree | Not ready for production testing: the private service is user-suspended, its latest deployment failed, and the referenced Dockerfile path was not found in the inspected main branch. No service environment variables were listed. |
| Connect cryptography | `SECURITY_AUDIT.md` | Existing notes correctly disclose the lack of forward secrecy and the absence of an independent cryptographic review. Do not market the current design as forward-secret or independently audited. |

## Premium access controls

The application defines a central list of feature keys and supports free, limited, premium and disabled access policies. Policies can be stored as feature flags, account-level overrides can deny or allow access, and monthly plan-feature rows can set tier-specific limits. Usage enforcement uses a database counter and rejects requests when a configured allowance is exhausted.

Release checks:
- Enumerate every Premium-only UI action and its API route.
- Confirm the API route calls the appropriate entitlement or configured-access check before performing the operation.
- Test free, eligible Premium, expired, cancelled, past-due, trial, and manually overridden accounts.
- Test direct API calls that bypass the UI.
- Verify usage limits at the boundary and under concurrent requests.
- Ensure failed authorization does not create partial writes or consume quota.

## Billing and pricing controls

The backend validates configured Stripe Price objects against expected currency, amount, recurring interval and active status before checkout for Drive and student offers. Central bundle plan publishing also validates both monthly and annual Stripe prices against the database catalogue.

Operational controls:
- Keep price IDs in environment configuration; never accept a client-supplied amount as authoritative.
- Review all public price displays against the live Stripe Price and server-side catalogue before publishing.
- Keep test-mode and live-mode price inventories separate.
- Record a dated price reconciliation with Price ID, product, currency, amount, interval, website location and deployment commit.
- Never change an existing live recurring Price in place; create and validate a replacement Price, then update configuration through the approved release process.

## Referral reward controls

Current documented rule in code: 10 GiB for the referrer and 10 GiB for the invited account after the invited account has a verified email and at least one stored object. The successful-referral limit is five per referrer. Reward grants are idempotent by attribution and account, and the code locks account rows before checking the cap.

Before treating this as production-verified:
- Exercise self-referral, invalid code, duplicate attribution, unverified invitee, no-upload invitee and upload qualification.
- Test simultaneous qualifying referrals against the five-reward cap.
- Verify exactly two 10 GiB grants per successful attribution and no grants for pending/limit-reached attributions.
- Reconcile referral grant rows against quota bonus bytes and retain an audit trail.

## Antivirus release gate

Do not enable customer-file scanning or claim antivirus protection is active until all of the following are complete:
1. Restore the missing ClamAV Docker build context and confirm the exact Dockerfile exists on the deployed branch.
2. Resume the private Render service only after the image builds successfully and the service health check is defined.
3. Configure the API-to-scanner private endpoint, authentication, timeout, maximum file size, queue/back-pressure and fail-closed behaviour.
4. Confirm uploaded customer files are not sent to a public scanning service or retained beyond the documented retention window.
5. Test clean files, the EICAR test file, malformed input, oversized files, timeouts, scanner unavailability, concurrent scans and duplicate submissions.
6. Verify infected files are quarantined and cannot be previewed, downloaded, shared, synced or restored as clean.
7. Verify scan status is visible to the user and recorded in operational logs without logging file contents or secrets.
8. Complete a production smoke test with non-sensitive test files before enabling the feature flag.

Until these checks pass, scanning must remain disabled and the UI must not imply that uploaded files are actively scanned.

## Evidence to retain for an external audit

- Exact Git commit, deployed Render service IDs, deployment IDs and timestamps.
- Architecture and data-flow diagrams, trust boundaries and data classification.
- Threat model, abuse cases and risk register with owners and due dates.
- Authentication, authorization, session, MFA and account-recovery test results.
- API and database test reports, including IDOR and tenant-isolation tests.
- Dependency inventory, software bill of materials, vulnerability scan results and remediation records.
- Encryption design, key-management lifecycle, backup/restore and deletion evidence.
- Stripe webhook signature, idempotency, entitlement reconciliation and pricing test evidence.
- Antivirus configuration, EICAR results, quarantine tests and outage behaviour.
- Incident-response, breach-notification, backup-recovery and business-continuity exercises.
- Independent penetration-test report and remediation retest evidence.

## Claims and limitations

Do not claim that OneDock is independently audited, penetration-tested, certified, forward-secret, or fully malware-scanned unless the corresponding evidence exists and has been reviewed. Record the tested version, scope, exclusions, findings, remediation and retest status for each assurance claim.

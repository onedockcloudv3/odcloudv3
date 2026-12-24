# OneDock monitoring and alerting standard

## Health signals

- `/health`: process liveness only; do not treat it as proof that PostgreSQL or object storage is available.
- `/ready`: readiness check that queries PostgreSQL.
- Stripe webhook endpoints: monitor non-2xx responses, signature failures, event-processing latency and retry backlog.
- Resend: monitor contact/transactional email provider errors and delivery outcomes.
- Storage: monitor object-store failures, upload completion/abort rates, quota reconciliation and pending deletion backlog.
- Desktop: monitor release workflow failures, signature verification and update/download checksum mismatches.

## Alert policy

Page the operator for sustained `/ready` failures, production 5xx spikes, failed deployments, database connection exhaustion, webhook processing failures, storage write failures, and backup failures. Send lower-severity notifications for elevated latency, quota drift, email provider throttling and approaching storage limits.

## Initial thresholds (tune from measured baseline)

- Availability: alert after 3 consecutive 1-minute failed probes from at least 2 regions.
- API errors: alert when 5xx exceeds 2% for 5 minutes or exceeds 20 requests/minute.
- Latency: alert when p95 exceeds 2 seconds for 10 minutes.
- Webhooks: alert when oldest unprocessed event exceeds 5 minutes or repeated processing failures occur.
- Backup: alert immediately on failed or missed scheduled backup.
- Disk/storage: warn at 80%, critical at 90%.

## Incident record

Every alert should include service, environment, UTC start time, deploy SHA, symptom, dashboard/log links, owner and mitigation. Avoid logging access tokens, passwords, full email contents, file names, signed URLs or personal data.

## External monitoring setup checklist

- [ ] Configure an external HTTPS probe for `/health` and `/ready`.
- [ ] Probe from at least two independent regions.
- [ ] Route critical alerts to an actively monitored email/on-call destination.
- [ ] Configure error tracking with PII and secret scrubbing.
- [ ] Configure Render deploy/failure notifications.
- [ ] Configure managed PostgreSQL backup and capacity alerts.
- [ ] Configure Stripe webhook failure and Resend delivery alerts.
- [ ] Test alert delivery quarterly.

Do not mark monitoring operational until an alert has been deliberately triggered in a safe test environment and its receipt confirmed.

# OneDock disaster recovery runbook

## Scope and objectives

This runbook is the operational procedure template for OneDock production. The following objectives are targets, not measured guarantees, until backup frequency, retention, restore drills and provider capabilities are confirmed:

- **Database RPO target:** 24 hours maximum data loss.
- **Database RTO target:** 4 hours to restore service after an approved recovery decision.
- **File-object RPO/RTO:** determined by the configured object-storage replication, versioning and backup policy; do not assume database backups contain file bytes.

## Roles and authorisation

The incident lead declares the incident, records the timeline and approves recovery. The database operator restores PostgreSQL. The storage operator validates object storage and file integrity. Customer communications are approved by the incident lead. Never paste credentials, customer content or signed URLs into incident tickets.

## Recovery sequence

1. Declare incident severity and stop risky deployments or destructive maintenance.
2. Capture current Render service status, deploy SHA, logs, database status and object-storage status.
3. Preserve the affected database and storage state where possible; do not overwrite the only copy.
4. Provision an isolated recovery database. Restore the selected backup there first.
5. Validate schema migrations, account counts, subscription references, quota consistency and representative file metadata.
6. Verify object availability independently. Database metadata restoration does not restore missing object bytes.
7. Run application smoke tests against the isolated recovery environment.
8. Obtain incident-lead approval before switching production connections or DNS.
9. Monitor error rates, webhook backlog, login, uploads, downloads and billing reconciliation.
10. Record actual RPO/RTO, data gaps, decisions and follow-up actions.

## Required restore drill

Run a non-production restore at least quarterly and after any backup-system change. Record backup identifier, timestamps, database version, migration result, validation queries, restore duration and operator. A drill is not passed until application-level checks and object-storage checks both pass.

## Escalation and communication

If integrity is uncertain, keep affected writes disabled and preserve evidence. Notify customers only with confirmed impact and an estimated next update time. Do not promise recovery until the restored database and object data have been validated.

## Go-live prerequisites

- [ ] Automated backups are enabled and monitored at the database provider.
- [ ] Backup retention and encryption are documented.
- [ ] A separate restore target is available.
- [ ] Object storage backup/versioning policy is documented and tested.
- [ ] A restore drill has passed and actual RPO/RTO are recorded.
- [ ] On-call contacts and escalation routes are current.

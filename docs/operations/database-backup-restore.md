# OneDock database backup and restore standard

## Current deployment

OneDock uses PostgreSQL and applies numbered SQL migrations at API startup. The application repository does not itself prove that provider-level automated backups or point-in-time recovery are enabled. Confirm these settings in the managed database control plane; never infer backup coverage from application deployment success.

## Required production controls

- Enable provider-managed automated backups and point-in-time recovery where supported by the selected database plan.
- Set retention to at least 7 days initially; extend to 30 days where plan and cost permit.
- Restrict backup access to the smallest operational role set and require MFA.
- Ensure provider encryption at rest and TLS in transit.
- Alert on backup failures, retention gaps and storage exhaustion.
- Keep object-storage backup/versioning separate from PostgreSQL backups.

## Restore procedure

1. Open a change/incident record and identify the recovery point in UTC.
2. Create a new isolated PostgreSQL instance from that recovery point. Never restore over production as the first test.
3. Apply no application writes to the recovery instance until integrity checks are complete.
4. Verify `schema_migrations`, run `npm run typecheck` and the application test suite against the isolated instance.
5. Compare user, file, version, storage-object, quota, subscription and webhook-event counts against expected ranges.
6. Reconcile quota counters from authoritative storage objects and verify representative object keys exist in the object store.
7. Run login, upload, download, Trash restore, billing-read and webhook-idempotency smoke tests.
8. Record restore start/end times, missing data, validation evidence and approval.
9. Switch production only after explicit incident-lead approval and a rollback plan.

## Important limitation

A PostgreSQL snapshot does not contain R2/S3 object bytes. A database-only restore can recover metadata while files remain unavailable. Maintain a separately tested object-storage protection strategy and document its retention and recovery point.

## Evidence log template

| Field | Value |
|---|---|
| Backup/recovery-point ID | |
| Source database | |
| Target database | |
| Recovery point UTC | |
| Restore started/finished UTC | |
| Migration/test result | |
| Object-store validation | |
| Actual RPO / RTO | |
| Approved by | |

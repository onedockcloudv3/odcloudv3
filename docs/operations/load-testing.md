# OneDock performance test plan

## Automated smoke/load test

Run `k6 run tests/load/onedock-smoke.js` against a staging environment first. The default target is production but the script is read-only and probes `/health`, `/ready`, `/`, `/help` and `/contact`. Start at 5 virtual users, ramp to 20 and then 50. Stop if error rate exceeds 2%, p95 exceeds 2 seconds, or infrastructure saturation is observed.

## Authenticated file workload

Use dedicated synthetic accounts and synthetic files only. Include 10 MiB, 100 MiB, 500 MiB and the largest supported upload size. Exercise multipart/resumable upload, checksum validation, download, range requests, cancellation, retry, concurrent downloads and quota exhaustion. Test at least 1, 5, 10 and 25 concurrent uploaders. Record throughput, p50/p95/p99 latency, HTTP errors, memory, CPU, database pool wait, object-store errors and quota drift.

Do not run large-file or destructive upload workloads against production without an approved maintenance window, explicit budget and synthetic account. Never use customer content.

## Acceptance criteria

- No cross-account file access or session leakage.
- No missing, duplicated or corrupt bytes; SHA-256 matches source.
- Quota usage reconciles to stored objects after success, cancellation and retry.
- p95 API latency remains within the agreed SLO at expected peak concurrency.
- No unbounded memory growth or database connection exhaustion.
- Failed requests are retryable without duplicate file records or object leaks.

## Results template

| Date / SHA | Environment | VUs | File sizes | p95 | Error rate | Data integrity | Result |
|---|---|---:|---|---:|---:|---|---|

# Chase AI staging isolation

## Current topology

- Production Render API remains attached to `main`.
- The existing `onedock-staging-api` Render service was observed attached to `main` with automatic deploys enabled.
- The Chase implementation is developed on `chase-ai-foundation`.
- Neon project `autumn-wind-18156087` has a separate child branch named `chase-ai-staging` (parent: the existing staging branch). It was created without a compute endpoint; no migrations have been applied to production or the existing staging branch.

## Required Render Dashboard step

The connected Render controls currently expose service inspection, environment-variable updates and deploy triggers, but not a service Git-branch update. Before deploying Chase, open the Render service `onedock-staging-api` and change its connected branch from `main` to `chase-ai-foundation`. Leave the production service on `main`.

Do not merge this pull request until the staging branch has been selected and the staging build has passed. Do not point the production service at this branch.

## Staging environment

Set these values on the staging service only after its branch is changed:

- `CHASE_AI_ENABLED=true`
- `CHASE_TEXT_MODEL` to an OpenAI Responses API model enabled for the project
- `OPENAI_API_KEY` to a server-side secret

The existing `DATABASE_URL` must point to the dedicated Chase staging database branch before migrations run. Do not copy the production connection string into staging.

## Release gates

1. Verify the staging service branch and database URL.
2. Apply migration `954.sql` only to the dedicated staging database.
3. Run `npm ci && npm run typecheck && npm test`.
4. Verify public guest chat, authenticated member isolation, retention and rate limits.
5. Confirm the production service remains on `main` and production database unchanged.

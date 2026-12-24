# OneDock error tracking

OneDock's API supports optional Sentry event delivery without making Sentry availability a startup dependency.

## Configure production

1. Create a Sentry organization and a Node.js project at https://sentry.io/.
2. Copy the project DSN from its SDK setup page.
3. In the Render production service, add:
   - `SENTRY_DSN`: the private project DSN (keep it in Render; never commit it).
   - `SENTRY_ENVIRONMENT`: `production`.
   - `SENTRY_RELEASE`: the deployed Git commit SHA or release identifier.
4. Deploy the application. The startup log should say that Sentry error tracking is enabled.
5. In Sentry, configure an issue alert for new issues and a frequency alert for recurring errors. Add the team's email destination and verify it in Sentry.
6. Trigger a controlled test exception in a non-production environment first. Confirm the event appears in the correct Sentry project and that the alert email arrives.

## What is reported

- Uncaught exceptions and unhandled promise rejections in the API process.
- Unexpected account API exceptions, tagged with the action name.
- Environment and release identifiers when configured.

Expected account errors (for example validation failures, expired sessions and permission denials) are returned as normal API responses and are not sent as exception events.

The reporter intentionally does not attach request bodies, cookies, authorization headers, user emails, file names or uploaded content. Sentry delivery is asynchronous and has a three-second timeout; failure to reach Sentry does not interrupt OneDock requests or startup.

## Browser monitoring

This change instruments the Node.js API only. Browser-side JavaScript monitoring requires a separate Sentry browser project and browser DSN; do not expose the server DSN in frontend code.

## Alert verification

The code integration is not considered operational until a Sentry project exists, the DSN is configured in Render, a test event is received, and a notification is delivered to the configured destination.

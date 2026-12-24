# OneDock Office for Windows

The Windows suite workflow builds unsigned test installers. The `office-v<version>` tag runs the separate production signing and publishing workflow. Configure the protected `office-windows-production` GitHub environment with the approved Authenticode signing identity and a public HTTPS download origin for the release bucket.

| Environment setting | Purpose |
| --- | --- |
| `OFFICE_CSC_LINK`, `OFFICE_CSC_KEY_PASSWORD` secrets | Approved signing certificate and password |
| `OFFICE_SIGNING_PUBLISHER` variable | Certificate publisher name used to validate updates |
| `OFFICE_DOWNLOAD_BASE_URL` variable | Public HTTPS origin for the update feed and installer |
| `OFFICE_RELEASE_BUCKET`, `OFFICE_RELEASE_ENDPOINT` variables | Dedicated release bucket and S3-compatible endpoint |
| `OFFICE_RELEASE_ACCESS_KEY_ID`, `OFFICE_RELEASE_SECRET_ACCESS_KEY` secrets | Credentials scoped to the release bucket |

Set `OFFICE_DOWNLOAD_BASE_URL` on the website service after the signed artifact is published, using the same public location configured in CI. The workflow verifies Authenticode signatures and timestamps before uploading the installer, then publishes the update manifest last. Signed builds check for updates at startup and every six hours and install a verified update on app quit. Unsigned test builds have no update channel.

For offline use, sign in once while connected and enable persistent recovery on a private device. The desktop app can then import local files while offline and save new documents to its local library. It checks for pending edits on reconnect and once a minute while the app is open and no document is being edited.

# OneDock Companion for Chrome

Manifest V3 extension for OneDock.

## Features

- Capture readable page text or selected text from the popup.
- Right-click a page or selected text and choose **Save to OneDock Companion**.
- Keep the latest 30 captures in Chrome extension storage.
- Sign in through OneDock's dedicated authorisation screen using PKCE.
- List Drive folders and upload captures directly without keeping the OneDock website open.
- Show upload progress and disconnect/revoke the extension credential.

## Install locally

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose this folder.
4. Open the extension's **Details** page and copy its ID, or open Companion Settings and copy it there.

## Required API registration

The extension cannot sign in until the API knows its exact Chrome ID. In the OneDock API service environment, set:

```text
CHROME_COMPANION_EXTENSION_ID=<the exact 32-character ID shown by Chrome>
```

Restart/redeploy the API after setting it. Apply database migration `packages/database/2000.sql` through the normal migration process before deploying the Companion API changes.

Until the extension ID is registered and the migration is applied, capture features remain local but Drive sign-in, folder listing and uploads cannot work.

## Sign in and upload

1. Open the Companion popup and select **Sign in to OneDock**.
2. Sign in to your OneDock account in the secure authorisation window if prompted.
3. Review and approve Drive access.
4. Choose a destination folder, capture a page or selection, then upload the latest capture.

Credentials are scoped to Drive folder reading and uploads, expire after 90 days, and can be revoked by disconnecting the extension. The extension never stores your OneDock password.

## Permissions

- `activeTab` and `scripting`: capture page text after a user action.
- `contextMenus`: add right-click capture actions.
- `storage`: store local captures and the scoped credential.
- `tabs`: reopen captured source pages.
- `identity`: run Chrome's interactive authorisation flow.
- Host access is restricted to `https://onedock.cloud/*`.

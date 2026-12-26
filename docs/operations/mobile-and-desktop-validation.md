# OneDock mobile and Windows release validation

## Mobile device matrix

Test the production candidate on current supported iOS Safari and Android Chrome devices, including one smaller-screen device and one tablet. Browser emulation is useful for regression but does not replace physical-device checks.

For each app (Drive, Photos, Music, Videos, Vault, Transfer, Backup & Sync, Office and Account), verify:

- Sign-in, session expiry and sign-out.
- Navigation, nested menus, viewport resizing and keyboard focus.
- Upload from camera roll/files, progress, retry and cancellation.
- Download, preview and playback where supported.
- Large-file behaviour, backgrounding, network interruption and resume.
- Screen reader labels, contrast, touch target size and orientation.

Record device model, OS version, browser version, app route, test account tier, test file sizes, result and screenshot/video evidence. Never use customer files for tests.

## Windows validation

On clean Windows 10/11 x64 virtual machines and at least one physical device, verify:

1. Download checksum matches the release manifest.
2. Authenticode signature is valid and publisher is expected.
3. Installer supports custom path and component selection.
4. Install, launch, sign in, restart and uninstall.
5. Upgrade from the previous supported version preserves account configuration and sync state.
6. Sync handles create/update/rename/move/delete and conflict cases without data loss.
7. Network interruption, sleep/resume and expired credentials recover safely.
8. Backup scheduling, restore to a separate folder and retention behave correctly.
9. Disabled components do not start background services.
10. Installer rollback/failure leaves existing user data intact.

The current product documentation states that Files On-Demand and virtual drive letter behaviour are outside the test build. Do not advertise these as supported until independently implemented and tested.

## Release gate

A release is blocked by data loss, checksum/signature mismatch, account/session leakage, unhandled sync conflicts, broken backup restore or installer upgrade that removes user data. Attach test evidence to the release PR.

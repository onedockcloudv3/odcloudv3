# OneDock — Windows release

OneDock is a proprietary commercial product. The Windows desktop distribution is a single x64 NSIS installer named `OneDock-<version>-x64-Setup.exe`. During setup, customers can choose OneDock File Sync, OneDock Backup and OneDock Drive; OneDock Core is always installed. We do not build or distribute a separate AppX package.

## Local build

On Windows 10/11:

```powershell
cd apps/desktop
npm install
npm run dist:windows
```

The installer is written to `dist/`. Windows installer and portable builds are unsigned. Windows may display its standard unknown-publisher warning; the product name and application branding remain OneDock.

## Release model

- Pushes to `main` run unsigned CI packaging, installation/startup validation and the Windows backup/restore smoke test.
- Main-branch CI does not publish to the website or create customer downloads.
- The installer writes the selected components to `%APPDATA%\\OneDock\\components.ini`; the desktop app starts only the selected background services and hides unselected workspace areas.
- The website download page offers the single installer and explains that component selection happens during setup.
- A version-matched `desktop-v<package-version>` tag or manual workflow dispatch triggers the release pipeline.
- The release pipeline builds the NSIS installer and portable executable, validates both packages and their SHA-256 checksums, then publishes both to the OneDock website and GitHub Release.
- Both packages are intentionally unsigned until trusted code signing is configured.

## Website publication

The release job publishes the unsigned installer and portable executable after package and checksum validation. It uses the existing OneDock Downloads API and its GitHub OIDC release audience. Confirm the API service and endpoint are live before the first tagged release. The API's current Render hostname is retained in the workflow until the production API hostname is migrated.

## First production release checklist

- [ ] A version-matched `desktop-v0.2.15` tag is pushed, or the manual workflow is run.
- [ ] Installer installs and launches on a clean Windows machine.
- [ ] Portable executable launches on a clean Windows machine.
- [ ] Website installer download returns the same SHA-256 as the release job.
- [ ] Website portable download returns the same SHA-256 as the release job.

The Electron application ID `com.digitaloriginstudios.zunko` is retained solely to preserve Windows upgrade compatibility with existing installations. It is not the displayed product name. Windows application title, taskbar identity, installer, shortcuts, executable names, tray menu and notifications use OneDock branding.

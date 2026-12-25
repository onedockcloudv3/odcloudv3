# OneDock Apps for Windows

The Windows build produces a combined x64 installer and standalone installers for Music, Drive, and Office Suite. The combined installer shows a selection screen. Each installed app has its own Start menu shortcut and Windows uninstall entry. In unattended mode the combined installer installs both apps and returns an error if a product setup fails. A product installed earlier in the same run remains installed if a later setup fails.

OneDock Music opens the existing OneDock library in an Electron window. It uses the web account sign-in flow and requires an internet connection. Its desktop session is stored separately from the browser and OneDock Drive.

The **OneDock Apps for Windows** GitHub Actions workflow builds the three packages, embeds them in the combined installer, verifies an unattended install on Windows, and uploads the four executables with checksums. These are unsigned test builds. A production release needs an approved signing identity and signed copies of the child installers and the combined installer.

To add a product, build its x64 installer in the workflow, pass its absolute path to NSIS as a define, and give it a new section in `OneDockApps.nsi` using the `InstallApp` macro. Include its executable in the unattended verification.

OneDock Drive upgrades OneDock Sync in place. The existing app ID and encrypted account configuration are retained for compatibility. Visible app and installer names now use OneDock, while existing local sync data remains in place. Files On-Demand and a virtual drive letter are outside this test build.

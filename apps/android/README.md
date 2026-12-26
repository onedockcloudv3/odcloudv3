# OneDock for Android

This folder contains the Capacitor Android application foundation for OneDock.

## Phase 1 foundation

- Capacitor Android project identity: `cloud.onedock.app`, app name `OneDock`.
- Canonical OneDock logo is converted into Android launcher and splash assets during CI.
- Native splash uses the OneDock dark background (`#101827`).
- Manifest hardens backup and cleartext traffic defaults and declares only the baseline network, camera and notification permissions.
- Main activity uses `singleTask` launch mode for app-link compatibility.
- Capacitor provides native Android back navigation; the native bridge also exports explicit back-button and app foreground/background lifecycle listeners.
- CI builds an installable debug APK and uploads it as a 30-day GitHub Actions artifact.

## Current app behaviour

The first app shell opens the existing OneDock account experience at `https://onedock.cloud/home`. This deliberately reuses the live account, authentication and service APIs rather than creating a second identity or storage backend.

## Native capability layer

`src/native-capabilities.js` provides the integration surface for the OneDock web client:

- Android camera capture for profile images and uploads.
- Device cache file writes for temporary export and transfer workflows.
- Android share sheet integration.
- Network connectivity status.
- Light haptic feedback.
- App-link/deep-link event handling.
- App foreground/background lifecycle events and Android back-button handling.
- Push-notification permission, registration and foreground notification events.
- Securely opening external web pages through the system browser.

These helpers are the native integration layer; the full authenticated Drive, Music, Photos, Videos and Vault workflows are implemented in later phases. They intentionally do not store authentication tokens or secrets. Push tokens must be registered with the OneDock API over HTTPS and associated with the authenticated account server-side. Push delivery requires Firebase/FCM configuration in the Android app and backend; the plugin alone does not enable delivery.

## Build a debug APK

Requirements: Node.js 22+, Java 21 and Android SDK.

From this directory:

```sh
npm install
npm run prepare:assets
npx cap add android
npx capacitor-assets generate --android
node scripts/configure-android.mjs
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. The GitHub Actions workflow performs these steps and uploads the APK as the `OneDock-Android-debug` artifact.

## Security and release requirements

- Platform traffic must remain HTTPS; cleartext HTTP is disabled in the Android manifest.
- Android app backup is disabled to avoid unintentionally copying app-private data.
- Camera is declared as optional hardware; users without a camera can still install the app.
- Notification permission is declared for Android 13+; runtime permission is requested only when notifications are enabled.
- Never bundle API keys, payment secrets or user credentials in the APK.
- Do not persist access tokens in ordinary Preferences or cache storage.
- Verified Android App Links and OAuth callback handling must be configured before relying on password reset or sign-in callbacks.
- Background uploads/downloads, encrypted Vault storage, biometric authentication, offline sync and FCM delivery need dedicated implementation and physical-device testing.
- Debug APKs are for controlled installation/testing, not Google Play publication.

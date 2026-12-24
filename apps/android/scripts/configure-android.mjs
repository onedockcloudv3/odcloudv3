import fs from 'node:fs/promises';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
let manifest = await fs.readFile(manifestPath, 'utf8');

const permissions = ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS'];
for (const permission of permissions) {
  if (!manifest.includes(permission)) {
    manifest = manifest.replace('<application', `    <uses-permission android:name="${permission}" />\n    <application`);
  }
}
if (!manifest.includes('android.hardware.camera')) {
  manifest = manifest.replace('<application', '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application');
}
manifest = manifest.replace(/<application([^>]*)>/, (match, attrs) => {
  let next = attrs;
  if (!next.includes('android:allowBackup=')) next += ' android:allowBackup="false"';
  if (!next.includes('android:usesCleartextTraffic=')) next += ' android:usesCleartextTraffic="false"';
  if (!next.includes('android:icon=')) next += ' android:icon="@mipmap/ic_launcher"';
  if (!next.includes('android:roundIcon=')) next += ' android:roundIcon="@mipmap/ic_launcher_round"';
  return `<application${next}>`;
});
manifest = manifest.replace(/(<activity\b[^>]*android:name="[^"]*MainActivity"[^>]*)(>)/, (match, start, end) =>
  start.includes('android:launchMode=') ? match : `${start} android:launchMode="singleTask"${end}`
);
await fs.writeFile(manifestPath, manifest);

const stringsPath = path.join(androidRoot, 'app/src/main/res/values/strings.xml');
try {
  let strings = await fs.readFile(stringsPath, 'utf8');
  strings = strings.replace(/(<string name="app_name">)[^<]*(<\/string>)/, '$1OneDock$2');
  await fs.writeFile(stringsPath, strings);
} catch {}

const colorsPath = path.join(androidRoot, 'app/src/main/res/values/colors.xml');
await fs.writeFile(colorsPath, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="colorPrimary">#1674D1</color>\n  <color name="colorPrimaryDark">#101827</color>\n  <color name="colorAccent">#FFD500</color>\n  <color name="onedock_background">#101827</color>\n</resources>\n');
console.log('Configured OneDock Android identity, network/camera/notification permissions and secure app defaults.');

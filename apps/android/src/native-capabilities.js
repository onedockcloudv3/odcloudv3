import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { PushNotifications } from '@capacitor/push-notifications';
import { Share } from '@capacitor/share';

export const isNativeAndroid = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export async function openExternalPage(url) {
  const target = new URL(url);
  if (!['https:', 'http:'].includes(target.protocol)) {
    throw new Error('Only web links can be opened.');
  }
  if (Capacitor.isNativePlatform()) return Browser.open({ url: target.toString() });
  window.open(target.toString(), '_blank', 'noopener,noreferrer');
}

export async function takePhoto() {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Camera capture is available in the OneDock mobile app.');
  }
  return Camera.getPhoto({
    quality: 88,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Prompt,
    saveToGallery: false
  });
}

export async function cacheTextFile({ name, contents }) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Device file storage is available in the OneDock mobile app.');
  }
  return Filesystem.writeFile({
    path: name.replace(/[\\/]/g, '_'),
    data: contents,
    directory: Directory.Cache,
    encoding: 'utf8'
  });
}

export async function shareOneDockItem({ title, text, url }) {
  return Share.share({ title, text, url, dialogTitle: 'Share with' });
}

export async function getConnectionStatus() {
  return Network.getStatus();
}

export async function provideLightHaptic() {
  if (Capacitor.isNativePlatform()) {
    await Haptics.impact({ style: ImpactStyle.Light });
  }
}

export async function listenForAppLinks(onUrl) {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = await App.addListener('appUrlOpen', ({ url }) => onUrl(url));
  return () => handle.remove();
}

export async function listenForAppState(onStateChange) {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = await App.addListener('appStateChange', onStateChange);
  return () => handle.remove();
}

export async function listenForAndroidBackButton(onBack) {
  if (!isNativeAndroid()) return () => {};
  const handle = await App.addListener('backButton', ({ canGoBack }) => {
    if (typeof onBack === 'function') {
      onBack({ canGoBack });
    } else if (canGoBack) {
      window.history.back();
    } else {
      App.exitApp();
    }
  });
  return () => handle.remove();
}

export async function registerPushNotifications({ onToken, onNotification }) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Push notifications require the OneDock mobile app.');
  }

  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const tokenHandle = await PushNotifications.addListener('registration', onToken);
  const errorHandle = await PushNotifications.addListener('registrationError', error => {
    console.error('OneDock push registration failed', error);
  });
  const notificationHandle = await PushNotifications.addListener(
    'pushNotificationReceived',
    onNotification
  );
  await PushNotifications.register();

  return async () => {
    await Promise.all([
      tokenHandle.remove(),
      errorHandle.remove(),
      notificationHandle.remove()
    ]);
  };
}

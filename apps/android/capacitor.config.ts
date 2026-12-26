import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cloud.onedock.app',
  appName: 'OneDock',
  webDir: 'www',
  server: {
    allowNavigation: ['onedock.cloud', '*.onedock.cloud']
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#101827',
      showSpinner: false
    },
    StatusBar: {
      backgroundColor: '#101827',
      style: 'LIGHT'
    }
  }
};

export default config;

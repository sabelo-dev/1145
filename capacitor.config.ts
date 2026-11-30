import type { CapacitorConfig } from '@capacitor/cli';

// Every installed plugin except background geolocation, for the apps that do
// not track drivers (keep in step with package.json).
const withoutBackgroundLocation = [
  '@capacitor/app',
  '@capacitor/browser',
  '@capacitor/camera',
  '@capacitor/geolocation',
  '@capacitor/haptics',
  '@capacitor/keyboard',
  '@capacitor/network',
  '@capacitor/preferences',
  '@capacitor/push-notifications',
  '@capacitor/share',
  '@capacitor/splash-screen',
  '@capacitor/status-bar',
  '@capgo/capacitor-native-biometric',
];

// Native app (iOS / Android). The web build in `dist` is bundled into the app.
// The app ID can never change after the first store upload.
const config: CapacitorConfig = {
  appId: 'io.lifestyle1145.app',
  appName: '1145',
  webDir: 'dist',
  backgroundColor: '#04070f', // web view behind the load animation, no white flash
  // Every installed plugin except background geolocation, which only the
  // Driver app needs. Leaving it out keeps the background-location foreground
  // service (and Play's extra location review) out of the main app.
  includePlugins: withoutBackgroundLocation,
  android: {
    // Mixed content is never needed: every API is https.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      androidSplashResourceName: 'launch_splash', // plain dark start-up, no logo
      launchShowDuration: 1500,
      launchAutoHide: false, // hidden by initNative() once the app has rendered
      backgroundColor: '#04070f',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

// The "1145 POS" app: the order console on its own, for shop tablets.
// Selected with CAP_APP=orders (scripts/cap-orders.mjs); its Android project
// is android-orders/ and its web build dist-orders/ (vite.orders.config.ts).
// Like the main app's, this app ID can never change after the first store upload.
const ordersConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.orders',
  appName: '1145 POS',
  webDir: 'dist-orders',
  backgroundColor: '#04070f', // web view behind the load animation, no white flash
  includePlugins: withoutBackgroundLocation,
  android: {
    path: 'android-orders',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      androidSplashResourceName: 'launch_splash', // plain dark start-up, no logo
      // Kept up until the load animation hides it (src/brand/loader.html), at most 6 s.
      launchShowDuration: 6000,
      launchAutoHide: true,
      backgroundColor: '#04070f',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

const driverConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.driver', appName: '1145 Driver', webDir: 'dist-driver', backgroundColor: '#04070f',
  android: { path: 'android-driver', allowMixedContent: false, useLegacyBridge: true },
  ios: { path: 'ios-driver' },
  plugins: {
    SplashScreen: { launchShowDuration: 6000, launchAutoHide: true, backgroundColor: '#04070f', androidSplashResourceName: 'launch_splash' },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    CapacitorHttp: { enabled: true },
    Keyboard: { resize: 'body', resizeOnFullScreen: true },
  },
};
// The "1145 Fulfilment" app: the logistics operations console (shipments,
// dispatch, routes, scanning). Selected with CAP_APP=logistics
// (scripts/cap-logistics.mjs); its Android project is android-logistics/ and
// its web build dist-logistics/ (vite.logistics.config.ts).
const logisticsConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.logistics',
  appName: '1145 Fulfilment',
  webDir: 'dist-logistics',
  backgroundColor: '#04070f', // web view behind the load animation, no white flash
  includePlugins: withoutBackgroundLocation,
  android: {
    path: 'android-logistics',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      androidSplashResourceName: 'launch_splash', // plain dark start-up, no logo
      // Kept up until the load animation hides it (src/brand/loader.html), at most 6 s.
      launchShowDuration: 6000,
      launchAutoHide: true,
      backgroundColor: '#04070f',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

// The "1145 Merchant" app: the full merchant dashboard (shopfront, products,
// orders, POS console, payouts, team, insights). Selected with CAP_APP=merchant
// (scripts/cap-merchant.mjs); its Android project is android-merchant/ and its
// web build dist-merchant/ (vite.merchant.config.ts).
// Like the others, this app ID can never change after the first store upload.
const merchantConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.merchant',
  appName: '1145 Merchant',
  webDir: 'dist-merchant',
  backgroundColor: '#04070f', // web view behind the load animation, no white flash
  includePlugins: withoutBackgroundLocation,
  android: {
    path: 'android-merchant',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      androidSplashResourceName: 'launch_splash', // plain dark start-up, no logo
      // Kept up until the load animation hides it (src/brand/loader.html), at most 6 s.
      launchShowDuration: 6000,
      launchAutoHide: true,
      backgroundColor: '#04070f',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

const xixlvConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.xixlv',
  appName: 'XIXLV',
  webDir: 'dist-xixlv',
  backgroundColor: '#04070f',
  includePlugins: ['@capacitor/app', '@capacitor/browser', '@capacitor/keyboard', '@capacitor/splash-screen', '@capacitor/status-bar'],
  android: { path: 'android-xixlv', allowMixedContent: false },
  ios: { path: 'ios-xixlv' },
  plugins: {
    SplashScreen: { launchShowDuration: 1500, launchAutoHide: true, backgroundColor: '#04070f', showSpinner: false },
    Keyboard: { resize: 'body', resizeOnFullScreen: true },
  },
};

const providerConfig: CapacitorConfig = {
  appId: 'io.lifestyle1145.provider',
  appName: '1145 Provider',
  webDir: 'dist-provider',
  backgroundColor: '#04070f',
  includePlugins: xixlvConfig.includePlugins,
  android: { path: 'android-provider', allowMixedContent: false },
  plugins: xixlvConfig.plugins,
};

const leaseConfig: CapacitorConfig = {
  ...providerConfig,
  appId: 'io.lifestyle1145.lease',
  appName: '1145 Lease',
  webDir: 'dist-lease',
  android: { path: 'android-lease', allowMixedContent: false },
};

const apps: Record<string, CapacitorConfig> = {
  lease: leaseConfig,
  provider: providerConfig,
  driver: driverConfig,
  orders: ordersConfig,
  logistics: logisticsConfig,
  merchant: merchantConfig,
  xixlv: xixlvConfig,
};
export default apps[process.env.CAP_APP ?? ''] ?? config;

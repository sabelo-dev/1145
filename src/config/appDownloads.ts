// The apps offered on /downloads. Android APKs live in the public
// app-downloads storage bucket (see MOBILE_RELEASE.md, "Direct downloads");
// iOS installs go through TestFlight, because Apple does not allow installing
// apps straight from a website. An app without a link shows "Coming soon".

export type AppKey = "app" | "driver" | "orders" | "logistics" | "merchant" | "provider" | "lease" | "xixlv";

export interface DownloadableApp {
  key: AppKey;
  name: string;
  description: string;
  apkUrl: string | null;
  testFlightUrl: string | null;
}

export const APK_BASE =
  import.meta.env.VITE_APP_DOWNLOADS_URL ||
  "https://hipomusjocacncjsvgfa.supabase.co/storage/v1/object/public/app-downloads";

const env = (value: string | undefined) => value?.trim() || null;

export const DOWNLOADABLE_APPS: DownloadableApp[] = [
  {
    key: "app",
    name: "1145",
    description: "Shop, order food, book rides, pay and earn UCoins.",
    apkUrl: `${APK_BASE}/1145.apk`,
    testFlightUrl: env(import.meta.env.VITE_TESTFLIGHT_URL),
  },
  {
    key: "driver",
    name: "1145 Driver",
    description: "For approved drivers: go online and take nearby trips and deliveries.",
    apkUrl: `${APK_BASE}/1145-driver.apk`,
    testFlightUrl: env(import.meta.env.VITE_DRIVER_TESTFLIGHT_URL),
  },
  {
    key: "orders",
    name: "1145 POS",
    description: "For shops: a till with card, cash and 1145 Pay, barcode scanning and receipts, plus the order console.",
    apkUrl: `${APK_BASE}/1145-orders.apk`,
    testFlightUrl: null,
  },
  {
    key: "logistics",
    name: "1145 Fulfilment",
    description: "For warehouse teams, dispatchers and business shippers: configure locations, book deliveries and track shipments.",
    apkUrl: `${APK_BASE}/1145-logistics.apk`,
    testFlightUrl: null,
  },
  {
    key: "merchant",
    name: "1145 Merchant",
    description: "For merchants: run your store from your phone, with products, orders, payouts, your team and the till.",
    apkUrl: `${APK_BASE}/1145-merchant.apk`,
    testFlightUrl: null,
  },
  {
    key: "provider",
    name: "1145 Provider",
    description: "For service providers: publish appointment slots, manage bookings and orders, and reply to client inquiries.",
    apkUrl: env(import.meta.env.VITE_PROVIDER_APK_URL),
    testFlightUrl: null,
  },
  {
    key: "lease",
    name: "1145 Lease",
    description: "Browse leaseable assets, track applications and agreements, and manage your asset portfolio.",
    apkUrl: env(import.meta.env.VITE_LEASE_APK_URL),
    testFlightUrl: null,
  },
  {
    key: "xixlv",
    name: "XIXLV",
    description: "Discover the XIXLV catalogue, save favourites and take on daily challenges.",
    apkUrl: env(import.meta.env.VITE_XIXLV_APK_URL),
    testFlightUrl: env(import.meta.env.VITE_XIXLV_TESTFLIGHT_URL),
  },
];

/** The link a user shares; opening it remembers their referral code. */
export const appDownloadLink = (code: string) =>
  `https://1145.io/downloads?ref=${encodeURIComponent(code)}`;

import { useQuery } from "@tanstack/react-query";
import { APK_BASE, DOWNLOADABLE_APPS, type AppKey } from "@/config/appDownloads";
import { isNative } from "@/lib/native";

const releaseFiles: Partial<Record<AppKey, string>> = {
  provider: "1145-provider.apk",
  lease: "1145-lease.apk",
  xixlv: "xixlv.apk",
};

type DownloadManifest = Partial<Record<AppKey, { versionCode?: number }>> & {
  downloads?: Partial<Record<AppKey, { file?: string; versionCode?: number; requiresReinstall?: boolean }>>;
};

export function usePublishedDownloadApps() {
  const manifest = useQuery({
    queryKey: ["public-app-releases", APK_BASE],
    enabled: !isNative(),
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(`${APK_BASE}/versions.json`, { signal, cache: "no-cache" });
      if (!response.ok) return {};
      return await response.json() as DownloadManifest;
    },
  });

  return DOWNLOADABLE_APPS.map((app) => {
    const published = manifest.data?.downloads?.[app.key];
    if (published?.file && /^[a-z0-9-]+\.apk$/.test(published.file) &&
        Number.isSafeInteger(published.versionCode) && Number(published.versionCode) > 0) {
      return { ...app, apkUrl: `${APK_BASE}/${published.file}`, requiresReinstall: published.requiresReinstall === true };
    }
    const file = releaseFiles[app.key];
    const version = manifest.data?.[app.key]?.versionCode;
    if (app.apkUrl || !file || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) return app;
    return { ...app, apkUrl: `${APK_BASE}/${file}` };
  });
}

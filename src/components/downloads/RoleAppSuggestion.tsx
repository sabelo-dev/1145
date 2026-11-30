import { useState } from "react";
import { Link } from "react-router-dom";
import { Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AppKey, DownloadableApp } from "@/config/appDownloads";
import { useAuth } from "@/contexts/AuthContext";
import { usePublishedDownloadApps } from "@/hooks/usePublishedDownloadApps";
import { isNative } from "@/lib/native";

interface Props {
  app: Exclude<AppKey, "app" | "xixlv">;
  hasProviderProfile?: boolean;
}

export default function RoleAppSuggestion({ app, hasProviderProfile = false }: Props) {
  const { user, roles, teamWorkspaces, isMerchant, isDriver } = useAuth();
  const eligible = {
    provider: hasProviderProfile || roles.includes("service_provider"),
    merchant: isMerchant,
    driver: isDriver,
    lease: roles.includes("lease_owner") || roles.includes("lessee"),
    orders: teamWorkspaces.includes("pos"),
    logistics: teamWorkspaces.includes("fulfilment_staff") || teamWorkspaces.includes("fulfilment_client"),
  };
  const listing = usePublishedDownloadApps().find(({ key }) => key === app);
  if (!user || isNative() || !eligible[app] || !listing) return null;
  const storageKey = `1145:app-suggestion:${user.id}:${app}:${listing.apkUrl || listing.testFlightUrl ? "available" : "pending"}`;
  return <Suggestion key={storageKey} app={listing} storageKey={storageKey} />;
}

function Suggestion({ app, storageKey }: { app: DownloadableApp; storageKey: string }) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(storageKey) === "1"; } catch { return false; }
  });
  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(storageKey, "1"); } catch { /* in-memory dismissal still applies */ }
  };
  const available = Boolean(app.apkUrl || app.testFlightUrl);
  return (
    <aside aria-label={`${app.name} app suggestion`} className="my-4 flex flex-wrap items-start gap-3 rounded-2xl border border-border bg-card p-4">
      <Smartphone className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{available ? `Get ${app.name}` : `${app.name} is coming soon`}</p>
        <p className="mt-1 text-sm text-muted-foreground">{app.description}</p>
        <Button size="sm" variant="outline" className="mt-3" asChild>
          <Link to={`/downloads?app=${app.key}`}>{available ? "View download options" : "Check app availability"}</Link>
        </Button>
      </div>
      <Button type="button" variant="ghost" size="icon" aria-label={`Dismiss ${app.name} suggestion`} onClick={dismiss}>
        <X aria-hidden />
      </Button>
    </aside>
  );
}

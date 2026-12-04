import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, RefreshCw } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import RoleAppSuggestion from "@/components/downloads/RoleAppSuggestion";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const panel = "rounded-2xl border border-border bg-card p-4 sm:p-5";
const date = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeZone: "Africa/Johannesburg" });

type OwnerContract = {
  id: string; asset_id: string; contract_number: string; status: string; monthly_payment: number;
  total_paid: number | null; payments_remaining: number | null; next_payment_date: string | null;
};

async function fetchPortfolio(userId: string) {
  const profile = await supabase.from("asset_providers").select("id, company_name, status").eq("user_id", userId)
    .order("created_at").order("id");
  if (profile.error) throw profile.error;
  if (!profile.data.length) return null;
  const assets = await supabase.from("leaseable_assets")
    .select("id, title, status, images, lease_price_monthly, is_available, total_leases")
    .in("provider_id", profile.data.map((row) => row.id)).order("created_at", { ascending: false });
  if (assets.error) throw assets.error;
  return { profile: profile.data[0], approvedProfile: profile.data.find((row) => row.status === "approved"), assets: assets.data };
}

export default function AssetOwnerDashboard() {
  const { user, refreshUserProfile } = useAuth();
  const [adding, setAdding] = useState(false);
  const portfolio = useQuery({
    queryKey: ["lease-owner-portfolio", user?.id], queryFn: () => fetchPortfolio(user!.id), enabled: !!user,
  });
  const contracts = useQuery({
    queryKey: ["lease-owner-contracts", user?.id],
    enabled: !!portfolio.data && portfolio.data.assets.length > 0,
    queryFn: async () => {
      const db = supabase as unknown as SupabaseClient;
      const { data, error } = await db.rpc("lease_owner_contract_summary");
      if (error) throw error;
      return (data ?? []) as OwnerContract[];
    },
  });
  const register = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("asset_providers").insert({ user_id: user!.id, company_name: "My Assets", status: "pending" });
      if (error) throw error;
    },
    onSuccess: async () => { await Promise.all([portfolio.refetch(), refreshUserProfile()]); },
  });

  const addAsset = useMutation({
    mutationFn: async (fields: FormData) => {
      const owner = portfolio.data?.approvedProfile;
      const title = String(fields.get("title") ?? "").trim();
      const payment = Number(fields.get("payment"));
      if (!owner || !title || !Number.isFinite(payment) || payment <= 0) throw new Error("Enter a title and a monthly price above zero.");
      const { error } = await supabase.from("leaseable_assets").insert({
        provider_id: owner.id, title, lease_price_monthly: payment,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => { await portfolio.refetch(); setAdding(false); },
  });
  const saveAsset = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addAsset.mutate(new FormData(event.currentTarget));
  };

  if (!user) return null;
  if (portfolio.isPending) return <div className="page-container py-8" aria-busy><Skeleton className="h-64 rounded-2xl" /></div>;
  if (portfolio.isError && !portfolio.data) return <div className="page-container space-y-3 py-8">
    <p role="alert">The asset portfolio could not be loaded.</p><Button variant="outline" onClick={() => void portfolio.refetch()}>Retry</Button>
  </div>;
  if (!portfolio.data) return <main className="page-container max-w-3xl py-8">
    <section className={panel}>
      <h1 className="type-title">Asset owner dashboard</h1>
      <p className="mt-2 text-muted-foreground">Create a provider profile to view your leasing portfolio.</p>
      <Button className="mt-4" disabled={register.isPending} onClick={() => register.mutate()}>{register.isPending ? "Registering…" : "Register as provider"}</Button>
      {register.isError && <p role="alert" className="mt-2 text-sm text-destructive">Registration failed. Please try again.</p>}
    </section>
  </main>;

  const { profile, approvedProfile, assets } = portfolio.data;
  const active = contracts.data?.filter((contract) => contract.status === "active" || contract.status === "renewed");
  const available = assets.filter((asset) => asset.status === "active" && asset.is_available).length;
  const titles = new Map(assets.map((asset) => [asset.id, asset.title]));
  const refresh = () => {
    void portfolio.refetch();
    if (assets.length) void contracts.refetch();
  };

  return <main className="page-container max-w-5xl space-y-5 py-8">
    <section className="rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/15 via-card to-card p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="type-title">Asset owner dashboard</h1>
          <p className="mt-1 text-muted-foreground">{profile.company_name}</p>
          <Badge variant="outline" className="mt-2 capitalize">{profile.status}</Badge>
        </div>
        <Button variant="ghost" size="icon" aria-label="Refresh asset portfolio" disabled={portfolio.isFetching || contracts.isFetching} onClick={refresh}><RefreshCw aria-hidden /></Button>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-4">
        <div><dt className="text-sm text-muted-foreground">Listed assets</dt><dd className="text-xl font-semibold">{assets.length}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Available to lease</dt><dd className="text-xl font-semibold">{available}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Active leases</dt><dd className="text-xl font-semibold">{active?.length ?? (assets.length ? "—" : 0)}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Recorded payments</dt><dd className="text-xl font-semibold">{contracts.data ? formatCurrency(contracts.data.reduce((sum, contract) => sum + (contract.total_paid ?? 0), 0)) : (assets.length ? "—" : formatCurrency(0))}</dd></div>
      </dl>
    </section>
    {profile.status !== "approved" && <p role="status" className="text-sm text-muted-foreground">
      {profile.status === "pending"
        ? "Your provider profile is awaiting review. You can list assets after it is approved."
        : "Your provider profile is not approved for listing assets. Contact support for assistance."}
    </p>}
    {portfolio.isRefetchError && <p role="alert" className="text-sm text-destructive">Refresh failed. The last loaded asset information is shown below.</p>}
    <RoleAppSuggestion app="lease" />
    <Tabs defaultValue="assets">
      <TabsList><TabsTrigger value="assets">Inventory</TabsTrigger><TabsTrigger value="leases">Lease activity</TabsTrigger></TabsList>
      <TabsContent value="assets" className="space-y-3">
        {approvedProfile && <Button type="button" onClick={() => { addAsset.reset(); setAdding(!adding); }} variant="outline"> {adding ? "Cancel" : "Add leaseable asset"}</Button>}
        {approvedProfile && adding && <form className={`${panel} space-y-3`} onSubmit={saveAsset}>
          <div><Label htmlFor="lease-asset-title">Asset name</Label><Input id="lease-asset-title" name="title" required maxLength={120} /></div>
          <div><Label htmlFor="lease-asset-price">Monthly price (ZAR)</Label><Input id="lease-asset-price" name="payment" type="number" required min="0.01" step="0.01" /></div>
          {addAsset.isError && <p role="alert" className="text-sm text-destructive">{addAsset.error.message}</p>}
          <Button type="submit" disabled={addAsset.isPending}>Publish asset</Button>
        </form>}
        {!assets.length && <div className={panel}><p>No assets listed on this profile.</p><Button asChild variant="outline" className="mt-3"><Link to="/lease/marketplace">Browse marketplace <ArrowRight aria-hidden /></Link></Button></div>}
        {assets.map((asset) => <article key={asset.id} className={`${panel} flex flex-wrap items-center gap-3`}>
          {asset.images?.[0] && <img src={asset.images[0]} alt="" loading="lazy" className="size-14 rounded-xl object-cover" />}
          <div className="min-w-0 flex-1"><h2 className="break-words font-semibold">{asset.title}</h2><p className="text-sm text-muted-foreground">{formatCurrency(asset.lease_price_monthly)} monthly · {asset.total_leases ?? 0} leases recorded</p></div>
          <Badge className="capitalize" variant="outline">{asset.status.replaceAll("_", " ")}</Badge>
        </article>)}
      </TabsContent>
      <TabsContent value="leases" className="space-y-3">
        {assets.length > 0 && contracts.isLoading && <Skeleton className="h-28 rounded-2xl" />}
        {contracts.isError && <div className={panel}><p role="alert">Lease activity could not be loaded.</p><Button variant="outline" className="mt-2" onClick={() => void contracts.refetch()}>Retry</Button></div>}
        {(!assets.length || contracts.data?.length === 0) && <p className={panel}>No lease activity yet.</p>}
        {contracts.data?.map((contract) => <article key={contract.id} className={panel}>
          <div className="flex flex-wrap justify-between gap-2">
            <div><h2 className="font-semibold">{titles.get(contract.asset_id) ?? "Leased asset"}</h2><p className="text-sm text-muted-foreground">{contract.contract_number}</p></div>
            <Badge className="capitalize" variant="secondary">{contract.status.replaceAll("_", " ")}</Badge>
          </div>
          <p className="mt-2 text-sm">{formatCurrency(contract.monthly_payment)} monthly · {formatCurrency(contract.total_paid ?? 0)} recorded</p>
          {contract.next_payment_date && (contract.status === "active" || contract.status === "renewed") && <p className="mt-1 text-sm text-muted-foreground">Next payment {date.format(new Date(contract.next_payment_date + "T12:00:00+02:00"))}</p>}
        </article>)}
      </TabsContent>
    </Tabs>
  </main>;
}

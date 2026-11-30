import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, FileText, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import RoleAppSuggestion from "@/components/downloads/RoleAppSuggestion";
import LeaseAgreementManager from "@/components/leasing/LeaseAgreementManager";

const day = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeZone: "Africa/Johannesburg" });
const date = (value: string) => day.format(new Date(value.length === 10 ? value + "T12:00:00+02:00" : value));
const label = (status: string) => status.replaceAll("_", " ");
const panel = "rounded-2xl border border-border bg-card p-4 sm:p-5";

async function fetchLeases(userId: string) {
  const [contracts, payments, applications] = await Promise.all([
    supabase.from("lease_contracts").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("lease_payments").select("*").eq("user_id", userId).order("due_date"),
    supabase.from("lease_applications").select("id, asset_id, status, created_at, lease_duration_months, monthly_payment, rejection_reason")
      .eq("user_id", userId).order("created_at", { ascending: false }),
  ]);
  if (contracts.error || payments.error || applications.error) throw contracts.error ?? payments.error ?? applications.error;
  const records = [...contracts.data!, ...applications.data!];
  const ids = [...new Set(records.map((row) => row.asset_id))];
  const assets = ids.length ? await supabase.from("leaseable_assets").select("id, title").in("id", ids) : null;
  if (assets?.error) throw assets.error;
  return {
    contracts: contracts.data!, payments: payments.data!, applications: applications.data!,
    titles: new Map(assets?.data?.map((asset) => [asset.id, asset.title])),
  };
}

export default function ConsumerLeases() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get("leaseTab") === "applications" ? "applications" : "leases");
  const [paymentFilter, setPaymentFilter] = useState("due");
  const query = useQuery({
    queryKey: ["my-leases", user?.id], queryFn: () => fetchLeases(user!.id), enabled: !!user,
  });

  if (!user) return null;
  if (query.isLoading) return <div className="space-y-4" aria-busy><Skeleton className="h-44 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  if (!query.data) return <div className={panel}><p role="alert">Your lease dashboard could not be loaded.</p><Button className="mt-3" variant="outline" onClick={() => void query.refetch()}>Retry</Button></div>;

  const { contracts, payments, applications, titles } = query.data;
  const active = contracts.filter((contract) => contract.status === "active" || contract.status === "renewed");
  const outstanding = payments.filter((payment) => payment.status === "pending" || payment.status === "overdue");
  const overdue = outstanding.filter((payment) => payment.status === "overdue");
  const next = outstanding.find((payment) => payment.status === "pending");
  const visiblePayments = paymentFilter === "due" ? outstanding : [...payments].reverse();
  const contractById = new Map(contracts.map((contract) => [contract.id, contract]));

  return <div className="space-y-5">
    <section className="rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/15 via-card to-card p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="type-title">My leases</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track agreements, applications and scheduled payments.</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Refresh leases" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw aria-hidden /></Button>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div><dt className="text-sm text-muted-foreground">Active leases</dt><dd className="text-xl font-semibold">{active.length}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Monthly commitment</dt><dd className="text-xl font-semibold">{formatCurrency(active.reduce((sum, lease) => sum + lease.monthly_payment, 0))}</dd></div>
        <div className="col-span-2 sm:col-span-1"><dt className="text-sm text-muted-foreground">Next scheduled payment</dt><dd className="text-xl font-semibold">{next ? formatCurrency(next.amount) : "None scheduled"}</dd>
          {next && <p className="text-sm text-muted-foreground">{date(next.due_date)}</p>}</div>
      </dl>
      {overdue.length > 0 && <Button className="mt-4" variant="destructive" onClick={() => { setPaymentFilter("due"); setTab("payments"); }}>
        <CalendarDays aria-hidden /> {overdue.length} overdue {overdue.length === 1 ? "payment" : "payments"}
      </Button>}
    </section>
    {query.isRefetchError && <p role="alert" className="text-sm text-destructive">Refresh failed. The last loaded information is shown below.</p>}
    <RoleAppSuggestion app="lease" />
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="h-auto flex-wrap justify-start">
        <TabsTrigger value="leases">Agreements</TabsTrigger>
        <TabsTrigger value="applications">Applications ({applications.length})</TabsTrigger>
        <TabsTrigger value="payments">Payments</TabsTrigger>
      </TabsList>
      <TabsContent value="leases" className="space-y-3">
        {!contracts.length && <div className={panel}><p>No lease agreements yet.</p><Button asChild variant="outline" className="mt-3"><Link to="/lease/marketplace">Browse leaseable assets <ArrowRight aria-hidden /></Link></Button></div>}
        {contracts.map((contract) => {
          const progress = contract.total_due > 0 ? Math.min(100, Math.max(0, 100 * contract.total_paid / contract.total_due)) : 0;
          return <Card key={contract.id}><CardContent className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap justify-between gap-2">
              <div><h2 className="font-semibold">{titles.get(contract.asset_id) ?? "Leased asset"}</h2>
                <p className="text-sm text-muted-foreground">{contract.contract_number} · {date(contract.start_date)} – {date(contract.end_date)}</p></div>
              <Badge variant={contract.status === "defaulted" ? "destructive" : "secondary"} className="capitalize">{label(contract.status)}</Badge>
            </div>
            <div>
              <p className="mb-2 text-sm">{formatCurrency(contract.total_paid)} paid of {formatCurrency(contract.total_due)}</p>
              <Progress value={progress} aria-label="Lease payment progress" />
              <p className="mt-2 text-sm text-muted-foreground">{formatCurrency(contract.monthly_payment)} monthly · {contract.payments_remaining} payments remaining</p>
            </div>
            <LeaseAgreementManager contract={contract} role="lessee" onChanged={() => void query.refetch()} />
          </CardContent></Card>;
        })}
      </TabsContent>
      <TabsContent value="applications" className="space-y-3">
        {!applications.length && <div className={panel}><p>No lease applications yet.</p><Button asChild variant="outline" className="mt-3"><Link to="/lease/marketplace">Explore the marketplace</Link></Button></div>}
        {applications.map((application) => <article key={application.id} className={panel}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><FileText className="size-4" aria-hidden />{titles.get(application.asset_id) ?? "Lease application"}</h2>
            <Badge variant={application.status === "rejected" ? "destructive" : "secondary"} className="capitalize">{label(application.status)}</Badge>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Submitted {date(application.created_at)} · {application.lease_duration_months} months · {formatCurrency(application.monthly_payment)} monthly</p>
          {application.status === "rejected" && application.rejection_reason && <p className="mt-2 text-sm">{application.rejection_reason}</p>}
        </article>)}
      </TabsContent>
      <TabsContent value="payments" className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button aria-pressed={paymentFilter === "due"} variant={paymentFilter === "due" ? "default" : "outline"} onClick={() => setPaymentFilter("due")}>Due and overdue</Button>
          <Button aria-pressed={paymentFilter === "all"} variant={paymentFilter === "all" ? "default" : "outline"} onClick={() => setPaymentFilter("all")}>All payments</Button>
        </div>
        {!visiblePayments.length && <p className={panel}>{paymentFilter === "due" ? "No payments due." : "No payment records yet."}</p>}
        {visiblePayments.map((payment) => {
          const contract = contractById.get(payment.contract_id);
          return <article key={payment.id} className={panel}>
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="font-semibold">{(contract && titles.get(contract.asset_id)) ?? "Lease payment"}</h2>
              <span className="font-semibold tabular-nums">{formatCurrency(payment.amount)}</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Due {date(payment.due_date)}{payment.paid_at && ` · Paid ${date(payment.paid_at)}`}</p>
            <div className="mt-2 flex gap-2">
              <Badge className="capitalize" variant={payment.status === "overdue" ? "destructive" : "secondary"}>{label(payment.status)}</Badge>
              <Badge className="capitalize" variant="outline">{label(payment.payment_type)}</Badge>
            </div>
          </article>;
        })}
      </TabsContent>
    </Tabs>
  </div>;
}

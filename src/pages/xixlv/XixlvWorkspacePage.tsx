import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import MfaSetup from "@/logistics/components/MfaSetup";
import { localDate, xixlvRpc, zar, type Batch, type Offer, type Workspace } from "@/services/xixlv";

const selectClass = "mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm";
const roles = ["marketplace", "finance", "compliance", "auditor"];
const disclosureFields = [
  ["supplier_evidence", "Supplier verification and quotation references"],
  ["cash_flow_evidence", "Cash-flow model and stress-test references"],
  ["agreement_ref", "Agreement template reference"],
  ["eligibility", "Participant eligibility"],
  ["fees", "Fees and who pays"],
  ["tax", "Tax treatment"],
  ["withdrawal", "Early withdrawal provisions"],
  ["cancellation", "Funding cancellation provisions"],
  ["default_terms", "Borrower default provisions"],
  ["protection", "Security or guarantee and evidence"],
  ["day_policy", "Cleared-funds start, cut-offs and weekend/holiday policy"],
  ["disclosures", "Risks and disclosures"],
] as const;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="space-y-4">{children}</CardContent></Card>;
}

function Field({ name, label, initial, type = "text" }: { name: string; label: string; initial?: string; type?: string }) {
  return <label className="text-sm">{label}<Input className="mt-1" name={name} type={type} defaultValue={initial} maxLength={200} required /></label>;
}

function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

const dateInputFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function dateInput(value?: string) {
  return value ? dateInputFormat.format(new Date(value)).replace(" ", "T") : undefined;
}

type Run = (name: string, args: Record<string, unknown>) => void;

function OfferEditor({ batches, offer, run, onCancel, busy }: { batches: Batch[]; offer: Offer | null; run: Run; onCancel: () => void; busy: boolean }) {
  const terms = offer?.terms;
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input: Record<string, string> = {};
    for (const field of ["title", "borrower", "purpose", "term_days", "rate_kind", ...disclosureFields.map(([key]) => key)]) {
      input[field] = read(form, field);
    }
    for (const field of ["open_at", "close_at"]) input[field] = `${read(form, field)}+02:00`;
    for (const field of ["target_cents", "minimum_viable_cents", "minimum_cents", "maximum_cents", "rate_bps"]) {
      input[field] = read(form, field);
    }
    run("xixlv_save_offer", { p_batch: offer?.batch_id ?? read(form, "batch"), p_offer: offer?.offer_id ?? null,
      p_expected: offer?.version ?? 0, p_terms: input });
  }
  return <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
    {!offer && <label className="text-sm">Batch<select className={selectClass} name="batch">
      {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
    </select></label>}
    <Field name="title" label="Offer title" initial={terms?.title} />
    <Field name="borrower" label="Legal borrower name and registration" initial={terms?.borrower} />
    <Field name="purpose" label="Funding purpose" initial={terms?.purpose} />
    <Field name="open_at" label="Opens (Johannesburg time)" type="datetime-local" initial={dateInput(terms?.open_at)} />
    <Field name="close_at" label="Closes (Johannesburg time)" type="datetime-local" initial={dateInput(terms?.close_at)} />
    <Field name="target_cents" label="Target (ZAR cents)" type="number" initial={terms?.target_cents} />
    <Field name="minimum_viable_cents" label="Minimum viable funding (ZAR cents)" type="number" initial={terms?.minimum_viable_cents} />
    <Field name="minimum_cents" label="Minimum contribution (ZAR cents)" type="number" initial={terms?.minimum_cents} />
    <Field name="maximum_cents" label="Maximum per participant (ZAR cents)" type="number" initial={terms?.maximum_cents} />
    <label className="text-sm">Term<select name="term_days" className={selectClass} defaultValue={offer?.term_days}>
      {[30, 60, 90].map((days) => <option key={days} value={days}>{days} calendar days</option>)}
    </select></label>
    <label className="text-sm">Rate type<select name="rate_kind" className={selectClass} defaultValue={offer?.rate_kind}>
      <option value="annual_simple">Annual simple interest</option><option value="fixed_term">Fixed-term total return</option>
    </select></label>
    <Field name="rate_bps" label="Rate in basis points (100 bps = 1%)" type="number" initial={terms?.rate_bps} />
    {disclosureFields.map(([name, label]) => <label key={name} className="text-sm">{label}
      <Textarea className="mt-1" name={name} defaultValue={terms?.[name]} maxLength={4000} required />
    </label>)}
    <div className="flex flex-wrap gap-2 sm:col-span-2">
      <Button disabled={busy}>{offer ? "Save new version" : "Save version for review"}</Button>
      <Button type="button" variant="outline" onClick={onCancel}>Close editor</Button>
    </div>
  </form>;
}

function OfferHistory({ offerId, userId }: { offerId: string; userId?: string }) {
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["xixlv-workspace", userId, "history", offerId],
    queryFn: () => xixlvRpc<(Pick<Offer, "version" | "terms" | "reviews"> & { created_at: string })[]>(
      "xixlv_offer_history", { p_offer: offerId }),
    enabled: open,
    gcTime: 0,
  });
  return <details className="text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">Version history</summary>
    {history.isFetching && <p role="status">Loading history...</p>}
    {history.isError && <p role="alert">{history.error.message}</p>}
    <ol className="mt-2 divide-y">
      {history.data?.map((version, index) => {
        const previous = history.data?.[index + 1];
        const changes = previous ? Object.keys(version.terms).filter((key) => version.terms[key] !== previous.terms[key]) : [];
        return <li key={version.version} className="break-words py-2">
          <p className="font-medium">Version {version.version} | {localDate(version.created_at)}</p>
          {previous && <p>Changed fields: {changes.map((key) => key.replace(/_/g, " ")).join(", ") || "None"}</p>}
          {version.reviews.map((review) => <p key={review.role}>{review.role} {review.approved ? "approved" : "requested changes"}: {review.note}</p>)}
        </li>;
      })}
    </ol>
  </details>;
}

export default function XixlvWorkspacePage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [mfa, setMfa] = useState(false);
  const [editor, setEditor] = useState<Offer | "new" | null>(null);
  const prefix = ["xixlv-workspace", user?.id];
  const level = useQuery({
    queryKey: ["xixlv-assurance", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) throw error;
      return data.currentLevel;
    },
  });
  const workspace = useQuery({
    queryKey: [...prefix, search],
    queryFn: () => xixlvRpc<Workspace>("xixlv_workspace", { p_search: search }),
    enabled: level.data === "aal2",
    gcTime: 0,
    retry: false,
  });
  const change = useMutation({
    mutationFn: ({ name, args }: { name: string; args: Record<string, unknown> }) => xixlvRpc(name, args),
    onSuccess: async (_, { name }) => {
      if (name === "xixlv_save_offer") setEditor(null);
      await client.invalidateQueries({ queryKey: prefix });
    },
  });
  const run: Run = (name, args) => change.mutate({ name, args });
  const form = (handler: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handler(new FormData(event.currentTarget));
  };
  const data = level.data === "aal2" ? workspace.data : undefined;
  const canDraft = data?.roles.includes("marketplace");
  const products = data?.products.filter((product) => product.tagged && product.in_catalogue && ["active", "approved"].includes(product.status ?? ""));

  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-3xl font-semibold tracking-tight">XIXLV staff workspace</h1>
        <p className="mt-2 text-muted-foreground">Internal preparation and review. Live publication and funding are unavailable.</p></div>
      <Button asChild variant="outline"><Link to="/xixlv">Catalogue challenges</Link></Button>
    </header>
    {level.isPending && <p role="status">Checking session...</p>}
    {level.isError && <p role="alert">Could not verify the session.</p>}
    {level.isSuccess && level.data !== "aal2" && <Panel title="Two-factor authentication required">
      {mfa ? <MfaSetup friendlyName="1145 XIXLV" onVerified={() => { void level.refetch(); }} />
        : <Button onClick={() => setMfa(true)}>Verify with an authenticator</Button>}
    </Panel>}
    {level.data === "aal2" && workspace.isPending && <p role="status">Loading workspace...</p>}
    {workspace.isError && <p role="alert">{workspace.error.message}</p>}
    {change.isError && <p role="alert" className="text-destructive">{change.error.message}</p>}
    {change.isSuccess && <p role="status" className="text-sm text-muted-foreground">Changes saved.</p>}
    {data && <>
      {data.super && <Panel title="Staff permissions">
        <form className="grid gap-3 sm:grid-cols-3" onSubmit={form((values) => run("xixlv_set_role", {
          p_user: read(values, "user"), p_role: read(values, "role"), p_enabled: read(values, "access") === "grant",
        }))}>
          <Field name="user" label="1145 user UUID" />
          <label className="text-sm">Role<select name="role" className={selectClass}>{roles.map((role) => <option key={role}>{role}</option>)}</select></label>
          <label className="text-sm">Access<select name="access" className={selectClass}><option value="grant">Grant</option><option value="revoke">Revoke</option></select></label>
          <Button className="justify-self-start" disabled={change.isPending}>Save role</Button>
        </form>
      </Panel>}
      <Panel title="Catalogue eligibility">
        <label className="block text-sm">Search XIXLV products
          <Input className="mt-1 max-w-sm" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
        </label>
        {data.products.length === 0 && <p className="text-sm text-muted-foreground">No matching products.</p>}
        <ul className="divide-y">
          {data.products.map((product) => <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="font-medium">{product.name}</p>
              <p className="text-sm text-muted-foreground">{product.in_catalogue ? product.status : "Unavailable in catalogue"}
                {product.tagged ? " | xixlv-funding" : ""}{product.updated_at ? ` | ${localDate(product.updated_at)}` : ""}</p>
            </div>
            {canDraft && (product.in_catalogue || product.tagged) && <Button variant="outline" size="sm" disabled={change.isPending}
              onClick={() => run("xixlv_tag_product", { p_product: product.id, p_active: !product.tagged })}>
              {product.tagged ? "Remove funding tag" : "Add funding tag"}
            </Button>}
          </li>)}
        </ul>
      </Panel>
      <Panel title="Inventory batches">
        {canDraft && !!products?.length && <form className="grid gap-3 sm:grid-cols-2" onSubmit={form((values) => {
          run("xixlv_create_batch", { p_product: read(values, "product"), p_name: read(values, "name"),
            p_cap: read(values, "cap"), p_other: read(values, "other") });
        })}>
          <label className="text-sm">Tagged product<select name="product" className={selectClass}>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
          </select></label>
          <Field name="name" label="Batch name" />
          <Field name="cap" label="Aggregate cap (ZAR cents)" type="number" />
          <Field name="other" label="Other funding (ZAR cents)" type="number" />
          <Button className="justify-self-start" disabled={change.isPending}>Create batch</Button>
        </form>}
        {data.batches.length === 0 ? <p className="text-sm text-muted-foreground">No batches.</p> :
          <ul className="space-y-2">{data.batches.map((batch) => <li key={batch.id}>
            <span className="font-medium">{batch.name}</span> <span className="text-sm text-muted-foreground">
              Cap {zar(batch.cap_cents)} | Other funding {zar(batch.other_funds_cents)}
            </span>
          </li>)}</ul>}
      </Panel>
      <Panel title="Offer versions and review">
        {canDraft && data.batches.length > 0 && <Button variant="outline" onClick={() => setEditor("new")}>New offer</Button>}
        {canDraft && editor && <OfferEditor key={editor === "new" ? editor : `${editor.offer_id}:${editor.version}`}
          batches={data.batches} offer={editor === "new" ? null : editor} run={run} busy={change.isPending} onCancel={() => setEditor(null)} />}
        {data.offers.length === 0 && <p className="text-sm text-muted-foreground">No offers to review.</p>}
        {data.offers.map((offer) => <article key={offer.offer_id} className="space-y-3 rounded-lg border p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <div><h3 className="font-semibold">{offer.terms.title}</h3>
              <p className="text-sm text-muted-foreground">{offer.product_snapshot.name} | Version {offer.version} | {offer.term_days} calendar days</p>
            </div>
            {canDraft && <Button variant="outline" size="sm" onClick={() => setEditor(offer)}>Revise</Button>}
          </div>
          <p className="text-sm">{offer.terms.borrower} | {offer.rate_bps / 100}% {offer.rate_kind === "annual_simple" ? "annual simple interest" : `total return over ${offer.term_days} days`}</p>
          <p className="text-sm">{offer.reviews.some((review) => !review.approved) ? "Changes requested"
            : offer.reviews.length === 2 ? "Internally approved" : "Awaiting independent review"}</p>
          <details className="text-sm"><summary className="cursor-pointer">View terms and references</summary>
            <dl className="mt-2 grid gap-2 break-words sm:grid-cols-2">
              {Object.entries(offer.terms).map(([key, value]) => <div key={key}>
                <dt className="font-medium capitalize">{key.replace(/_/g, " ")}</dt>
                <dd>{key.endsWith("_cents") ? zar(value) : key.endsWith("_at") ? localDate(value) : value}</dd>
              </div>)}
            </dl>
          </details>
          <OfferHistory offerId={offer.offer_id} userId={user?.id} />
          {offer.reviews.map((review) => <p key={review.role} className="break-words text-sm">{review.role}: {review.note}</p>)}
          {(["finance", "compliance"] as const).filter((role) => data.roles.includes(role) && offer.author_id !== user?.id
            && !offer.reviews.some((review) => review.role === role)).map((role) => <form key={role} className="flex flex-wrap items-end gap-2"
              onSubmit={form((values) => run("xixlv_review_offer", { p_offer: offer.offer_id, p_version: offer.version,
                p_role: role, p_approved: read(values, "decision") === "approve", p_note: read(values, "note") }))}>
              <Field name="note" label={`${role} review evidence or rationale`} />
              <label className="text-sm">Decision<select name="decision" className={selectClass}>
                <option value="approve">Approve version</option><option value="reject">Request changes</option>
              </select></label>
              <Button disabled={change.isPending}>Record review</Button>
            </form>)}
        </article>)}
      </Panel>
      {(data.super || data.roles.includes("auditor")) && <Panel title="Audit history">
        {data.audit.length === 0 && <p className="text-sm text-muted-foreground">No audit events.</p>}
        <ul className="divide-y">{data.audit.map((item) => <li key={item.id} className="break-all py-2 text-sm">
          <p>{localDate(item.created_at)} | {item.action.replace(/_/g, " ")}</p>
          <p className="text-xs text-muted-foreground">Actor {item.actor_id} | Record {item.target_id} | {JSON.stringify(item.details)}</p>
        </li>)}</ul>
      </Panel>}
    </>}
  </main>;
}

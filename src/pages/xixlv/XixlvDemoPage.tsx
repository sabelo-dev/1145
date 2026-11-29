import XixlvSandbox from "./XixlvSandbox";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { hundredths, xixlvRpc, zar, type Preview, type RateKind } from "@/services/xixlv";

const selectClass = "mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm";

export default function XixlvDemoPage() {
  const [rateKind, setRateKind] = useState<RateKind>("annual_simple");
  const preview = useMutation({
    mutationFn: async (form: FormData) => {
      const rate = hundredths(String(form.get("rate")));
      if (BigInt(rate) > 1000000n) throw new Error("Enter a lower illustration rate.");
      return xixlvRpc<Preview>("xixlv_preview_return", {
        p_principal: hundredths(String(form.get("principal"))),
        p_rate_bps: Number(rate), p_days: Number(form.get("days")), p_rate_kind: rateKind, p_funding_date: String(form.get("funding_date") ?? "") || null,
      });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    preview.mutate(new FormData(event.currentTarget));
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">XIXLV financing demo</h1>
          <p className="mt-2 text-muted-foreground">Synthetic product and borrower. Applications and payments are unavailable.</p>
        </div>
        <Button asChild variant="outline"><Link to="/xixlv/workspace">Staff workspace</Link></Button>
      </header>
      <Card>
        <CardHeader><CardTitle>Sample apparel batch</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>Illustrative borrower: Demo Apparel Trading</p>
          <p>The example uses a fixed contractual return and a single maturity payment. Product sales do not change the contractual obligation. The borrower may fail to repay.</p>
          <p>No guarantee or capital protection is represented.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Return illustration</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm">Principal (ZAR)<Input className="mt-1" name="principal" inputMode="decimal" defaultValue="10000" required /></label>
            <label className="text-sm">Term<select name="days" className={selectClass}>
              {[30, 60, 90].map((days) => <option key={days} value={days}>{days} calendar days</option>)}
            </select></label>
            <label className="text-sm">Rate type<select value={rateKind} className={selectClass} onChange={(event) => setRateKind(event.target.value as RateKind)}>
              <option value="annual_simple">Annual simple interest</option>
              <option value="fixed_term">Total return over the selected term</option>
            </select></label>
            <label className="text-sm">{rateKind === "annual_simple" ? "Annual rate (%)" : "Total return over the term (%)"}
              <Input className="mt-1" name="rate" inputMode="decimal" defaultValue="12" required />
            </label>
            <label className="text-sm">Illustrative funding date (Johannesburg)
              <Input className="mt-1" type="date" name="funding_date" />
            </label>
            <Button className="justify-self-start" disabled={preview.isPending}>Calculate illustration</Button>
          </form>
          {preview.isError && <p className="mt-3 text-destructive" role="alert">{preview.error.message}</p>}
          {preview.data && <div className="mt-4 rounded-md bg-muted p-4 text-sm" aria-live="polite">
            <p>Principal {zar(preview.data.principal_cents)}</p>
            <p>Contractual interest {zar(preview.data.interest_cents)}</p>
            <p className="font-semibold">Illustrative maturity amount {zar(preview.data.maturity_cents)}</p>
            {preview.data.maturity_date && <p>Illustrative maturity date {preview.data.maturity_date}</p>}
            <p className="mt-2">Simple annualised equivalent {(Number(preview.data.annual_bps) / 100).toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}%</p>
            <p>This comparison assumes no compounding or reinvestment.</p>
          </div>}
        </CardContent>
      </Card>
      <XixlvSandbox />
    </main>
  );
}

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { hundredths, localDate, xixlvRpc, zar } from "@/services/xixlv";

interface Position {
  id: string;
  term_days: number;
  principal_cents: string;
  maturity_cents: string;
  repaid_cents: string;
  funding_date: string;
  maturity_date: string;
  expires_at: string;
  funded_at: string | null;
  agreement_hash: string;
}

function Repayment({ position, maximum, onChange }: { position: Position; maximum: bigint; onChange: () => Promise<unknown> }) {
  const [value, setValue] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const repayment = useMutation({
    mutationFn: () => xixlvRpc("xixlv_demo_repay", {
      p_id: position.id, p_request: requestId, p_cents: hundredths(value),
    }),
    onSuccess: async () => {
      setValue("");
      setRequestId(crypto.randomUUID());
      await onChange();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    repayment.mutate();
  };

  return <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
    <label className="text-sm">Mock repayment (ZAR)
      <Input className="mt-1" value={value} onChange={(event) => {
        setValue(event.target.value);
        setRequestId(crypto.randomUUID());
      }} inputMode="decimal" required disabled={repayment.isPending} />
    </label>
    <Button variant="outline" disabled={repayment.isPending}>Record mock repayment</Button>
    <p className="basis-full text-xs text-muted-foreground">Remaining obligation {zar(maximum.toString())}</p>
    {repayment.isError && <p className="basis-full text-sm text-destructive" role="alert">{repayment.error.message}</p>}
  </form>;
}

export default function XixlvSandbox() {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["xixlv-demo-portfolio", user?.id];
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const portfolio = useQuery({ queryKey: key, queryFn: () => xixlvRpc<Position[]>("xixlv_demo_portfolio") });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const reserve = useMutation({
    mutationFn: (form: FormData) => xixlvRpc<string>("xixlv_demo_reserve", {
      p_request: requestId, p_term: Number(form.get("term")), p_principal: hundredths(String(form.get("amount"))),
    }),
    onSuccess: async () => {
      setRequestId(crypto.randomUUID());
      await refresh();
    },
  });
  const confirm = useMutation({
    mutationFn: (position: Position) => xixlvRpc("xixlv_demo_confirm", {
      p_id: position.id, p_hash: position.agreement_hash,
    }),
    onSuccess: refresh,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    reserve.mutate(new FormData(event.currentTarget));
  };

  return <Card>
    <CardHeader><CardTitle>Simulated portfolio</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">Try 30, 60, or 90 days at 12% annual simple interest. The three terms share a mock R100,000 batch per account. This exercise creates no agreement or payment.</p>
      <form onSubmit={submit} onChange={() => setRequestId(crypto.randomUUID())} className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Mock principal (R100 to R50,000)<Input className="mt-1" name="amount" inputMode="decimal" required disabled={reserve.isPending} /></label>
        <label className="text-sm">Term<select name="term" className="mt-1 block h-10 rounded-md border bg-background px-3" disabled={reserve.isPending}>
          {[30, 60, 90].map((term) => <option key={term} value={term}>{term} days</option>)}
        </select></label>
        <Button disabled={reserve.isPending}>Reserve mock quote</Button>
      </form>
      {reserve.isError && <p role="alert" className="text-sm text-destructive">{reserve.error.message}</p>}
      {confirm.isError && <p role="alert" className="text-sm text-destructive">{confirm.error.message}</p>}
      {portfolio.isPending ? <p role="status">Loading simulation...</p>
        : portfolio.isError ? <p role="alert">Could not load the simulated portfolio.</p>
        : portfolio.data.length === 0 ? <p className="text-sm text-muted-foreground">No simulated positions yet.</p>
        : <ul className="space-y-3">{portfolio.data.map((position) => {
          const remaining = BigInt(position.maturity_cents) - BigInt(position.repaid_cents);
          const expired = Date.parse(position.expires_at) <= Date.now();
          return <li key={position.id} className="space-y-2 rounded-md border p-4">
            <p className="font-semibold">{zar(position.principal_cents)} | {position.term_days} days</p>
            <p className="text-sm">Mock funding date {position.funding_date} | Maturity {position.maturity_date} | Contractual amount {zar(position.maturity_cents)}</p>
            {position.funded_at ? <>
              <p className="text-sm">{remaining === 0n ? "Simulated repayment complete" : `Mock repayments recorded ${zar(position.repaid_cents)}`}</p>
              {remaining > 0n && <Repayment position={position} maximum={remaining} onChange={refresh} />}
            </> : <>
              <p className="text-sm">{expired ? "Reservation expired" : `Reservation expires ${localDate(position.expires_at)}`}</p>
              <details className="text-xs"><summary>Simulation terms fingerprint</summary><p className="break-all">{position.agreement_hash}</p></details>
              {!expired && <Button variant="outline" disabled={confirm.isPending} onClick={() => confirm.mutate(position)}>Confirm simulated funding</Button>}
            </>}
          </li>;
        })}</ul>}
    </CardContent>
  </Card>;
}

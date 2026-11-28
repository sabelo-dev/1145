import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { formatRand } from "@/services/refunds";

const marketplaceKey = ["admin", "marketplace-refund-exceptions"];
const rideKey = ["admin", "ride-payment-exceptions"];
const reasons: Record<string, string> = {
  order_closed: "Order already closed",
  amount_mismatch: "Amount mismatch",
  stock_hold_expired: "Stock hold expired",
  stock_unavailable: "Stock unavailable",
};

function RecordResolution({ ride, id, queryKey }: { ride?: boolean; id: string; queryKey: string[] }) {
  const client = useQueryClient();
  const [paid, setPaid] = useState(true);
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      const reference = String(form.get("reference") ?? "").trim();
      const result = ride ? await supabase.rpc("reconcile_ride_card_payment", {
        p_ride_id: id, p_paid: paid, p_provider_reference: reference || null, p_note: String(form.get("note") ?? "").trim(),
      }) : await supabase.rpc("record_marketplace_payment_refund", {
        p_provider_reference: id, p_refund_reference: reference,
      });
      if (result.error) throw result.error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(new FormData(event.currentTarget));
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2">
      {ride && <label className="text-sm">
        Provider result
        <select value={paid ? "paid" : "failed"} onChange={(event) => setPaid(event.target.value === "paid")}
          className="mt-1 block h-10 w-full rounded-md border bg-background px-3">
          <option value="paid">Payment confirmed</option>
          <option value="failed">No payment confirmed by PayFast</option>
        </select>
      </label>}
      <label className="text-sm">
        {ride ? "PayFast payment reference" : "PayFast refund reference"}
        <Input className="mt-1" name="reference" maxLength={160} required={!ride || paid} />
      </label>
      {ride && <label className="text-sm sm:col-span-2">
        Evidence checked in PayFast
        <Input className="mt-1" name="note" maxLength={500} required />
      </label>}
      <Button variant="outline" type="submit" className="self-end justify-self-start" disabled={mutation.isPending}>
        {mutation.isPending ? "Recording..." : ride ? "Record checked result" : "Record refund"}
      </Button>
      {mutation.isError && <p role="alert" className="text-sm text-destructive sm:col-span-2">Could not record the result. Check the details and try again.</p>}
    </form>
  );
}

export default function PaymentExceptions() {
  const refunds = useQuery({
    queryKey: marketplaceKey,
    queryFn: async () => {
      const { data, error } = await supabase.from("marketplace_payfast_receipts")
        .select("provider_reference,order_id,amount,reason").eq("outcome", "refund_due").is("refunded_at", null)
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });
  const rides = useQuery({
    queryKey: rideKey,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_ride_card_payment_exceptions");
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader><CardTitle>Marketplace payments to refund</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {refunds.isPending ? <p role="status">Loading exceptions...</p>
            : refunds.isError ? <p role="alert">Could not load marketplace payment exceptions.</p>
            : refunds.data.length === 0 ? <p className="text-sm text-muted-foreground">No outstanding marketplace refunds.</p>
            : <>
              <p className="text-sm text-muted-foreground">Refund the payment in PayFast, then record its refund reference here.</p>
              {refunds.data.map((row) => (
                <div key={row.provider_reference} className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-medium">{formatRand(row.amount)} · {reasons[row.reason ?? ""] || "Payment exception"}</p>
                  <p className="break-all text-xs text-muted-foreground">Order {row.order_id} · Payment {row.provider_reference}</p>
                  <RecordResolution id={row.provider_reference} queryKey={marketplaceKey} />
                </div>
              ))}
            </>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Ride card payment exceptions</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {rides.isPending ? <p role="status">Loading exceptions...</p>
            : rides.isError ? <p role="alert">Could not load ride card payment exceptions.</p>
            : rides.data.length === 0 ? <p className="text-sm text-muted-foreground">No ride card charges awaiting review.</p>
            : <>
              <p className="text-sm text-muted-foreground">Verify each result in PayFast before recording it. Look up the payment by the ride ID.</p>
              {rides.data.map((row) => (
                <div key={row.ride_id} className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-medium">{formatRand(row.amount)} · {row.state === "unknown" ? "Unconfirmed charge" : "Stale attempt"}</p>
                  <p className="break-all text-xs text-muted-foreground">Ride {row.ride_id} · {new Date(row.created_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}</p>
                  <RecordResolution ride id={row.ride_id} queryKey={rideKey} />
                </div>
              ))}
            </>}
        </CardContent>
      </Card>
    </div>
  );
}

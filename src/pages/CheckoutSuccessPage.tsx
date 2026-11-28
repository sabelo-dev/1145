import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { track } from "@/lib/analytics";
import { plausibleEvent } from "@/lib/plausible";

export default function CheckoutSuccessPage() {
  const [searchParams] = useSearchParams();
  const orderId = searchParams.get("order_id");
  const { user, isLoading: authLoading } = useAuth();
  const { clearCart } = useCart();
  const order = useQuery({
    queryKey: ["checkout-return", user?.id, orderId],
    enabled: !!user && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id,status,payment_status,total,created_at")
        .eq("id", orderId!).eq("user_id", user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) => query.state.data?.status === "pending" ? 5_000 : false,
  });
  const paid = order.data?.payment_status === "paid";
  const cancelled = order.data?.status === "cancelled";

  useEffect(() => {
    if (!paid || !user || !order.data) return;
    const confirmed = order.data;
    clearCart();
    try {
      const key = `1145:order-tracked:${confirmed.id}`;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // Analytics must never prevent the order confirmation.
    }
    track("checkout_return", { order_id: confirmed.id });
    void Promise.resolve(supabase.from("orders").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).eq("payment_status", "paid").lt("created_at", confirmed.created_at))
      .then(({ count, error }) => {
        if (error) return;
        plausibleEvent(count === 0 ? "First Order" : "Repeat Order", {
          props: { order_number: (count ?? 0) + 1, buyer: "account" },
          revenue: { amount: Number(confirmed.total), currency: "ZAR" },
        });
      });
  }, [paid, user, order.data, clearCart]);

  const pending = authLoading || (!!user && !!orderId && (order.isPending || order.data?.status === "pending"));
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <Card>
        <CardContent className="space-y-4 p-8 text-center" aria-live="polite">
          <h1 className="text-2xl font-bold">
            {paid ? "Order confirmed" : cancelled ? "Order cancelled" : pending ? "Confirming payment" : "Check your order status"}
          </h1>
          <p className="text-muted-foreground">
            {paid ? "Your payment was confirmed. Follow the order from your account."
              : cancelled ? "If you were charged, contact support with your order number."
              : pending ? "We are waiting for confirmation from the payment provider. You can also check your orders."
              : "Sign in to view the latest payment and order status in your account."}
          </p>
          {order.data && <p className="break-all text-xs text-muted-foreground">Order {order.data.id}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild><Link to="/account">View orders</Link></Button>
            <Button asChild variant="outline"><Link to="/shop">Continue shopping</Link></Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

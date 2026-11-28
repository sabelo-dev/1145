
import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { XCircle, ArrowLeft } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const CheckoutCancelPage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const orderId = params.get("order_id");
  const [releaseStatus, setReleaseStatus] = useState<"ready" | "working" | "released" | "error">("ready");

  async function releaseOrder() {
    if (!orderId || !user) return;
    setReleaseStatus("working");
    const { data, error } = await supabase.rpc("customer_cancel_order", { p_order_id: orderId });
    setReleaseStatus(error || !(data as { success?: boolean })?.success ? "error" : "released");
  }

  return (
    <div className="min-h-screen bg-gray-50 py-12">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <Card className="text-center">
          <CardContent className="p-8">
            <XCircle className="h-16 w-16 text-red-500 mx-auto mb-6" />
            
            <h1 className="text-3xl font-bold text-gray-900 mb-4">
              Payment Cancelled
            </h1>
            
            <p className="text-lg text-gray-600 mb-8">
              You left PayFast before this page could confirm payment. Check your orders if you were charged.
            </p>

            <div className="bg-gold/10 border border-gold/10 rounded-lg p-4 mb-8">
              <p className="text-sm text-gold">
                Your items are still in your cart. You can continue with your purchase or modify your order.
              </p>
            </div>

            {orderId && user && releaseStatus !== "released" && (
              <Button variant="outline" className="mb-4" onClick={releaseOrder} disabled={releaseStatus === "working"}>
                {releaseStatus === "working" ? "Cancelling..." : "Cancel pending order and release stock"}
              </Button>
            )}
            {releaseStatus === "released" && <p role="status" className="mb-4">The pending order was cancelled.</p>}
            {releaseStatus === "error" && <p role="alert" className="mb-4">Could not cancel this order. Check its status in your account.</p>}
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button
                onClick={() => navigate("/checkout")}
                className="bg-wwe-navy hover:bg-wwe-navy/90"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Checkout
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/shop")}
              >
                Continue Shopping
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default CheckoutCancelPage;

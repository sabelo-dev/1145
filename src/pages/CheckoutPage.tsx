
import React, { useEffect, useState } from "react";
import { Link, useNavigate, Navigate, useLocation } from "react-router-dom";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import CheckoutForm from "@/components/checkout/CheckoutForm";
import OrderSummary from "@/components/checkout/OrderSummary";
import type { AppliedPromo } from "@/components/checkout/PromoCodePanel";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CircleHelp, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { track } from "@/lib/analytics";
import { withRedirect } from "@/lib/authRedirect";

const CheckoutPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { cart, refreshPrices } = useCart();
  const { user } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  // Shared so the form and the order summary show the same total.
  const [promo, setPromo] = useState<AppliedPromo | null>(null);

  useEffect(() => {
    if (cart.items.length) track("checkout_start", { items: cart.items.length });
    void refreshPrices();
    // Once per visit to checkout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) {
    return <Navigate to={withRedirect("/login", location.pathname)} replace />;
  }


  if (!cart?.items?.length) {
    return (
      <div className="min-h-screen bg-background py-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center py-20">
            <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center mx-auto mb-6">
              <ShieldCheck className="h-10 w-10 text-muted-foreground" />
            </div>
            <h1 className="text-2xl font-bold text-foreground mb-3">Your cart is empty</h1>
            <p className="text-muted-foreground mb-8 max-w-sm mx-auto">
              Add some items to your cart before checking out.
            </p>
            <Button onClick={() => navigate("/shop")} className="rounded-xl px-6">
              Continue Shopping
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const steps = [
    { label: "Cart", done: true },
    { label: "Details", done: false, active: true },
    { label: "Payment", done: false },
  ];

  const activeStep = Math.max(0, steps.findIndex((step) => step.active));

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      {/* Not sticky: the site header already is, and this bar slid underneath it. */}
      <div className="border-b bg-card/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate(-1)}
                className="rounded-lg"
              >
                <ArrowLeft className="h-4 w-4 mr-1" />
                Back
              </Button>
              <h1 className="text-xl font-bold text-foreground">Checkout</h1>
            </div>

            {/* Progress: a compact "Step 2 of 3" on phones, the full track from md up */}
            <p className="text-sm font-medium text-muted-foreground md:hidden">
              Step {activeStep + 1} of {steps.length}
              <span className="sr-only">: {steps[activeStep].label}</span>
            </p>
            <ol aria-label="Checkout progress" className="hidden md:flex items-center gap-2">
              {steps.map((step, i) => (
                <li key={step.label} className="flex items-center gap-2" aria-current={step.active ? "step" : undefined}>
                  <div className="flex items-center gap-1.5">
                    <div aria-hidden className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      step.done ? "bg-primary text-primary-foreground" :
                      step.active ? "bg-primary/10 text-primary border-2 border-primary" :
                      "bg-muted text-muted-foreground"
                    }`}>
                      {step.done ? "✓" : i + 1}
                    </div>
                    <span className={`text-xs font-medium ${step.active ? "text-foreground" : "text-muted-foreground"}`}>
                      {step.label}
                      {step.done && <span className="sr-only"> (completed)</span>}
                    </span>
                  </div>
                  {i < steps.length - 1 && (
                    <div aria-hidden className={`w-8 h-0.5 ${step.done ? "bg-primary" : "bg-border"}`} />
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="lg:grid lg:grid-cols-5 lg:gap-x-10">
          {/* Form - 3 cols */}
          <div className="lg:col-span-3">
            <CheckoutForm
              isProcessing={isProcessing}
              setIsProcessing={setIsProcessing}
              promo={promo}
              onPromoChange={setPromo}
            />
          </div>

          {/* Summary - 2 cols */}
          <div className="mt-10 lg:mt-0 lg:col-span-2">
            <div className="lg:sticky lg:top-24 space-y-4">
              <Card className="border-border/50 shadow-sm rounded-xl overflow-hidden">
                <CardContent className="p-5">
                  <OrderSummary promo={promo} />
                </CardContent>
              </Card>

              {/* Help within reach while paying: policies and support, not slogans */}
              <ul className="grid grid-cols-3 gap-3">
                {[
                  { icon: Truck, label: "Delivery info", to: "/shipping" },
                  { icon: RotateCcw, label: "Returns policy", to: "/returns" },
                  { icon: CircleHelp, label: "Contact support", to: "/contact" },
                ].map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      target="_blank"
                      rel="noopener"
                      className="flex h-full flex-col items-center rounded-xl border border-border/30 bg-muted/50 p-3 text-center transition-colors hover:bg-surface-hover"
                    >
                      <item.icon className="mb-1 h-4 w-4 text-primary" aria-hidden />
                      <span className="text-xs font-medium text-foreground">{item.label}</span>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CheckoutPage;

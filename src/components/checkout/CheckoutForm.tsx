
import React, { useState, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import { getAppUrl } from "@/lib/appUrl";
import { paymentReturnUrl, submitPayFastForm } from "@/lib/payments";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import ShippingForm from "./ShippingForm";
import PaymentMethodSelector from "./PaymentMethodSelector";
import { supabase } from "@/integrations/supabase/client";
import { calculateShipping } from "@/utils/shippingCalculator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import UCoinPayPanel from "./UCoinPayPanel";
import PromoCodePanel, { type AppliedPromo } from "./PromoCodePanel";
import { UCOIN_RAND_VALUE } from "@/types/ucoin";
import { useNavigate } from "react-router-dom";
import { growthSessionId } from "@/lib/analytics";

const checkoutSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  address: z.string().min(1, "Address is required"),
  city: z.string().min(1, "City is required"),
  postalCode: z.string().min(1, "Postal code is required"),
  phone: z.string().min(1, "Phone number is required"),
  paymentMethod: z.enum(["cc", "ef", "mp", "mc", "sc", "ss"], {
    required_error: "Please select a payment method",
  }),
});

type CheckoutFormValues = z.infer<typeof checkoutSchema>;

interface SavedAddress {
  id: string;
  label: string;
  name: string;
  street: string;
  city: string;
  province: string;
  postal_code: string;
  country: string;
  phone: string | null;
  is_default: boolean;
}

interface CheckoutFormProps {
  isProcessing: boolean;
  setIsProcessing: (processing: boolean) => void;
  promo: AppliedPromo | null;
  onPromoChange: (promo: AppliedPromo | null) => void;
}

const CheckoutForm: React.FC<CheckoutFormProps> = ({
  isProcessing,
  setIsProcessing,
  promo,
  onPromoChange,
}) => {
  const { cart, clearCart } = useCart();
  const { user } = useAuth();
  const { toast } = useToast();
  const [shippingCost, setShippingCost] = useState<number>(0);
  const [loadingShipping, setLoadingShipping] = useState(true);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [ucoinToApply, setUcoinToApply] = useState<number>(0);
  const navigate = useNavigate();

  const form = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      email: user?.email || "",
      firstName: "",
      lastName: "",
      address: "",
      city: "",
      postalCode: "",
      phone: "",
      paymentMethod: "cc",
    },
  });

  // Fetch user profile and saved addresses
  useEffect(() => {
    const loadUserData = async () => {
      if (!user?.id) return;

      const [profileResult, addressesResult] = await Promise.all([
        supabase.from("profiles").select("name, email, phone").eq("id", user.id).maybeSingle(),
        supabase.from("user_addresses").select("*").eq("user_id", user.id).order("is_default", { ascending: false }),
      ]);

      // Set email and name from profile
      if (profileResult.data) {
        const profile = profileResult.data;
        form.setValue("email", profile.email || user.email || "");
        if (profile.phone) form.setValue("phone", profile.phone);

        // Split name into first/last
        if (profile.name) {
          const parts = profile.name.trim().split(/\s+/);
          if (parts.length >= 2) {
            form.setValue("firstName", parts.slice(0, -1).join(" "));
            form.setValue("lastName", parts[parts.length - 1]);
          } else {
            form.setValue("firstName", parts[0]);
          }
        }
      }

      // Load saved addresses
      if (addressesResult.data && addressesResult.data.length > 0) {
        setSavedAddresses(addressesResult.data);
        // Auto-select default address
        const defaultAddr = addressesResult.data.find((a) => a.is_default) || addressesResult.data[0];
        if (defaultAddr) {
          setSelectedAddressId(defaultAddr.id);
          applyAddress(defaultAddr);
        }
      }
    };

    loadUserData();
  }, [user?.id]);

  const applyAddress = (addr: SavedAddress) => {
    form.setValue("address", addr.street);
    form.setValue("city", addr.city);
    form.setValue("postalCode", addr.postal_code);
    if (addr.phone) form.setValue("phone", addr.phone);
    // Split address name into first/last if it has parts
    if (addr.name) {
      const parts = addr.name.trim().split(/\s+/);
      if (parts.length >= 2) {
        form.setValue("firstName", parts.slice(0, -1).join(" "));
        form.setValue("lastName", parts[parts.length - 1]);
      }
    }
  };

  const handleAddressChange = (addressId: string) => {
    setSelectedAddressId(addressId);
    if (addressId === "new") return; // User wants to type manually
    const addr = savedAddresses.find((a) => a.id === addressId);
    if (addr) applyAddress(addr);
  };

  // Calculate shipping cost when cart changes
  useEffect(() => {
    const fetchShippingCost = async () => {
      if (cart?.subtotal !== undefined) {
        setLoadingShipping(true);
        const cartItems = cart.items.map(item => ({
          productId: item.productId,
          productType: item.productType
        }));
        const cost = await calculateShipping(cart.subtotal, cartItems);
        setShippingCost(cost);
        setLoadingShipping(false);
      }
    };
    
    fetchShippingCost();
  }, [cart?.subtotal, cart?.items]);

  // Display-only: the edge function prices the order itself.
  const orderTotal = Math.max((cart?.subtotal || 0) * 1.15 + shippingCost - (promo?.savings ?? 0), 0);
  // A promo can shrink the total below UCoin already entered.
  const ucoinApplied = Math.min(ucoinToApply, Math.ceil(Math.round(orderTotal * 100) / (UCOIN_RAND_VALUE * 100)));

  const checkoutRequest = useRef<{ fingerprint: string; id: string }>();

  const onSubmit = async (values: CheckoutFormValues) => {
    if (!cart?.items?.length) {
      toast({
        variant: "destructive",
        title: "Cart is empty",
        description: "Please add items to your cart before checking out.",
      });
      return;
    }

    setIsProcessing(true);

    try {
      if (["cc", "ef", "mp", "mc", "sc", "ss"].includes(values.paymentMethod)) {
        const fingerprint = JSON.stringify([values, cart.items.map(({ productId, quantity, variationId }) =>
          [productId, variationId, quantity]), ucoinApplied, promo?.code]);
        if (checkoutRequest.current?.fingerprint !== fingerprint) {
          checkoutRequest.current = { fingerprint, id: crypto.randomUUID() };
        }
        const { data: paymentData, error } = await supabase.functions.invoke("payfast-payment", {
          // The edge function prices the cart itself; totals here are display-only.
          body: {
            checkoutRequestId: checkoutRequest.current.id,
            itemName: `Order for ${cart.items.length} items`,
            returnUrl: paymentReturnUrl("/checkout/success"),
            cancelUrl: paymentReturnUrl("/checkout/cancel"),
            customerEmail: values.email,
            customerFirstName: values.firstName,
            customerLastName: values.lastName,
            paymentMethod: values.paymentMethod,
            ucoinToApply: ucoinApplied,
            promoCode: promo?.code,
            // Lets the server log the purchase against this visit's funnel.
            growthSessionId: growthSessionId(),
            shippingAddress: {
              name: `${values.firstName} ${values.lastName}`,
              street: values.address,
              city: values.city,
              postal_code: values.postalCode,
              phone: values.phone,
            },
            cartItems: cart.items.map(item => ({
              productId: item.productId,
              quantity: item.quantity,
              variationId: item.variationId,
            })),
          },
        });

        if (error) {
          console.error("PayFast edge function error:", error);
          throw new Error(error.message || "Failed to create payment");
        }

        if (!paymentData) {
          throw new Error("No response from payment gateway");
        }

        if (paymentData?.success && paymentData?.alreadyPaid) {
          navigate(`/checkout/success?order_id=${encodeURIComponent(paymentData.orderId)}`);
          return;
        }

        if (paymentData?.success && paymentData?.paidWithUcoin) {
          clearCart();
          toast({
            title: "Order paid with UCoin",
            description: "Your UCoin covered this order in full. We are preparing it now.",
          });
          navigate(`/checkout/success?order_id=${encodeURIComponent(paymentData.orderId)}`);
          return;
        }

        if (paymentData?.error) {
          checkoutRequest.current = undefined;
          throw new Error(paymentData.error);
        }

        if (paymentData?.success && paymentData?.formData) {
          await submitPayFastForm(paymentData.action, paymentData.formData);
        } else {
          throw new Error("No payment data received");
        }
      } else {
        toast({
          title: "Payment method not implemented",
          description: "This payment method is not yet available.",
        });
      }
    } catch (error) {
      console.error("Checkout error:", error);
      toast({
        variant: "destructive",
        title: "Checkout failed",
        description: error instanceof Error ? error.message : "An error occurred during checkout",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        {savedAddresses.length > 0 && (
          <div className="space-y-2">
            <Label>Shipping Address</Label>
            <Select value={selectedAddressId} onValueChange={handleAddressChange}>
              <SelectTrigger>
                <SelectValue placeholder="Select a saved address" />
              </SelectTrigger>
              <SelectContent>
                {savedAddresses.map((addr) => (
                  <SelectItem key={addr.id} value={addr.id}>
                    {addr.label} — {addr.street}, {addr.city} {addr.postal_code}
                  </SelectItem>
                ))}
                <SelectItem value="new">Enter a new address</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        <div>
          <h2 className="text-lg font-medium text-foreground mb-4">Contact & Shipping Information</h2>
          <ShippingForm control={form.control} />
        </div>

        <PromoCodePanel promo={promo} onChange={onPromoChange} />

        <div>
          <UCoinPayPanel
            total={orderTotal}
            ucoinToApply={ucoinApplied}
            onChange={setUcoinToApply}
          />
        </div>

        <div>
          <h2 className="text-lg font-medium text-foreground mb-4">Payment Method</h2>
          <PaymentMethodSelector control={form.control} />
        </div>

        {cart.items.some((i) => i.preorder) && (
          <p className="rounded-lg border border-border bg-surface-muted p-3 text-sm text-text-secondary">
            Your cart includes pre-order items. They're paid in full now and your order is only placed once payment
            succeeds. Pre-order items ship as soon as they're restocked.
          </p>
        )}

        <Button
          type="submit"
          className="w-full bg-wwe-navy hover:bg-wwe-navy/90"
          disabled={isProcessing || loadingShipping}
        >
          {isProcessing ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Processing...
            </>
          ) : loadingShipping ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Calculating shipping...
            </>
          ) : (
            `Complete Order - R${Math.max(orderTotal - ucoinApplied * UCOIN_RAND_VALUE, 0).toFixed(2)}`
          )}
        </Button>
      </form>
    </Form>
  );
};

export default CheckoutForm;

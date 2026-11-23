import React, { createContext, useState, useContext, useEffect, useCallback, useMemo, useRef } from "react";
import { CartItem, Cart } from "@/types";
import { track } from "@/lib/analytics";
import { fetchUnitPrices, repriceItems } from "@/lib/cartPrices";
import { useToast } from "@/components/ui/use-toast";

interface CartContextType {
  cart: Cart;
  addToCart: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  removeFromCart: (productId: string, variationId?: string) => void;
  updateQuantity: (productId: string, quantity: number, variationId?: string) => void;
  clearCart: () => void;
  /** Brings saved cart lines up to the prices the server will charge now. */
  refreshPrices: () => Promise<void>;
  isCartOpen: boolean;
  setIsCartOpen: (isOpen: boolean) => void;
  toggleCart: () => void;
  setCartOpen: (isOpen: boolean) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cart, setCart] = useState<Cart>(() => {
    const storedCart = localStorage.getItem("wweCart");
    return storedCart ? JSON.parse(storedCart) : { items: [], subtotal: 0 };
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const { toast } = useToast();

  // Save cart to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem("wweCart", JSON.stringify(cart));
  }, [cart]);

  const addToCart = useCallback((item: Omit<CartItem, "quantity">, quantity = 1) => {
    const qty = Math.max(1, Math.floor(quantity));
    track("add_to_cart", { product: item.productId, quantity: qty });
    setCart(prevCart => {
      const existingItemIndex = prevCart.items.findIndex(
        cartItem =>
          cartItem.productId === item.productId &&
          cartItem.variationId === item.variationId
      );

      // Never mutate previous state: the updater can run twice in StrictMode.
      const newItems = existingItemIndex > -1
        ? prevCart.items.map((i, idx) =>
            idx === existingItemIndex ? { ...i, preorder: item.preorder, quantity: i.quantity + qty } : i)
        : [...prevCart.items, { ...item, quantity: qty }];

      const subtotal = newItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      return { items: newItems, subtotal };
    });

    const displayName = item.variationAttributes
      ? `${item.name} (${Object.values(item.variationAttributes).join(', ')})`
      : item.name;
    toast({
      title: item.preorder ? "Pre-order added" : "Item Added",
      description: item.preorder
        ? `${displayName} is out of stock — pay now to reserve it; it ships when restocked.`
        : `${displayName} has been added to your cart.`,
    });
  }, [toast]);

  // A cart line is a product + option (e.g. colour); match both so one colour
  // doesn't change the others.
  const removeFromCart = useCallback((productId: string, variationId?: string) => {
    setCart(prevCart => {
      const newItems = prevCart.items.filter(item => !(item.productId === productId && item.variationId === variationId));
      const subtotal = newItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      return { items: newItems, subtotal };
    });

    toast({
      title: "Item Removed",
      description: "The item has been removed from your cart.",
    });
  }, [toast]);

  const updateQuantity = useCallback((productId: string, quantity: number, variationId?: string) => {
    if (quantity < 1) {
      removeFromCart(productId, variationId);
      return;
    }

    setCart(prevCart => {
      const newItems = prevCart.items.map(item =>
        item.productId === productId && item.variationId === variationId ? { ...item, quantity } : item
      );
      const subtotal = newItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      return { items: newItems, subtotal };
    });
  }, [removeFromCart]);

  const clearCart = useCallback(() => {
    setCart({ items: [], subtotal: 0 });
    toast({
      title: "Cart Cleared",
      description: "All items have been removed from your cart.",
    });
  }, [toast]);

  // A saved cart can be days old; show today's prices, not the ones from when it was filled.
  const itemsRef = useRef(cart.items);
  itemsRef.current = cart.items;
  const refreshPrices = useCallback(async () => {
    if (itemsRef.current.length === 0) return;
    const prices = await fetchUnitPrices(itemsRef.current).catch(() => null);
    if (!prices) return; // Offline: keep what is shown. The server prices the order anyway.
    setCart(prev => {
      const items = repriceItems(prev.items, prices);
      return items === prev.items ? prev : { items, subtotal: items.reduce((sum, i) => sum + i.price * i.quantity, 0) };
    });
  }, []);

  useEffect(() => { void refreshPrices(); }, [refreshPrices]);

  const toggleCart = useCallback(() => {
    setIsCartOpen(prev => !prev);
  }, []);

  const setCartOpen = useCallback((isOpen: boolean) => {
    setIsCartOpen(isOpen);
  }, []);

  const value = useMemo(() => ({
    cart,
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    refreshPrices,
    isCartOpen,
    setIsCartOpen,
    toggleCart,
    setCartOpen,
  }), [cart, addToCart, removeFromCart, updateQuantity, clearCart, refreshPrices, isCartOpen, toggleCart, setCartOpen]);

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
};

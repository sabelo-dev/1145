import { unitPrice, type DealPrice } from "../../supabase/functions/_shared/unitPrice.ts";

interface PricedItem {
  productId: string;
  variationId?: string;
  price: number;
}

const key = (productId: string, variationId?: string) => `${productId}:${variationId ?? ""}`;

/** Current unit price of each cart line, worked out the way the server charges it. */
export async function fetchUnitPrices(items: PricedItem[]): Promise<Map<string, number>> {
  // Loaded here so the pure helpers can be tested without the Supabase client.
  const { supabase } = await import("@/integrations/supabase/client");
  const ids = [...new Set(items.map((i) => i.productId))];
  const now = new Date().toISOString();
  const [products, variations, deals] = await Promise.all([
    supabase.from("products").select("id, price").in("id", ids),
    supabase.from("product_variations").select("id, product_id, price").in("product_id", ids),
    supabase.from("flash_deals").select("product_id, flash_price, discount_value")
      .in("product_id", ids).eq("is_active", true).lte("start_time", now).gt("end_time", now),
  ]);
  const error = products.error ?? variations.error ?? deals.error;
  if (error) throw error;
  return priceMap(items, products.data ?? [], variations.data ?? [], deals.data ?? []);
}

export function priceMap(
  items: PricedItem[],
  products: Array<{ id: string; price: number }>,
  variations: Array<{ id: string; product_id: string; price: number | null }>,
  deals: Array<DealPrice & { product_id: string }>,
): Map<string, number> {
  const prices = new Map<string, number>();
  for (const item of items) {
    const product = products.find((p) => p.id === item.productId);
    if (!product) continue; // No longer listed: checkout explains that itself.
    const variation = variations.find((v) => v.id === item.variationId && v.product_id === product.id);
    const price = unitPrice(product.price, variation?.price, deals.find((d) => d.product_id === product.id));
    if (price > 0) prices.set(key(item.productId, item.variationId), price);
  }
  return prices;
}

/** The same array when nothing changed, so callers can skip an update. */
export function repriceItems<T extends PricedItem>(items: T[], prices: Map<string, number>): T[] {
  let changed = false;
  const next = items.map((item) => {
    const price = prices.get(key(item.productId, item.variationId));
    if (price === undefined || price === item.price) return item;
    changed = true;
    return { ...item, price };
  });
  return changed ? next : items;
}

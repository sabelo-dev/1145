// What a customer pays for one unit of a product, before VAT. Used by the shop
// (through src/utils/pricingMarkup.ts) and by the payfast-payment function, so
// the price shown and the price charged are worked out by the same code.
//
// Stored product and variation prices are final listed prices: the platform
// markup is added once, when a merchant creates the product. Never add it here.

export interface DealPrice {
  flash_price?: number | string | null;
  discount_value?: number | string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The listed price of the chosen option (or the product), or the flash-deal price if that is lower. */
export function unitPrice(
  productPrice: number | string,
  variationPrice?: number | string | null,
  deal?: DealPrice | null,
): number {
  const base = Number(variationPrice) > 0 ? Number(variationPrice) : Number(productPrice);
  let price = round2(base);
  if (deal) {
    const flash = Number(deal.flash_price) || Number(productPrice) * (1 - Number(deal.discount_value) / 100);
    if (flash > 0) price = Math.min(price, round2(flash));
  }
  return price;
}

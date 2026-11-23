// The price shown in the shop must be the price the server charges: both use
// unitPrice(), and the platform markup is added only when a product is created.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { unitPrice } from "../supabase/functions/_shared/unitPrice.ts";
import { priceMap, repriceItems } from "../src/lib/cartPrices.ts";
import { applyPlatformMarkup } from "../src/utils/pricingMarkup.ts";

test("the stored price is charged as it is", () => {
  assert.equal(unitPrice(549), 549);
  assert.equal(unitPrice("549.90"), 549.9);
  assert.equal(unitPrice(549, 600), 600);
  assert.equal(unitPrice(549, 0), 549);
  assert.equal(unitPrice(549, null), 549);
});

test("a flash deal only ever lowers the price", () => {
  assert.equal(unitPrice(200, null, { flash_price: 150 }), 150);
  assert.equal(unitPrice(200, null, { flash_price: null, discount_value: 25 }), 150);
  assert.equal(unitPrice(200, null, { flash_price: 250 }), 200);
});

test("the markup is added once, then rounded up to a clean price", () => {
  assert.equal(applyPlatformMarkup(549), 580);
  assert.equal(unitPrice(applyPlatformMarkup(549)), 580);
  assert.equal(applyPlatformMarkup(549, 0), 549);
});

test("an old cart is brought up to the current prices", () => {
  const items = [
    { productId: "a", price: 580, quantity: 2 },
    { productId: "b", variationId: "b1", price: 90, quantity: 1 },
    { productId: "gone", price: 10, quantity: 1 },
  ];
  const prices = priceMap(items, [{ id: "a", price: 549 }, { id: "b", price: 80 }],
    [{ id: "b1", product_id: "b", price: 85 }], [{ product_id: "a", flash_price: 500 }]);
  const next = repriceItems(items, prices);
  assert.deepEqual(next.map((i) => i.price), [500, 85, 10]);
  assert.equal(next[0].quantity, 2);
  assert.equal(repriceItems(next, prices), next);
});

test("only code that creates products adds the markup", () => {
  const allowed = new Set(["pricingMarkup.ts", "ProductFormModal.tsx", "MerchantProducts.tsx"]);
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(e.name) && !allowed.has(e.name) && readFileSync(path, "utf8").includes("applyPlatformMarkup")) found.push(path);
    }
  };
  walk(join(import.meta.dirname, "../src"));
  walk(join(import.meta.dirname, "../supabase/functions"));
  assert.deepEqual(found, []);
});

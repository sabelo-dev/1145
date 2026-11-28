import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [buyer, finance, store, product, otherProduct, variation, digital] = Array.from({ length: 7 }, (_, n) => id(n + 1));
const line = (product_id: string, variation_id: string | null = null, is_preorder = false) =>
  ({ product_id, variation_id, store_id: store, quantity: 1, price: 100, is_preorder });

async function start(lines = [line(product)], requestId: string | null = null, intent = { cart: "initial" }) {
  const result = await db.query<{ id: string }>(
    "SELECT public.start_marketplace_checkout($1,100,'{}',NULL,0,'{}',$2,$3,$4) AS id",
    [buyer, JSON.stringify(lines), requestId, JSON.stringify(intent)],
  );
  return result.rows[0].id;
}

async function settle(order: string, reference: string | null, amount = 100) {
  const result = await db.query<{ result: { outcome: string; reason?: string } }>(
    "SELECT public.settle_marketplace_checkout($1,$2,$3) AS result", [order, reference, amount],
  );
  return result.rows[0].result;
}

function arm(order: string) {
  return db.query("SELECT public.arm_marketplace_checkout($1,'cc','{}')", [order]);
}

async function quantity(productId = product) {
  return (await db.query<{ quantity: number }>("SELECT quantity FROM public.products WHERE id = $1", [productId])).rows[0].quantity;
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = '${finance}'::uuid $$;
    CREATE TABLE public.orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, total numeric NOT NULL,
      shipping_address jsonb, promo_code text, promo_discount numeric, promotion_ids uuid[],
      status text, payment_method text, payment_status text, payment_gateway text,
      ucoin_spent integer NOT NULL DEFAULT 0, ucoin_value_zar numeric NOT NULL DEFAULT 0,
      updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE public.order_items (order_id uuid, product_id uuid, variation_id uuid, store_id uuid,
      quantity integer, price numeric, is_preorder boolean, status text, merchant_status text);
    CREATE TABLE public.products (id uuid PRIMARY KEY, store_id uuid, product_type text, quantity integer);
    CREATE TABLE public.product_variations (id uuid PRIMARY KEY, product_id uuid, quantity integer);
    CREATE TABLE public.order_events (order_id uuid, event_type text, status text, title text,
      description text, actor text, metadata jsonb);
    CREATE TABLE public.order_payment_attempts (order_id uuid, user_id uuid, gateway text, method text,
      amount numeric, status text, reference text, metadata jsonb);
    CREATE TABLE public.ucoin_wallets (user_id uuid PRIMARY KEY, balance integer, lifetime_spent integer, updated_at timestamptz);
    CREATE TABLE public.ucoin_transactions (user_id uuid, amount integer, type text, category text,
      description text, reference_id text, reference_type text);
    GRANT USAGE ON SCHEMA auth TO authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
  `);
  const migration = (name: string) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
  await db.exec(await migration("20261024100000_customer_cancel_order.sql"));
  await db.exec(await migration("20261129110000_marketplace_stock_and_payment.sql"));
  await db.query("INSERT INTO public.products VALUES ($1,$4,'physical',1),($2,$4,'physical',0),($3,$4,'downloadable',0)", [product, otherProduct, digital, store]);
  await db.query("INSERT INTO public.product_variations VALUES ($1,$2,1)", [variation, otherProduct]);
  await db.query("INSERT INTO public.ucoin_wallets VALUES ($1,1000,0,now())", [buyer]);
});

after(async () => { await db.close(); });

test("a shared stock hold blocks a second buyer and exact checkout replays reuse the hold", async () => {
  const request = id(20);
  const order = await start([line(product), line(digital), line(otherProduct, null, true), line(otherProduct, variation)], request);
  assert.equal(await quantity(), 0);
  assert.equal(await quantity(digital), 0);
  assert.equal((await db.query("UPDATE public.products SET quantity = quantity - 1 WHERE id = $1 AND quantity >= 1", [product])).affectedRows, 0);
  await assert.rejects(start(), { code: "LX001" });
  assert.equal(await start([line(product)], request), order);
  await assert.rejects(start([line(product)], request, { cart: "different" }), { code: "LX001" });
  assert.equal((await db.query("SELECT public.resume_marketplace_checkout($1,$2,$3)->>'order_id' AS id",
    [buyer, request, JSON.stringify({ cart: "initial" })])).rows[0].id, order);
  await arm(order);
  assert.equal((await settle(order, "receipt-1")).outcome, "paid");
  assert.equal((await settle(order, "receipt-1")).outcome, "duplicate");
  assert.equal((await settle(order, "receipt-2")).outcome, "refund_due");
  assert.equal(await quantity(), 0);
});

test("cancelled or expired checkouts release merchandise and UCoin once and cannot reopen", async () => {
  await db.query("UPDATE public.products SET quantity = 1 WHERE id = $1", [product]);
  const order = await start();
  await db.query("SELECT set_config('test.user',$1,false)", [buyer]);
  await db.query("SELECT public.redeem_ucoin_for_order($1,100)", [order]);
  await arm(order);
  await db.query("SELECT public.customer_cancel_order($1)", [order]);
  await db.query("SELECT public.customer_cancel_order($1)", [order]);
  assert.equal(await quantity(), 1);
  assert.equal((await settle(order, "late", 90)).outcome, "refund_due");
  assert.deepEqual((await db.query("SELECT status,payment_status FROM public.orders WHERE id = $1", [order])).rows,
    [{ status: "cancelled", payment_status: "cancelled" }]);
  assert.deepEqual((await db.query("SELECT balance,lifetime_spent FROM public.ucoin_wallets")).rows,
    [{ balance: 1000, lifetime_spent: 0 }]);
  const expired = await start();
  await arm(expired);
  await db.query("UPDATE public.marketplace_stock_holds SET expires_at = now() - interval '1 second' WHERE order_id = $1", [expired]);
  assert.deepEqual((await db.query("SELECT public.expire_marketplace_stock_holds() AS released")).rows, [{ released: 1 }]);
  assert.equal(await quantity(), 1);
  assert.equal((await settle(expired, "expired")).outcome, "refund_due");
});

test("legacy orders with insufficient stock record a refund without partially consuming stock", async () => {
  const oldOrder = id(21);
  await db.query("INSERT INTO public.orders(id,user_id,total,status,payment_status) VALUES ($1,$2,100,'pending','pending')", [oldOrder, buyer]);
  await db.query("INSERT INTO public.order_items(order_id,product_id,store_id,quantity) VALUES ($1,$2,$4,1),($1,$3,$4,1)",
    [oldOrder, product, otherProduct, store]);
  assert.deepEqual(await settle(oldOrder, "legacy"), { outcome: "refund_due", reason: "stock_unavailable" });
  assert.equal(await quantity(), 1);
  await db.exec("SET ROLE authenticated");
  await assert.rejects(db.query("SELECT public.record_marketplace_payment_refund('legacy','rf-1')"), { code: "42501" });
  await db.query("SELECT set_config('test.user',$1,false)", [finance]);
  await db.query("SELECT public.record_marketplace_payment_refund('legacy','rf-1')");
  await db.query("SELECT public.record_marketplace_payment_refund('legacy','rf-1')");
  assert.deepEqual((await db.query("SELECT refund_reference FROM public.marketplace_payfast_receipts WHERE provider_reference = 'legacy'")).rows,
    [{ refund_reference: "rf-1" }]);
  await db.exec("RESET ROLE");
});

test("fully UCoin-funded checkout consumes a hold without a PayFast receipt", async () => {
  const order = await start();
  await db.query("SELECT set_config('test.user',$1,false)", [buyer]);
  await db.query("SELECT public.redeem_ucoin_for_order($1,1000)", [order]);
  await arm(order);
  assert.equal((await settle(order, null, 0)).outcome, "paid");
  assert.equal(await quantity(), 0);
  assert.deepEqual((await db.query("SELECT count(*)::int AS count FROM public.marketplace_payfast_receipts WHERE order_id=$1", [order])).rows, [{ count: 0 }]);
});

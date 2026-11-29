import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [admin, author, finance, compliance, outsider, product, foreign, store, otherStore] =
  Array.from({ length: 9 }, (_, n) => id(n + 1));
const terms = {
  title: "Sample batch", borrower: "Demo entity", purpose: "Apparel", term_days: 30, rate_bps: 1200,
  rate_kind: "annual_simple", target_cents: 90000, minimum_cents: 5000, maximum_cents: 50000, minimum_viable_cents: 45000,
  open_at: "2026-11-29T10:00+02:00", close_at: "2026-12-29T10:00+02:00", eligibility: "Internal review",
  fees: "None", tax: "Pending assessment", withdrawal: "No early withdrawal", cancellation: "Review required",
  default_terms: "Review required", protection: "None", day_policy: "Use Johannesburg calendar days",
  supplier_evidence: "Quote A", agreement_ref: "Template A", disclosures: "Borrower default risk", cash_flow_evidence: "Forecast A",
};

async function user(uid: string, assurance = "aal2") {
  await db.query("SELECT set_config('test.uid',$1,false),set_config('test.aal',$2,false)", [uid, assurance]);
  await db.exec("SET ROLE authenticated");
}

async function rpc<T = unknown>(name: string, args: unknown[] = []) {
  return (await db.query<{ result: T }>(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) AS result`, args)).rows[0].result;
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE
      AS $$ SELECT jsonb_build_object('aal', current_setting('test.aal',true)) $$;
    CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 = '${admin}'::uuid $$;
    CREATE TABLE public.stores(id uuid PRIMARY KEY,slug text,merchant_id uuid);
    CREATE TABLE public.products(id uuid PRIMARY KEY,store_id uuid,name text,description text,category text,price numeric,
      quantity integer,updated_at timestamptz,status text,slug text);
    CREATE TABLE public.wishlists(user_id uuid,product_id uuid,PRIMARY KEY(user_id,product_id));
    CREATE TABLE public.product_images(id uuid,product_id uuid,image_url text,position integer);
    CREATE TABLE public.product_variations(id uuid,product_id uuid);
  `);
  await db.query("INSERT INTO auth.users VALUES ($1),($2),($3),($4),($5)", [admin, author, finance, compliance, outsider]);
  await db.query("INSERT INTO public.stores VALUES($1,'xixlv',$3),($2,'other',$3)", [store, otherStore, admin]);
  await db.query(`
    INSERT INTO public.products VALUES ($1,$3,'Sample','Fabric','Clothing',100,5,now(),'active','sample'),
    ($2,$4,'Other','Fabric','Clothing',100,5,now(),'active','other')
  `, [product, foreign, store, otherStore]);
  await db.exec(await readFile(new URL("../supabase/migrations/20261129130000_xixlv_internal_workspace.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261129140000_xixlv_simulation.sql", import.meta.url), "utf8"));
});
after(async () => { await db.close(); });

test("exact cents, fixed-term distinction and Johannesburg calendar maturity", async () => {
  await user(outsider, "aal1");
  assert.deepEqual(await rpc("xixlv_preview_return", ["1000000", 1200, 30, "annual_simple", "2028-02-29"]), {
    principal_cents: "1000000", interest_cents: "9863", maturity_cents: "1009863", annual_bps: "1200", maturity_date: "2028-03-30",
  });
  const fixed = await rpc<{ interest_cents: string; annual_bps: string; maturity_date: string }>(
    "xixlv_preview_return", ["1000000", 300, 90, "fixed_term", "2028-02-29"]);
  assert.equal(fixed.interest_cents, "30000");
  assert.equal(fixed.annual_bps, "1216.67");
  assert.equal(fixed.maturity_date, "2028-05-29");
  assert.equal((await rpc<{ maturity_date: string }>("xixlv_preview_return", [50, 100, 60, "fixed_term", "2028-02-29"])).maturity_date, "2028-04-29");
  assert.equal((await rpc<{ interest_cents: string }>("xixlv_preview_return", [50, 100, 60, "fixed_term"])).interest_cents, "1");
  await assert.rejects(rpc("xixlv_preview_return", [100, 300, 15, "fixed_term"]), { code: "22023" });
  await db.exec("RESET ROLE");
});

test("MFA, scoped tags, batch caps, independent review and versioned snapshots", async () => {
  await user(admin, "aal1");
  await assert.rejects(rpc("xixlv_set_role", [author, "marketplace", true]), { code: "42501" });
  await user(admin);
  for (const [uid, role] of [[author, "marketplace"], [author, "finance"], [finance, "finance"], [compliance, "compliance"]]) {
    await rpc("xixlv_set_role", [uid, role, true]);
  }
  await user(outsider);
  await assert.rejects(rpc("xixlv_workspace"), { code: "42501" });
  await assert.rejects(db.query("SELECT * FROM xixlv.offer_versions"), { code: "42501" });
  await user(author);
  await assert.rejects(rpc("xixlv_tag_product", [foreign, true]), /outside the XIXLV catalogue/);
  await rpc("xixlv_tag_product", [product, true]);
  const batch = await rpc("xixlv_create_batch", [product, "Apparel", 100000, 10000]);
  await assert.rejects(rpc("xixlv_save_offer", [batch, null, 0, { ...terms, target_cents: 90001 }]), /batch cap/);
  await assert.rejects(rpc("xixlv_save_offer", [batch, null, 0, { ...terms, open_at: "2026-11-29T10:00" }]), /timezone/);
  const offer = await rpc("xixlv_save_offer", [batch, null, 0, terms]);
  await assert.rejects(rpc("xixlv_review_offer", [offer, 1, "finance", true, "Self approval"]), { code: "42501" });
  await user(finance);
  await assert.rejects(rpc("xixlv_save_offer", [batch, offer, 1, terms]), { code: "42501" });
  await rpc("xixlv_review_offer", [offer, 1, "finance", true, "Reviewed forecast"]);
  await user(compliance);
  await rpc("xixlv_review_offer", [offer, 1, "compliance", true, "Reviewed disclosures"]);
  await user(author);
  await rpc("xixlv_save_offer", [batch, offer, 1, { ...terms, rate_bps: 1000 }]);
  await assert.rejects(rpc("xixlv_save_offer", [batch, offer, 1, terms]), { code: "40001" });
  await user(finance);
  await assert.rejects(rpc("xixlv_review_offer", [offer, 1, "finance", true, "Stale approval"]), { code: "42501" });
  await user(author);
  const workspace = await rpc<{ offers: { version: number; reviews: unknown[] }[] }>("xixlv_workspace");
  assert.equal(workspace.offers[0].version, 2);
  assert.deepEqual(workspace.offers[0].reviews, []);
  const history = await rpc<{ version: number; terms: { rate_bps: string }; reviews: unknown[] }[]>("xixlv_offer_history", [offer]);
  assert.deepEqual(history.map((entry) => [entry.version, entry.terms.rate_bps, entry.reviews.length]), [[2, "1000", 0], [1, "1200", 2]]);
  await db.exec("RESET ROLE");
  await db.query("DELETE FROM public.products WHERE id=$1", [product]);
  await user(author);
  await assert.rejects(rpc("xixlv_save_offer", [batch, offer, 2, terms]), /no longer active/);
  await rpc("xixlv_tag_product", [product, false]);
  await db.exec("RESET ROLE");
  assert.equal((await db.query("SELECT count(*)::int AS count FROM xixlv.offer_versions")).rows[0].count, 2);
  assert.equal((await db.query("SELECT count(*)::int AS count FROM xixlv.reviews")).rows[0].count, 2);
});

test("synthetic reservations share capacity, bind terms, isolate accounts and preserve partial obligations", async () => {
  await user(outsider, "aal1");
  const first = await rpc("xixlv_demo_reserve", [id(20), 30, 5000000]);
  assert.equal(await rpc("xixlv_demo_reserve", [id(20), 30, 5000000]), first);
  await assert.rejects(rpc("xixlv_demo_reserve", [id(20), 60, 5000000]), /already been used/);
  const expiring = await rpc("xixlv_demo_reserve", [id(21), 60, 5000000]);
  await assert.rejects(rpc("xixlv_demo_reserve", [id(22), 90, 10000]), /insufficient capacity/);
  type Position = { id: string; agreement_hash: string; maturity_cents: string; repaid_cents: string };
  const positions = await rpc<Position[]>("xixlv_demo_portfolio");
  const position = positions.find((entry) => entry.id === first)!;
  await assert.rejects(rpc("xixlv_demo_confirm", [first, "changed"]), /terms do not match/);
  await user(finance, "aal1");
  assert.deepEqual(await rpc("xixlv_demo_portfolio"), []);
  await assert.rejects(rpc("xixlv_demo_confirm", [first, position.agreement_hash]), { code: "42501" });
  await user(outsider, "aal1");
  await rpc("xixlv_demo_confirm", [first, position.agreement_hash]);
  await rpc("xixlv_demo_confirm", [first, position.agreement_hash]);
  await rpc("xixlv_demo_repay", [first, id(23), 10000]);
  await rpc("xixlv_demo_repay", [first, id(23), 10000]);
  await assert.rejects(rpc("xixlv_demo_repay", [first, id(23), 10001]), /already been used/);
  await assert.rejects(rpc("xixlv_demo_repay", [first, id(24), position.maturity_cents]), /remaining obligation/);
  assert.equal((await rpc<Position[]>("xixlv_demo_portfolio")).find((entry) => entry.id === first)?.repaid_cents, "10000");
  await db.exec("RESET ROLE");
  await db.query("UPDATE xixlv.demo_positions SET expires_at = now() - interval '1 minute' WHERE id=$1", [expiring]);
  await user(outsider, "aal1");
  const expired = positions.find((entry) => entry.id === expiring)!;
  await assert.rejects(rpc("xixlv_demo_confirm", [expiring, expired.agreement_hash]), /quote expired/);
  await rpc("xixlv_demo_reserve", [id(22), 90, 10000]);
  await rpc("xixlv_demo_repay", [first, id(25), (BigInt(position.maturity_cents) - 10000n).toString()]);
  assert.equal((await rpc<Position[]>("xixlv_demo_portfolio")).find((entry) => entry.id === first)?.repaid_cents, position.maturity_cents);
  await db.exec("RESET ROLE");
});

test("catalogue XP is private, idempotent and excludes other stores and unpublished products", async () => {
  await db.exec(await readFile(new URL("../supabase/migrations/20261129150000_xixlv_discoveries.sql", import.meta.url), "utf8"));
  await db.query(`
    INSERT INTO public.products VALUES
      ($1,$4,'Sample','Fabric','Clothing',100,5,now(),'approved','sample'),
      ($2,$4,'Private','Fabric','Clothing',100,5,now(),'draft','private'),
      ($3,$4,'Second','Fabric','Accessories',100,5,now(),'active','second')
  `, [product, id(30), id(31), store]);
  await user(outsider, "aal1");
  type Result = { products: { id: string; discovered: boolean }[]; discovery_count: number; category_count: number; xp: number };
  assert.deepEqual((await rpc<Result>("xixlv_explore")).products.map((p) => p.id), [product, id(31)]);
  await assert.rejects(rpc("xixlv_discover_product", [foreign]), { code: "22023" });
  await assert.rejects(rpc("xixlv_discover_product", [id(30)]), { code: "22023" });
  await rpc("xixlv_discover_product", [product]);
  await rpc("xixlv_discover_product", [product]);
  await rpc("xixlv_discover_product", [id(31)]);
  const result = await rpc<Result>("xixlv_explore", ["accessories", 0]);
  assert.deepEqual(result.products.map(({ id: resultId, discovered }) => [resultId, discovered]), [[id(31), true]]);
  assert.deepEqual([result.discovery_count, result.category_count, result.xp], [2, 2, 20]);
  await assert.rejects(rpc("xixlv_demo_portfolio"), { code: "42501" });
  await assert.rejects(rpc("xixlv_preview_return", [10000, 1200, 30, "annual_simple"]), { code: "42501" });
  await user(finance, "aal1");
  assert.equal((await rpc<Result>("xixlv_explore")).xp, 0);
  await db.exec("RESET ROLE");
  assert.equal((await db.query("SELECT count(*)::int AS count FROM xixlv.demo_positions")).rows[0].count, 3);
});

test("daily discovery resets at Johannesburg midnight and collection filters are account-scoped", async () => {
  await db.exec(await readFile(new URL("../supabase/migrations/20261129160000_xixlv_daily_quest.sql", import.meta.url), "utf8"));
  type Daily = { products: { id: string }[]; daily_complete: boolean; daily_reset_at: string; has_undiscovered: boolean; xp: number };
  await db.query(`
    UPDATE xixlv.discoveries SET discovered_at =
      ((now() AT TIME ZONE 'Africa/Johannesburg')::date::timestamp AT TIME ZONE 'Africa/Johannesburg') - interval '1 second'
    WHERE user_id=$1
  `, [outsider]);
  await user(outsider, "aal1");
  const beforeReset = await rpc<Daily>("xixlv_explore_challenges", ["", 0, "collected"]);
  assert.equal(beforeReset.daily_complete, false);
  assert.equal(beforeReset.xp, 20);
  assert.equal(new Date(beforeReset.daily_reset_at).getUTCHours(), 22);
  assert.deepEqual(beforeReset.products.map((p) => p.id), [product, id(31)]);
  assert.deepEqual((await rpc<Daily>("xixlv_explore_challenges", ["Accessories", 0, "remaining"])).products, []);
  await assert.rejects(rpc("xixlv_explore_challenges", ["", 0, "invalid"]), { code: "22023" });
  await user(finance, "aal1");
  assert.deepEqual((await rpc<Daily>("xixlv_explore_challenges", ["", 0, "collected"])).products, []);
  assert.equal((await rpc<Daily>("xixlv_explore_challenges", ["", 0, "remaining"])).has_undiscovered, true);
  await rpc("xixlv_discover_product", [product]);
  const completed = await rpc<Daily>("xixlv_explore_challenges", ["", 0, "remaining"]);
  assert.equal(completed.daily_complete, true);
  assert.equal(completed.xp, 10);
  assert.deepEqual(completed.products.map((p) => p.id), [id(31)]);
  await db.exec("RESET ROLE");
});

test("spotlight uses visible catalogue imagery and Saved uses the 1145 account wishlist", async () => {
  await db.exec(await readFile(new URL("../supabase/migrations/20261129170000_xixlv_spotlight_and_wishlist.sql", import.meta.url), "utf8"));
  await db.query("INSERT INTO public.product_images VALUES ($1,$2,'https://example.test/one.jpg',0),($3,$4,'https://example.test/two.jpg',0)",
    [id(40), product, id(41), id(31)]);
  await db.query("INSERT INTO public.wishlists VALUES ($1,$3),($1,$4),($2,$5)", [outsider, finance, product, foreign, id(31)]);
  type Catalogue = { products: { id: string; saved: boolean }[]; spotlight: { id: string; image_url: string }; xp: number };
  await user(finance, "aal1");
  const saved = await rpc<Catalogue>("xixlv_explore_challenges", ["", 0, "saved"]);
  assert.deepEqual(saved.products.map(({ id: productId, saved: isSaved }) => [productId, isSaved]), [[id(31), true]]);
  assert.equal(saved.spotlight.id, id(31));
  assert.equal(saved.spotlight.image_url, "https://example.test/two.jpg");
  assert.equal(saved.xp, 10);
  await user(outsider, "aal1");
  const other = await rpc<Catalogue>("xixlv_explore_challenges", ["", 0, "saved"]);
  assert.deepEqual(other.products.map((entry) => entry.id), [product]);
  assert.equal(other.xp, 20);
  await db.exec("RESET ROLE");
});

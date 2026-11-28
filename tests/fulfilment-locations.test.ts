import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [owner, operator, outsider, east, west, depot, bin, staging] = Array.from({ length: 8 }, (_, n) => id(n + 1));

async function assumeUser(user: string) {
  await db.query("SELECT set_config('test.user', $1, false)", [user]);
  await db.exec("SET ROLE authenticated");
}

function create(location: string, hub: string, code: string, kind = "storage", capacity = 50) {
  return db.query("SELECT public.fulfilment_create_location($1,$2,$3,$4,$5) AS id", [location, hub, code, kind, capacity]);
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE TABLE public.logistics_hubs (id uuid PRIMARY KEY, hub_type text, is_active boolean);
    CREATE TABLE public.logistics_members (user_id uuid PRIMARY KEY, role text, hub_id uuid, is_active boolean);
    ALTER TABLE public.logistics_members ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.logistics_members TO authenticated;
    CREATE POLICY read_own ON public.logistics_members TO authenticated USING (user_id = auth.uid());
    CREATE FUNCTION public.logistics_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS
      $$ SELECT role FROM public.logistics_members WHERE user_id = auth.uid() AND is_active $$;
  `);
  await db.query("INSERT INTO public.logistics_hubs VALUES ($1,'warehouse',true), ($2,'warehouse',true), ($3,'depot',true)", [east, west, depot]);
  await db.query("INSERT INTO public.logistics_members VALUES ($1,'owner',NULL,true), ($2,'hub_operator',$3,true)", [owner, operator, east]);
  await db.exec(await readFile(new URL("../supabase/migrations/20261128110000_fulfilment_locations.sql", import.meta.url), "utf8"));
});

after(async () => { await db.close(); });

test("warehouse location creation is scoped, validated and idempotent", async () => {
  await assumeUser(owner);
  assert.deepEqual((await create(bin, east, " a-01 ")).rows, [{ id: bin }]);
  assert.deepEqual((await create(bin, east, "A-01")).rows, [{ id: bin }]);
  await assert.rejects(create(bin, east, "A-02"), /warehouse_location_request_conflict/);
  await assert.rejects(create(id(9), east, "A-01"), { code: "23505" });
  await assert.rejects(create(id(9), east, "A-02", "storage", 0), { code: "23514" });
  await assert.rejects(create(id(9), depot, "A-02"), /active_warehouse_required/);
  await create(staging, west, "A-01", "staging");
  const rows = (await db.query<{ barcode: string }>("SELECT barcode FROM public.fulfilment_locations ORDER BY id")).rows;
  assert.equal(new Set(rows.map((row) => row.barcode)).size, 2);
  assert.match(rows[0].barcode, /^WL-[0-9A-F]{32}$/);
  await assert.rejects(db.query("UPDATE public.fulfilment_locations SET active = false"), { code: "42501" });
  await db.query("SELECT public.fulfilment_set_location_active($1, false)", [bin]);
  await db.query("SELECT public.fulfilment_set_location_active($1, false)", [bin]);
  await db.exec("RESET ROLE; UPDATE public.logistics_hubs SET is_active = false WHERE id = '" + east + "'");
  await assumeUser(owner);
  await assert.rejects(db.query("SELECT public.fulfilment_set_location_active($1, true)", [bin]), /active_warehouse_required/);
  await db.exec("RESET ROLE");
});

test("hub operators only see locations at their assigned warehouse", async () => {
  await assumeUser(operator);
  assert.deepEqual((await db.query("SELECT id, active FROM public.fulfilment_locations")).rows, [{ id: bin, active: false }]);
  await assert.rejects(create(id(10), east, "A-02"), { code: "42501" });
  await assert.rejects(db.query("SELECT public.fulfilment_set_location_active($1, false)", [staging]), { code: "42501" });
  await assumeUser(outsider);
  assert.deepEqual((await db.query("SELECT id FROM public.fulfilment_locations")).rows, []);
  await db.exec("RESET ROLE; SET ROLE anon");
  await assert.rejects(db.query("SELECT id FROM public.fulfilment_locations"), { code: "42501" });
  await db.exec("RESET ROLE");
});

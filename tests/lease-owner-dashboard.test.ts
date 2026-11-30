import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("lease owners see only operational summaries for their own assets", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-0000-0000-000000000001";
  const tenant = "00000000-0000-0000-0000-000000000002";

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
      CREATE TABLE public.asset_providers(id uuid PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE public.leaseable_assets(id uuid PRIMARY KEY, provider_id uuid);
      CREATE TABLE public.lease_contracts(id uuid PRIMARY KEY, asset_id uuid, contract_number text, status text,
        monthly_payment numeric, total_paid numeric, payments_remaining integer, next_payment_date date,
        created_at timestamptz DEFAULT now(), user_id uuid, contract_document_url text);
      INSERT INTO public.asset_providers VALUES
        ('00000000-0000-0000-0000-000000000011', '${owner}'),
        ('00000000-0000-0000-0000-000000000012', '${tenant}');
      INSERT INTO public.leaseable_assets VALUES
        ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000011'),
        ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000012');
      INSERT INTO public.lease_contracts (id, asset_id, contract_number, status, monthly_payment, total_paid,
        payments_remaining, next_payment_date, user_id, contract_document_url) VALUES
        ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000021',
          'LEASE-1', 'active', 1000, 2000, 3, '2027-01-05', '${tenant}', 'private.pdf'),
        ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000022',
          'LEASE-2', 'renewed', 2000, 4000, 5, '2027-01-06', '${owner}', 'other-private.pdf');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261130110000_lease_owner_dashboard.sql", import.meta.url), "utf8"));

    await db.exec("SET ROLE anon");
    await assert.rejects(db.query("SELECT * FROM public.lease_owner_contract_summary()"), { code: "42501" });
    await db.exec("SET ROLE authenticated");
    await db.query("SELECT set_config('test.uid', $1, false)", [owner]);
    const { rows } = await db.query("SELECT * FROM public.lease_owner_contract_summary()");
    assert.deepEqual(rows.map((row) => row.contract_number), ["LEASE-1"]);
    assert.deepEqual(Object.keys(rows[0]).sort(), [
      "asset_id", "contract_number", "id", "monthly_payment", "next_payment_date",
      "payments_remaining", "status", "total_paid",
    ]);
    await db.query("SELECT set_config('test.uid', $1, false)", [tenant]);
    assert.deepEqual((await db.query("SELECT contract_number FROM public.lease_owner_contract_summary()")).rows,
      [{ contract_number: "LEASE-2" }]);
  } finally {
    await db.close();
  }
});

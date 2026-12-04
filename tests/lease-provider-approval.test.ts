import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("provider approval and system-owned fields require an administrator", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-0000-0000-000000000001";
  const admin = "00000000-0000-0000-0000-000000000002";
  const provider = "00000000-0000-0000-0000-000000000003";

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
      CREATE FUNCTION public.is_admin(p_user_id uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
        AS $$ SELECT p_user_id = '00000000-0000-0000-0000-000000000002'::uuid $$;
      CREATE TABLE public.asset_providers (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        company_name text NOT NULL,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'suspended', 'rejected')),
        commission_rate numeric DEFAULT 10,
        total_assets integer DEFAULT 0,
        total_revenue numeric DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.asset_providers ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE ON public.asset_providers TO authenticated;
      CREATE POLICY "Users can insert own provider profile" ON public.asset_providers
        FOR INSERT WITH CHECK (auth.uid() = user_id);
      CREATE POLICY "Users can view own provider profile" ON public.asset_providers
        FOR SELECT USING (auth.uid() = user_id OR public.is_admin(auth.uid()));
      CREATE POLICY "Users can update own provider profile" ON public.asset_providers
        FOR UPDATE USING (auth.uid() = user_id OR public.is_admin(auth.uid()));
    `);
    await db.exec("SET ROLE authenticated");
    await db.query("SELECT set_config('test.uid', $1, false)", [owner]);
    await db.query(
      "INSERT INTO public.asset_providers (id, user_id, company_name) VALUES ($1, $2, 'Baseline')",
      ["00000000-0000-0000-0000-000000000005", owner],
    );
    await db.exec("RESET ROLE");
    await db.exec(await readFile(new URL("../supabase/migrations/20261204090000_lease_provider_approval_guard.sql", import.meta.url), "utf8"));
    await db.exec("SET ROLE authenticated");
    await db.query("SELECT set_config('test.uid', $1, false)", [owner]);
    assert.deepEqual((await db.query(
      "SELECT current_user AS role, auth.uid() AS user_id, public.is_admin(auth.uid()) AS admin",
    )).rows, [{ role: "authenticated", user_id: owner, admin: false }]);
    const { rows } = await db.query(
      "INSERT INTO public.asset_providers (id, user_id, company_name, status) VALUES ($1, $2, 'My Assets', 'pending') RETURNING status, commission_rate, total_assets, total_revenue",
      [provider, owner],
    );
    assert.deepEqual(rows, [{ status: "pending", commission_rate: "10", total_assets: 0, total_revenue: "0" }]);
    await assert.rejects(
      db.query("INSERT INTO public.asset_providers (id,user_id,company_name,status) VALUES ($1,$2,'Self-approved','approved')", [
        "00000000-0000-0000-0000-000000000004", owner,
      ]),
      { code: "42501" },
    );
    await assert.rejects(
      db.query("UPDATE public.asset_providers SET status = 'approved' WHERE id = $1", [provider]),
      /provider_approval_required/,
    );
    await assert.rejects(
      db.query("UPDATE public.asset_providers SET commission_rate = 0 WHERE id = $1", [provider]),
      /provider_approval_required/,
    );
    await db.query("UPDATE public.asset_providers SET company_name = 'My Portfolio' WHERE id = $1", [provider]);

    await db.query("SELECT set_config('test.uid', $1, false)", [admin]);
    await db.query("UPDATE public.asset_providers SET status = 'approved' WHERE id = $1", [provider]);
    assert.deepEqual((await db.query("SELECT status FROM public.asset_providers WHERE id = $1", [provider])).rows, [
      { status: "approved" },
    ]);
  } finally {
    await db.close();
  }
});

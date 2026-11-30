import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("lease and service roles follow membership without granting merchant or cross-account access", async () => {
  const db = new PGlite();
  const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  const [owner, tenant, merchant, provider, asset, contract, foreignOwner] = [1, 2, 3, 4, 5, 6, 7].map(id);
  const signIn = async (actor: string) => {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.uid', $1, false)", [actor]);
    await db.exec("SET ROLE authenticated");
  };

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA xixlv;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
      CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.merchant_my_access() RETURNS jsonb LANGUAGE sql STABLE
        AS $$ SELECT CASE WHEN auth.uid() = '${merchant}' THEN '[{}]'::jsonb ELSE '[]'::jsonb END $$;
      CREATE FUNCTION public.is_logistics_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.logistics_my_account_ids() RETURNS uuid[] LANGUAGE sql STABLE
        AS $$ SELECT CASE WHEN auth.uid() = '${provider}' THEN ARRAY['${asset}'::uuid] ELSE '{}'::uuid[] END $$;
      CREATE TABLE xixlv.memberships(user_id uuid);
      CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE
        AS $$ SELECT string_to_array($1, '/') $$;
      CREATE TABLE storage.objects(name text, bucket_id text);
      CREATE TYPE public.app_role AS ENUM ('consumer','merchant','admin','driver','influencer','restaurateur','passenger','fleet_manager','service_provider');
      CREATE TABLE public.user_roles(user_id uuid, role public.app_role, UNIQUE(user_id, role));
      CREATE TABLE public.profiles(id uuid PRIMARY KEY, role public.app_role NOT NULL DEFAULT 'consumer');
      CREATE TABLE public.asset_providers(id uuid PRIMARY KEY, user_id uuid NOT NULL, status text);
      CREATE TABLE public.leaseable_assets(id uuid PRIMARY KEY, provider_id uuid);
      ALTER TABLE public.leaseable_assets ENABLE ROW LEVEL SECURITY;
      CREATE TABLE public.lease_contracts(id uuid PRIMARY KEY, asset_id uuid, user_id uuid NOT NULL, monthly_payment numeric,
        contract_document_url text, e_signature_url text, signed_at timestamptz, updated_at timestamptz);
      CREATE TABLE public.lease_applications(id uuid PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE public.fleets(owner_id uuid);
      CREATE TABLE public.service_provider_profiles(user_id uuid NOT NULL);
      GRANT USAGE ON SCHEMA auth TO authenticated;
      GRANT SELECT ON public.asset_providers TO authenticated;
      GRANT INSERT ON public.leaseable_assets TO authenticated;
      GRANT SELECT, UPDATE ON public.lease_contracts TO authenticated;
      ALTER TABLE public.lease_contracts ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Tenant reads own contract" ON public.lease_contracts USING (user_id = auth.uid());
      INSERT INTO public.profiles(id) VALUES ('${owner}'), ('${tenant}'), ('${merchant}'), ('${provider}');
      INSERT INTO public.user_roles VALUES ('${merchant}','merchant');
      INSERT INTO public.asset_providers VALUES ('${owner}','${owner}','approved'), ('${foreignOwner}','${foreignOwner}','approved');
      INSERT INTO public.leaseable_assets VALUES ('${asset}','${owner}');
      INSERT INTO public.lease_contracts(id, asset_id, user_id, monthly_payment) VALUES ('${contract}','${asset}','${tenant}',1000);
      INSERT INTO xixlv.memberships VALUES ('${provider}');
    `);
    for (const file of ["20261130120000_lease_app_roles_enum.sql", "20261130121000_app_workspace_roles.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }
    assert.deepEqual((await db.query("SELECT role FROM user_roles WHERE user_id=$1", [owner])).rows, [{ role: "lease_owner" }]);
    assert.deepEqual((await db.query("SELECT role FROM profiles WHERE id=$1", [tenant])).rows, [{ role: "lessee" }]);
    await db.query("INSERT INTO user_roles VALUES ($1,'merchant')", [owner]);
    assert.deepEqual((await db.query("SELECT role FROM user_roles WHERE user_id=$1 ORDER BY role::text", [owner])).rows,
      [{ role: "lease_owner" }, { role: "merchant" }]);
    await db.query("DELETE FROM user_roles WHERE user_id=$1 AND role='merchant'", [owner]);
    await db.query("INSERT INTO service_provider_profiles VALUES ($1)", [provider]);
    assert.deepEqual((await db.query("SELECT role FROM user_roles WHERE user_id=$1", [provider])).rows, [{ role: "service_provider" }]);
    await db.query("DELETE FROM service_provider_profiles WHERE user_id=$1", [provider]);
    assert.deepEqual((await db.query("SELECT role FROM user_roles WHERE user_id=$1", [provider])).rows, []);
    await db.query("INSERT INTO lease_applications VALUES ($1,$2)", [id(8), tenant]);
    await db.query("DELETE FROM lease_applications WHERE user_id=$1", [tenant]);
    assert.deepEqual((await db.query("SELECT role FROM user_roles WHERE user_id=$1", [tenant])).rows, [{ role: "lessee" }]);

    await signIn(owner);
    assert.deepEqual((await db.query("SELECT can_write_lease_document($1,'agreement') AS allowed", [contract])).rows, [{ allowed: true }]);
    await assert.rejects(db.query("INSERT INTO leaseable_assets VALUES ($1,$2)", [id(9), foreignOwner]), { code: "42501" });
    await db.query("INSERT INTO leaseable_assets VALUES ($1,$2)", [id(9), owner]);

    await signIn(merchant);
    assert.deepEqual((await db.query("SELECT my_app_workspaces() AS workspaces")).rows, [{ workspaces: ["pos"] }]);
    assert.deepEqual((await db.query("SELECT can_access_lease_agreement($1) AS allowed", [contract])).rows, [{ allowed: false }]);
    await assert.rejects(db.query("INSERT INTO leaseable_assets VALUES ($1,$2)", [id(10), owner]), { code: "42501" });

    await signIn(provider);
    assert.deepEqual((await db.query("SELECT my_app_workspaces() AS workspaces")).rows, [{ workspaces: ["fulfilment_client", "xixlv_staff"] }]);

    await signIn(tenant);
    assert.deepEqual((await db.query("SELECT can_write_lease_document($1,'agreement') AS allowed", [contract])).rows, [{ allowed: false }]);
    await assert.rejects(db.query("UPDATE lease_contracts SET monthly_payment=1 WHERE id=$1", [contract]), { code: "42501" });
    assert.equal((await db.query("UPDATE lease_contracts SET e_signature_url='signed.pdf' WHERE id=$1", [contract])).affectedRows, 1);
  } finally {
    await db.close();
  }
});

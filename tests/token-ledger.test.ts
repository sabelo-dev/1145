import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

const db = new PGlite();
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const [owner, outsider, wallet, available, held, issuance, redemption, reference, otherAsset, otherIssuance] =
  Array.from({ length: 10 }, (_, index) => id(index + 1));
const rpc = "SELECT public.post_token_ledger($1,$2,$3,$4,$5,$6,$7,$8) AS receipt";

async function post(operation: string, key: string, debit: string, credit: string, quantity: number, reversal: string | null = null) {
  const result = await db.query<{ receipt: string }>(rpc, [owner, operation, key, reference, debit, credit, quantity, reversal]);
  return result.rows[0].receipt;
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261127100000_token_ledger_foundation.sql", import.meta.url), "utf8"));
  await db.query("INSERT INTO auth.users VALUES ($1), ($2)", [owner, outsider]);
  await db.query("INSERT INTO token_ledger.wallets (id, owner_id) VALUES ($1, $2)", [wallet, owner]);
  await db.query(`
    INSERT INTO token_ledger.accounts (id, wallet_id, asset_id, purpose)
    SELECT account.id, account.wallet_id, asset.id, account.purpose
    FROM (VALUES ($1::uuid, $5::uuid, 'available'), ($2, $5, 'held'),
      ($3, NULL, 'issuance'), ($4, NULL, 'redemption')) account (id, wallet_id, purpose)
    CROSS JOIN token_ledger.token_types asset WHERE asset.code = 'UCOIN'
  `, [available, held, issuance, redemption, wallet]);
  await db.query("INSERT INTO token_ledger.token_types (id, code, class, scale) VALUES ($1, 'VOUCHER', 'paid_voucher', 2)", [otherAsset]);
  await db.query("INSERT INTO token_ledger.accounts (id, asset_id, purpose) VALUES ($1, $2, 'issuance')", [otherIssuance, otherAsset]);
});

after(async () => { await db.close(); });

test("ledger is disabled by default and grants posting only to the backend", async () => {
  await db.exec("SET ROLE authenticated");
  await assert.rejects(post("issue", "blocked", issuance, available, 100), { code: "42501" });
  await assert.rejects(db.query("SELECT * FROM token_ledger.entries"), { code: "42501" });
  await db.exec("RESET ROLE; SET ROLE service_role");
  await assert.rejects(post("issue", "disabled", issuance, available, 100), /token_posting_disabled/);
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT id FROM token_ledger.transactions")).rows, []);
});

test("balanced postings are atomic, idempotent, and visible only to their owner", async () => {
  await db.exec("UPDATE token_ledger.token_types SET enabled = true WHERE code = 'UCOIN'; SET ROLE service_role");
  const receipt = await post("issue", "reward", issuance, available, 100);
  assert.equal(await post("issue", "reward", issuance, available, 100), receipt);
  await assert.rejects(post("issue", "reward", issuance, available, 101), /token_idempotency_conflict/);
  await assert.rejects(post("issue", "mixed", otherIssuance, available, 100), /invalid_token_accounts/);
  await assert.rejects(post("capture", "wrong-route", available, redemption, 10), /invalid_token_operation_accounts/);
  await post("reserve", "hold", available, held, 60);
  await assert.rejects(post("reserve", "overspend", available, held, 41), /insufficient_token_balance/);
  const capture = await post("capture", "capture", held, redemption, 60);
  const refund = await post("reverse", "refund", redemption, held, 60, capture);
  assert.equal(await post("reverse", "refund", redemption, held, 60, capture), refund);
  await assert.rejects(post("reverse", "duplicate-refund", redemption, held, 60, capture), { code: "23505" });
  await post("release", "release", held, available, 60);
  await db.exec("RESET ROLE; SET ROLE authenticated");
  await db.query("SELECT set_config('test.user', $1, false)", [owner]);
  assert.deepEqual((await db.query("SELECT * FROM public.get_token_ledger_balances()")).rows, [
    { asset_code: "UCOIN", scale: 0, available: "100", held: "0" },
  ]);
  await db.query("SELECT set_config('test.user', $1, false)", [outsider]);
  assert.deepEqual((await db.query("SELECT * FROM public.get_token_ledger_balances()")).rows, []);
  await db.exec("RESET ROLE");

  const counts = await db.query("SELECT (SELECT count(*) FROM token_ledger.transactions)::int AS transactions, (SELECT count(*) FROM token_ledger.audit_events)::int AS audit, (SELECT count(*) FROM token_ledger.outbox_events)::int AS outbox");
  assert.deepEqual(counts.rows, [{ transactions: 5, audit: 5, outbox: 5 }]);
  assert.deepEqual((await db.query("SELECT * FROM token_ledger.projection_discrepancies")).rows, []);
});

test("the database rejects incomplete transactions and edits to posted entries", async () => {
  await assert.rejects(db.query(`
    INSERT INTO token_ledger.transactions (actor_id, operation, idempotency_key, request, reference_id)
    VALUES ($1, 'issue', 'incomplete', '[]', $2)
  `, [owner, reference]), /unbalanced_token_transaction/);
  await assert.rejects(db.exec("UPDATE token_ledger.entries SET signed_amount = 1"), /ledger_history_is_immutable/);
});

test("checkout reservations bind quote, order and balances through exactly one terminal action", async () => {
  // The prior tests exercise the original primitive. Start this migration
  // against an empty checkout history, as required for deployment.
  await db.exec("TRUNCATE token_ledger.transactions, token_ledger.account_balances CASCADE");
  await db.exec(await readFile(new URL("../supabase/migrations/20261128100000_token_checkout_reservations.sql", import.meta.url), "utf8"));
  const reserve = async (quote: string, order: string, units: number, expires: string) => {
    const result = await db.query<{ id: string }>(
      "SELECT public.reserve_checkout_tokens($1,'order',$2,$3,'UCOIN',$4,1000,$5,10,1,$6) AS id",
      [quote, order, owner, units, 1000 - 10 * units, expires],
    );
    return result.rows[0].id;
  };
  const resolve = async (reservation: string, operation: string) => {
    const result = await db.query<{ id: string }>("SELECT public.resolve_checkout_tokens($1,$2) AS id", [reservation, operation]);
    return result.rows[0].id;
  };
  const expiry = new Date(Date.now() + 60_000).toISOString();
  await db.exec("SET ROLE authenticated");
  await assert.rejects(reserve(id(11), id(21), 60, expiry), { code: "42501" });
  await assert.rejects(resolve(id(11), "capture"), { code: "42501" });
  await db.exec("RESET ROLE; SET ROLE service_role");
  await post("issue", "checkout-fixture", issuance, available, 100);
  await assert.rejects(post("reserve", "bypass", available, held, 1), /token_operation_requires_workflow/);
  const first = await reserve(id(11), id(21), 60, expiry);
  assert.equal(await reserve(id(11), id(21), 60, expiry), first);
  await assert.rejects(reserve(id(11), id(21), 59, expiry), /token_quote_conflict/);
  await assert.rejects(reserve(id(12), id(21), 10, expiry), { code: "23505" });
  await assert.rejects(reserve(id(13), id(22), 41, expiry), /insufficient_token_balance/);
  const second = await reserve(id(13), id(22), 40, expiry);
  const captured = await resolve(first, "capture");
  assert.equal(await resolve(first, "capture"), captured);
  await assert.rejects(resolve(first, "release"), /token_reservation_already_resolved/);
  await assert.rejects(post("reverse", "bypass", redemption, held, 60, captured), /token_operation_requires_workflow/);
  const released = await resolve(second, "release");
  assert.equal(await resolve(second, "release"), released);
  await assert.rejects(resolve(second, "capture"), /token_reservation_already_resolved/);
  await assert.rejects(reserve(id(14), id(21), 10, expiry), { code: "23505" });
  const replacement = await reserve(id(15), id(22), 30, expiry);
  await db.exec("RESET ROLE");
  // Simulate time advancing without a wall-clock delay.
  await db.exec("ALTER TABLE token_ledger.checkout_quotes DISABLE TRIGGER guard_checkout_quotes");
  await db.query("UPDATE token_ledger.checkout_quotes SET expires_at = now() - interval '1 second' WHERE id = $1", [id(15)]);
  await db.exec("ALTER TABLE token_ledger.checkout_quotes ENABLE TRIGGER guard_checkout_quotes; SET ROLE service_role");
  await assert.rejects(resolve(replacement, "capture"), /token_reservation_expired/);
  await resolve(replacement, "release");
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT * FROM token_ledger.projection_discrepancies")).rows, []);
  assert.deepEqual((await db.query("SELECT posted_balance::text FROM token_ledger.account_balances WHERE account_id = $1", [held])).rows,
    [{ posted_balance: "0" }]);
});

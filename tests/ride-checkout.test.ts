import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [passenger, driver, stranger, car, walletRide, cardRide, savedCard, cashRide, oldRide, shortRide] =
  Array.from({ length: 10 }, (_, n) => id(n + 1));

async function asUser(user: string) {
  await db.query("SELECT set_config('test.user', $1, false)", [user]);
  await db.exec("SET ROLE authenticated");
}

function settle(ride: string, complete: boolean) {
  return db.query<{ result: { payment_status: string } }>("SELECT public.settle_ride($1,$2) AS result", [ride, complete]);
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = '${stranger}'::uuid $$;
    CREATE TABLE public.ride_rewards (user_id uuid, rule text, event_key text PRIMARY KEY);
    CREATE FUNCTION public.uc_actor_is(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = auth.uid() $$;
    CREATE FUNCTION public.uc_cashback(uuid,numeric) RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE FUNCTION public.uc_referrer_of(uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION public.uc_driver_milestones(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
    CREATE FUNCTION public.uc_award(uuid,text,text,integer,text,text,text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
      INSERT INTO public.ride_rewards VALUES ($1,$2,$3) ON CONFLICT DO NOTHING
    $$;
    CREATE SCHEMA extensions;
    CREATE FUNCTION extensions.gen_random_bytes(integer) RETURNS bytea LANGUAGE sql AS $$ SELECT decode('00001234', 'hex') $$;
    CREATE TABLE public.drivers (id uuid PRIMARY KEY, user_id uuid NOT NULL);
    CREATE TABLE public.payment_instruments (id uuid PRIMARY KEY, user_id uuid, provider text, provider_token text, status text);
    GRANT SELECT ON public.drivers, public.payment_instruments TO authenticated;
    CREATE TABLE public.rides (id uuid PRIMARY KEY, passenger_id uuid NOT NULL, driver_id uuid, status text NOT NULL,
      payment_method text NOT NULL, payment_status text NOT NULL DEFAULT 'pending', actual_fare numeric, estimated_fare numeric,
      started_at timestamptz, completed_at timestamptz, fare_breakdown jsonb);
    GRANT SELECT, UPDATE, INSERT ON public.rides TO authenticated;
    CREATE TABLE public.trip_pins (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ride_id uuid UNIQUE REFERENCES public.rides(id),
      pin_code text NOT NULL, expires_at timestamptz NOT NULL, verified boolean DEFAULT false, verified_at timestamptz,
      attempts int DEFAULT 0, max_attempts int DEFAULT 3);
    GRANT SELECT ON public.trip_pins TO authenticated;
    CREATE TABLE public.wallets (user_id uuid PRIMARY KEY, status text NOT NULL, available_balance numeric NOT NULL);
    CREATE TABLE public.debits (user_id uuid, amount numeric, ride_id text);
    CREATE FUNCTION public.debit_wallet(p_user uuid, p_bucket text, p_amount numeric, p_type text,
      p_provider text, p_provider_reference text, p_related_type text, p_ride_id text) RETURNS uuid LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE public.wallets SET available_balance = available_balance - p_amount WHERE user_id = p_user;
      INSERT INTO public.debits VALUES (p_user,p_amount,p_ride_id);
      RETURN gen_random_uuid();
    END $$;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261129100000_ride_pin_and_payment.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261129120000_ride_payment_reconciliation.sql", import.meta.url), "utf8"));
  await db.query("INSERT INTO public.drivers VALUES ($1,$2)", [car, driver]);
  await db.query("INSERT INTO public.wallets VALUES ($1,'active',150)", [passenger]);
  await db.query("INSERT INTO public.payment_instruments VALUES ($1,$2,'payfast','saved-token','active')", [savedCard, passenger]);
  await db.query(`
    INSERT INTO public.rides (id,passenger_id,driver_id,status,payment_method,estimated_fare,actual_fare,ride_card_id)
    VALUES ($1,$6,$7,'arrived','wallet',100,NULL,NULL), ($2,$6,$7,'in_progress','card',100,NULL,$8),
      ($3,$6,$7,'in_progress','cash',100,NULL,NULL), ($4,$6,$7,'completed','wallet',20,20,NULL),
      ($5,$6,$7,'in_progress','wallet',80,NULL,NULL)
  `, [walletRide, cardRide, cashRide, oldRide, shortRide, passenger, car, savedCard]);
});

after(async () => { await db.close(); });

test("the assigned driver must verify the passenger PIN before starting", async () => {
  await asUser(passenger);
  const pin = (await db.query<{ pin: string }>("SELECT public.ride_pin_state($1)->>'pin_code' AS pin", [walletRide])).rows[0].pin;
  assert.match(pin, /^\d{4}$/);
  await assert.rejects(db.query("SELECT public.verify_trip_pin($1,$2)", [walletRide, pin]), { code: "42501" });
  await asUser(stranger);
  await assert.rejects(db.query("SELECT public.ride_pin_state($1)", [walletRide]), { code: "42501" });
  await asUser(driver);
  assert.deepEqual((await db.query("SELECT public.ride_pin_state($1)->>'pin_code' AS pin", [walletRide])).rows, [{ pin: null }]);
  await assert.rejects(db.query("SELECT pin_code FROM public.trip_pins"), { code: "42501" });
  await assert.rejects(db.query("SELECT public.start_verified_ride($1)", [walletRide]), /Verify the passenger PIN/);
  await assert.rejects(db.query("UPDATE public.rides SET status = 'in_progress' WHERE id = $1", [walletRide]), { code: "42501" });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.deepEqual((await db.query("SELECT public.verify_trip_pin($1,'0000') AS verified", [walletRide])).rows, [{ verified: false }]);
  }
  assert.deepEqual((await db.query("SELECT public.verify_trip_pin($1,$2) AS verified", [walletRide, pin])).rows, [{ verified: false }]);
  await asUser(passenger);
  await db.query("SELECT public.ride_pin_state($1,true)", [walletRide]);
  await asUser(driver);
  assert.deepEqual((await db.query("SELECT public.verify_trip_pin($1,$2) AS verified", [walletRide, pin])).rows, [{ verified: true }]);
  await db.query("SELECT public.start_verified_ride($1)", [walletRide]);
  await db.exec("RESET ROLE");
});

test("wallet capture is atomic and replay-safe, and cash completion confirms collection", async () => {
  await asUser(passenger);
  await assert.rejects(settle(walletRide, true), { code: "42501" });
  await assert.rejects(settle(oldRide, false), /no managed payment/);
  await asUser(driver);
  assert.equal((await settle(walletRide, true)).rows[0].result.payment_status, "completed");
  assert.equal((await settle(walletRide, true)).rows[0].result.payment_status, "completed");
  assert.equal((await settle(cashRide, true)).rows[0].result.payment_status, "completed");
  assert.equal((await settle(shortRide, true)).rows[0].result.payment_status, "failed");
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT amount::int FROM public.debits")).rows, [{ amount: 100 }]);
  await db.query("UPDATE public.wallets SET available_balance = 80 WHERE user_id = $1", [passenger]);
  await asUser(passenger);
  assert.equal((await settle(shortRide, false)).rows[0].result.payment_status, "completed");
  await db.exec("RESET ROLE");
});

test("a card attempt can be claimed once and uncertain outcomes remain pending", async () => {
  await asUser(driver);
  assert.equal((await settle(cardRide, true)).rows[0].result.payment_status, "pending");
  await assert.rejects(db.query("SELECT public.begin_ride_card_charge($1)", [cardRide]), { code: "42501" });
  await db.exec("RESET ROLE; SET ROLE service_role");
  const begin = "SELECT public.begin_ride_card_charge($1) AS attempt";
  assert.deepEqual((await db.query(begin, [cardRide])).rows, [{ attempt: { amount_minor: 10000, token: "saved-token" } }]);
  await db.query("SELECT public.finish_ride_card_charge($1,'unknown',NULL)", [cardRide]);
  assert.deepEqual((await db.query(begin, [cardRide])).rows, [{ attempt: null }]);
  await db.exec("RESET ROLE");
  assert.equal((await db.query("SELECT count(*)::int AS count FROM public.ride_rewards WHERE event_key = 'ride_cashback:' || $1", [cardRide])).rows[0].count, 0);
  await asUser(passenger);
  await assert.rejects(db.query("SELECT public.list_ride_card_payment_exceptions()"), { code: "42501" });
  await assert.rejects(db.query("SELECT public.reconcile_ride_card_payment($1,true,'provider-receipt','Checked in PayFast')", [cardRide]), { code: "42501" });
  await asUser(stranger);
  assert.deepEqual((await db.query("SELECT ride_id, state FROM public.list_ride_card_payment_exceptions()")).rows,
    [{ ride_id: cardRide, state: "unknown" }]);
  const resolve = "SELECT public.reconcile_ride_card_payment($1,true,'provider-receipt','Checked in PayFast')";
  await db.query(resolve, [cardRide]);
  await db.query(resolve, [cardRide]);
  assert.deepEqual((await db.query("SELECT ride_id FROM public.list_ride_card_payment_exceptions()")).rows, []);
  await db.exec("RESET ROLE");
  await asUser(passenger);
  assert.equal((await settle(cardRide, false)).rows[0].result.payment_status, "completed");
  await db.exec("RESET ROLE");
  assert.equal((await db.query("SELECT count(*)::int AS count FROM public.ride_rewards WHERE event_key = 'ride_cashback:' || $1", [cardRide])).rows[0].count, 1);
  await db.exec("RESET ROLE");
});

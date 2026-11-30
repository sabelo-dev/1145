import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("Hire appointments reserve capacity and keep inquiries private", async () => {
  const db = new PGlite();
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [provider, client, outsider, profile, listing, secondListing, draft] = Array.from({ length: 7 }, (_, n) => id(n + 1));
  const as = async (user: string, role = "authenticated") => {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.uid', $1, false)", [user]);
    await db.exec(`SET ROLE ${role}`);
  };
  const rpc = async <T = string>(name: string, args: unknown[]) =>
    (await db.query<{ result: T }>(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) AS result`, args)).rows[0].result;
  const list = async <T = Record<string, unknown>>(name: string, args: unknown[]) =>
    (await db.query<T>(`SELECT * FROM public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")})`, args)).rows;

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
      CREATE TABLE public.service_provider_profiles(id uuid PRIMARY KEY, user_id uuid, onboarding_status text);
      CREATE TABLE public.service_listings(id uuid PRIMARY KEY, provider_id uuid, title text, slug text, status text);
      CREATE TABLE public.test_notifications(recipient uuid, title text, body text, link text);
      CREATE FUNCTION public.service_notify(uuid, text, text, text) RETURNS void LANGUAGE sql
        AS $$ INSERT INTO public.test_notifications VALUES ($1, $2, $3, $4) $$;
      INSERT INTO auth.users VALUES ('${provider}'), ('${client}'), ('${outsider}');
      INSERT INTO public.service_provider_profiles VALUES ('${profile}', '${provider}', 'approved');
      INSERT INTO public.service_listings VALUES
        ('${listing}', '${profile}', 'First service', 'first-service', 'published'),
        ('${secondListing}', '${profile}', 'Second service', 'second-service', 'published'),
        ('${draft}', '${profile}', 'Draft service', 'draft-service', 'draft');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261130100000_service_appointments.sql", import.meta.url), "utf8"));
    const { start, end, day } = (await db.query<{ start: string; end: string; day: string }>(`
      SELECT (date_trunc('day', now()) + interval '3 days 23 hours')::text AS start,
        (date_trunc('day', now()) + interval '4 days')::text AS end,
        ((date_trunc('day', now()) + interval '3 days 23 hours') AT TIME ZONE 'Africa/Johannesburg')::date::text AS day
    `)).rows[0];

    await as(provider);
    const slot = await rpc("service_publish_slot", [listing, start, end]);
    await assert.rejects(rpc("service_publish_slot", [secondListing, start, end]), /overlaps/);
    await assert.rejects(rpc("service_publish_slot", [draft, start, end]), /published/);
    await assert.rejects(rpc("service_book_slot", [slot]), /unavailable/);
    await as("", "anon");
    assert.equal((await list("service_available_slots", [listing, day]))[0].id, slot);
    await assert.rejects(rpc("service_book_slot", [slot]), { code: "42501" });

    await as(client);
    const preBookingInquiry = await rpc("service_send_inquiry", [secondListing, null, "Is this available remotely?"]);
    assert.ok(preBookingInquiry);
    assert.equal((await list("service_inbox", [false]))[0].id, preBookingInquiry);
    await assert.rejects(rpc("service_send_inquiry", [draft, null, "Can I book this?"]), /unavailable/);
    const booking = await rpc("service_book_slot", [slot]);
    assert.equal(await rpc("service_book_slot", [slot]), booking);
    const [appointment] = await list<{ status: string; thread_id: string }>("service_schedule", [false]);
    assert.equal(appointment.status, "booked");
    assert.ok(appointment.thread_id);
    assert.equal(await rpc("service_send_inquiry", [listing, null, "Can we meet online?"]), appointment.thread_id);

    await as(outsider);
    assert.deepEqual(await list("service_available_slots", [listing, null]), []);
    await assert.rejects(rpc("service_book_slot", [slot]), /already been booked/);
    await assert.rejects(rpc("service_change_slot", [slot, booking]), /cannot be changed/);
    assert.deepEqual(await list("service_read_inquiry", [appointment.thread_id, null]), []);
    assert.deepEqual(await list("service_schedule", [false]), []);
    assert.deepEqual(await list("service_inbox", [true]), []);
    await assert.rejects(rpc("service_send_inquiry", [null, appointment.thread_id, "Try to reply"]), /unavailable/);
    await assert.rejects(db.query("SELECT * FROM public.service_bookings"), { code: "42501" });

    await as(provider);
    assert.equal((await list("service_inbox", [true])).find((row) => row.id === appointment.thread_id)?.awaiting_provider, true);
    await rpc("service_send_inquiry", [null, appointment.thread_id, "Yes, we can meet online."]);
    assert.equal((await list("service_inbox", [true])).find((row) => row.id === appointment.thread_id)?.awaiting_provider, false);

    await as(client);
    assert.deepEqual((await list("service_read_inquiry", [appointment.thread_id, null])).map((message) => message.body),
      ["Yes, we can meet online.", "Can we meet online?"]);
    await rpc("service_change_slot", [slot, booking]);
    assert.equal((await list("service_schedule", [false]))[0].status, "cancelled");
    assert.equal((await list("service_available_slots", [listing, null]))[0].id, slot);

    await as(outsider);
    const secondBooking = await rpc("service_book_slot", [slot]);
    await as(provider);
    await assert.rejects(rpc("service_change_slot", [slot, booking]), /has changed/);
    await rpc("service_change_slot", [slot, secondBooking]);
    assert.deepEqual(await list("service_available_slots", [listing, null]), []);
    assert.deepEqual((await list("service_schedule", [true])).map((row) => row.booking_id), [secondBooking]);

    await db.exec("RESET ROLE");
    const notifications = (await db.query<{ recipient: string; link: string; body: string }>("SELECT recipient, link, body FROM public.test_notifications")).rows;
    assert.ok(notifications.some((row) => row.recipient === client && row.link === `/hire/orders?thread=${appointment.thread_id}`));
    assert.ok(notifications.every((row) => !row.body.includes("online")));
  } finally {
    await db.close();
  }
});

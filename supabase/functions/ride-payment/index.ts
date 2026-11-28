import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.0";
import { chargePayFastToken, getPayFastConfig } from "../_shared/payfast.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return json({ error: "Sign in to continue" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user } } = await client.auth.getUser();
    if (!user) return json({ error: "Sign in to continue" }, 401);

    const { rideId, action } = await request.json().catch(() => ({}));
    if (typeof rideId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rideId)
        || (action !== "complete" && action !== "collect")) {
      return json({ error: "Invalid ride payment request" }, 400);
    }
    const { data: ride, error } = await client.rpc("settle_ride", {
      p_ride_id: rideId, p_complete: action === "complete",
    });
    if (error || !ride) {
      return json({ error: "Could not update the ride" }, error?.code === "42501" ? 403 : 409);
    }

    if (ride.payment_method !== "card" || ride.payment_status !== "pending") return json(ride);
    const config = getPayFastConfig();
    if (!config) return json(ride);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: attempt, error: claimError } = await admin.rpc("begin_ride_card_charge", { p_ride_id: rideId });
    if (claimError) console.error("Ride charge could not be opened", rideId, claimError.code);
    if (!attempt) return json(ride);

    const result = await chargePayFastToken(attempt.token, Number(attempt.amount_minor), `1145 ride ${rideId}`, config);
    const { error: finishError } = await admin.rpc("finish_ride_card_charge", {
      p_ride_id: rideId,
      p_state: result.outcome,
      p_reference: result.outcome === "succeeded" ? result.reference : null,
    });
    if (finishError) {
      console.error("Ride charge requires reconciliation", rideId, finishError.code);
      return json(ride);
    }
    return json({
      ...ride,
      payment_status: result.outcome === "succeeded" ? "completed" : result.outcome === "failed" ? "failed" : "pending",
    });
  } catch {
    return json({ error: "Ride payment is temporarily unavailable" }, 503);
  }
});

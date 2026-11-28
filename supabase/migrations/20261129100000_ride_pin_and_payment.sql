BEGIN;

ALTER TABLE public.rides
  ADD COLUMN ride_card_id uuid REFERENCES public.payment_instruments(id) ON DELETE SET NULL,
  ADD COLUMN ride_payment_managed boolean NOT NULL DEFAULT false;
ALTER TABLE public.trip_pins ADD COLUMN verified_driver_id uuid REFERENCES public.drivers(id) ON DELETE SET NULL;
CREATE TABLE public.ride_card_charges (
  ride_id uuid PRIMARY KEY REFERENCES public.rides(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'processing' CHECK (state IN ('processing','succeeded','failed','unknown')),
  provider_reference text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ride_card_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ride_card_charges FROM PUBLIC, anon, authenticated, service_role;

DROP POLICY IF EXISTS "Trip PIN access" ON public.trip_pins;
REVOKE ALL ON public.trip_pins FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.ride_pin_state(p_ride_id uuid, p_refresh boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.rides;
  pin public.trip_pins;
  passenger boolean;
  bytes bytea;
BEGIN
  SELECT * INTO r FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  passenger := auth.uid() IS NOT NULL AND r.passenger_id = auth.uid();
  IF NOT FOUND OR r.status NOT IN ('accepted','arriving','arrived')
    OR (NOT coalesce(passenger, false) AND NOT EXISTS (
      SELECT 1 FROM public.drivers WHERE id = r.driver_id AND user_id = auth.uid()
    )) THEN
    RAISE EXCEPTION 'Ride PIN unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO pin FROM public.trip_pins WHERE ride_id = r.id;
  IF passenger AND (pin.id IS NULL OR (pin.verified AND pin.verified_driver_id IS DISTINCT FROM r.driver_id) OR (NOT pin.verified AND
      (pin.expires_at <= now() OR (p_refresh AND pin.attempts >= pin.max_attempts)))) THEN
    bytes := extensions.gen_random_bytes(4);
    INSERT INTO public.trip_pins (ride_id, pin_code, expires_at)
      VALUES (r.id, lpad(((get_byte(bytes,0)::bigint * 16777216 + get_byte(bytes,1) * 65536
        + get_byte(bytes,2) * 256 + get_byte(bytes,3)) % 10000)::text, 4, '0'), now() + interval '2 hours')
      ON CONFLICT (ride_id) DO UPDATE SET pin_code = EXCLUDED.pin_code, expires_at = EXCLUDED.expires_at,
        attempts = 0, max_attempts = 3, verified = false, verified_at = NULL, verified_driver_id = NULL
      RETURNING * INTO pin;
  END IF;
  RETURN jsonb_build_object('pin_code', CASE WHEN passenger THEN pin.pin_code END,
    'verified', coalesce(pin.verified AND pin.verified_driver_id = r.driver_id, false), 'attempts', coalesce(pin.attempts, 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_trip_pin(p_ride_id uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.ride_pin_state(p_ride_id, true)->>'pin_code';
$$;

CREATE OR REPLACE FUNCTION public.verify_trip_pin(p_ride_id uuid, p_pin text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.rides;
  pin public.trip_pins;
BEGIN
  SELECT * INTO r FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'arrived' OR NOT EXISTS (
    SELECT 1 FROM public.drivers WHERE id = r.driver_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Ride PIN unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO pin FROM public.trip_pins WHERE ride_id = r.id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF pin.verified THEN RETURN pin.verified_driver_id IS NOT DISTINCT FROM r.driver_id; END IF;
  IF pin.expires_at <= now() OR pin.attempts >= pin.max_attempts OR p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN
    RETURN false;
  END IF;
  IF pin.pin_code = p_pin THEN
    UPDATE public.trip_pins SET verified = true, verified_at = now(), verified_driver_id = r.driver_id WHERE ride_id = r.id;
    RETURN true;
  END IF;
  UPDATE public.trip_pins SET attempts = attempts + 1 WHERE ride_id = r.id;
  RETURN false;
END;
$$;

CREATE FUNCTION public.guard_ride_checkout()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('requested','searching') OR NEW.driver_id IS NOT NULL
      OR NEW.payment_status <> 'pending' OR NEW.ride_payment_managed OR NEW.actual_fare IS NOT NULL
      OR NEW.fare_breakdown IS NULL OR NEW.estimated_fare IS NULL OR NEW.estimated_fare <= 0
      OR NEW.started_at IS NOT NULL OR NEW.completed_at IS NOT NULL
      OR (NEW.payment_method <> 'card' AND NEW.ride_card_id IS NOT NULL)
      OR (NEW.payment_method = 'card' AND NOT EXISTS (
        SELECT 1 FROM public.payment_instruments
        WHERE id = NEW.ride_card_id AND user_id = auth.uid() AND provider = 'payfast' AND status = 'active'
      )) THEN
      RAISE EXCEPTION 'Invalid ride booking';
    END IF;
  ELSIF (NEW.passenger_id, NEW.payment_method, NEW.ride_card_id, NEW.payment_status, NEW.ride_payment_managed,
        NEW.actual_fare, NEW.started_at, NEW.completed_at) IS DISTINCT FROM
        (OLD.passenger_id, OLD.payment_method, OLD.ride_card_id, OLD.payment_status, OLD.ride_payment_managed,
        OLD.actual_fare, OLD.started_at, OLD.completed_at)
    OR (NEW.status IS DISTINCT FROM OLD.status AND (
      OLD.status IN ('in_progress','completed') OR NEW.status IN ('in_progress','completed')
      OR (NEW.status IN ('arriving','arrived') AND NOT EXISTS (
        SELECT 1 FROM public.drivers WHERE id = OLD.driver_id AND user_id = auth.uid()
      ))
    )) THEN
    RAISE EXCEPTION 'Use the ride lifecycle actions' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
-- Run after trg_price_ride_on_request so fare validation sees the server quote.
CREATE TRIGGER zz_guard_ride_checkout BEFORE INSERT OR UPDATE ON public.rides
  FOR EACH ROW EXECUTE FUNCTION public.guard_ride_checkout();

CREATE FUNCTION public.start_verified_ride(p_ride_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.rides;
BEGIN
  SELECT * INTO r FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.drivers WHERE id = r.driver_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Ride unavailable' USING ERRCODE = '42501';
  END IF;
  IF r.status = 'in_progress' THEN RETURN; END IF;
  IF r.status <> 'arrived' OR NOT EXISTS (SELECT 1 FROM public.trip_pins WHERE ride_id = r.id AND verified AND verified_driver_id = r.driver_id) THEN
    RAISE EXCEPTION 'Verify the passenger PIN before starting';
  END IF;
  UPDATE public.rides SET status = 'in_progress', started_at = now() WHERE id = r.id;
END;
$$;

CREATE FUNCTION public.settle_ride(p_ride_id uuid, p_complete boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.rides;
  v_driver boolean;
  v_status text;
  v_balance numeric;
BEGIN
  SELECT * INTO r FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  SELECT EXISTS (SELECT 1 FROM public.drivers WHERE id = r.driver_id AND user_id = auth.uid()) INTO v_driver;
  IF r.id IS NULL OR NOT (v_driver OR (NOT p_complete AND r.passenger_id = auth.uid() AND r.status = 'completed'))
      OR auth.uid() IS NULL OR p_complete IS NULL THEN
    RAISE EXCEPTION 'Ride unavailable' USING ERRCODE = '42501';
  END IF;
  IF r.status = 'in_progress' AND p_complete THEN
    IF r.estimated_fare IS NULL OR r.estimated_fare <= 0 OR r.estimated_fare = 'NaN'::numeric THEN
      RAISE EXCEPTION 'Ride fare is unavailable';
    END IF;
    UPDATE public.rides SET status = 'completed', actual_fare = r.estimated_fare, completed_at = now(), ride_payment_managed = true,
      payment_status = CASE WHEN r.payment_method = 'cash' THEN 'completed' ELSE 'pending' END
      WHERE id = r.id RETURNING * INTO r;
  ELSIF r.status <> 'completed' THEN
    RAISE EXCEPTION 'Ride must be in progress';
  END IF;

  IF NOT r.ride_payment_managed THEN RAISE EXCEPTION 'Ride has no managed payment'; END IF;
  v_status := r.payment_status;
  IF r.payment_method = 'wallet' AND v_status IN ('pending','failed') AND r.actual_fare > 0 THEN
    SELECT available_balance INTO v_balance FROM public.wallets
      WHERE user_id = r.passenger_id AND status = 'active' FOR UPDATE;
    v_status := 'failed';
    IF v_balance >= r.actual_fare THEN
      PERFORM public.debit_wallet(r.passenger_id, 'available', r.actual_fare, 'purchase',
        'wallet', NULL, 'ride', r.id::text);
      v_status := 'completed';
    END IF;
    UPDATE public.rides SET payment_status = v_status WHERE id = r.id AND payment_status <> v_status;
  END IF;
  RETURN jsonb_build_object('payment_status', v_status, 'payment_method', r.payment_method);
END;
$$;

CREATE FUNCTION public.begin_ride_card_charge(p_ride_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.rides; token text;
BEGIN
  SELECT * INTO r FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'completed' OR r.payment_method <> 'card'
    OR NOT r.ride_payment_managed OR r.payment_status <> 'pending' OR r.actual_fare IS NULL OR r.actual_fare <= 0 THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.ride_card_charges WHERE ride_id = r.id) THEN RETURN NULL; END IF;
  SELECT provider_token INTO token FROM public.payment_instruments
    WHERE id = r.ride_card_id AND user_id = r.passenger_id AND provider = 'payfast' AND status = 'active';
  IF token IS NULL THEN
    UPDATE public.rides SET payment_status = 'failed' WHERE id = r.id;
    RETURN NULL;
  END IF;
  INSERT INTO public.ride_card_charges(ride_id) VALUES (r.id);
  RETURN jsonb_build_object('token', token, 'amount_minor', (r.actual_fare * 100)::bigint);
END;
$$;

CREATE FUNCTION public.finish_ride_card_charge(p_ride_id uuid, p_state text, p_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('succeeded','failed','unknown') THEN RAISE EXCEPTION 'Invalid charge outcome'; END IF;
  PERFORM id FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  UPDATE public.ride_card_charges SET state = p_state, provider_reference = p_reference
    WHERE ride_id = p_ride_id AND state IN ('processing','unknown');
  IF FOUND AND p_state <> 'unknown' THEN
    UPDATE public.rides SET payment_status = CASE WHEN p_state = 'succeeded' THEN 'completed' ELSE 'failed' END
      WHERE id = p_ride_id AND payment_status = 'pending';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ride_pin_state(uuid,boolean), public.generate_trip_pin(uuid),
  public.verify_trip_pin(uuid,text), public.start_verified_ride(uuid), public.settle_ride(uuid,boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ride_pin_state(uuid,boolean), public.verify_trip_pin(uuid,text),
  public.start_verified_ride(uuid), public.settle_ride(uuid,boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.begin_ride_card_charge(uuid), public.finish_ride_card_charge(uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.begin_ride_card_charge(uuid), public.finish_ride_card_charge(uuid,text,text) TO service_role;

COMMIT;

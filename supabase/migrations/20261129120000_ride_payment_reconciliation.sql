BEGIN;

ALTER TABLE public.ride_card_charges
  ADD COLUMN resolved_at timestamptz,
  ADD COLUMN resolved_by uuid,
  ADD COLUMN resolution_note text;

CREATE FUNCTION public.list_ride_card_payment_exceptions()
RETURNS TABLE (ride_id uuid, amount numeric, state text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_admin(auth.uid()),false) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT charge.ride_id, ride.actual_fare, charge.state, charge.created_at
    FROM public.ride_card_charges charge JOIN public.rides ride ON ride.id = charge.ride_id
    WHERE ride.payment_status = 'pending'
      AND (charge.state = 'unknown' OR (charge.state = 'processing' AND charge.created_at <= now() - interval '5 minutes'))
    ORDER BY charge.created_at DESC LIMIT 100;
END;
$$;

CREATE FUNCTION public.reconcile_ride_card_payment(p_ride_id uuid, p_paid boolean, p_provider_reference text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  charge public.ride_card_charges;
  ref text := nullif(btrim(p_provider_reference),'');
  note text := nullif(btrim(p_note),'');
  v_payment_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_admin(auth.uid()),false) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_paid IS NULL OR note IS NULL OR length(note) > 500 OR (p_paid AND ref IS NULL) OR length(ref) > 160 THEN
    RAISE EXCEPTION 'Enter provider evidence and the charge result';
  END IF;
  SELECT payment_status INTO v_payment_status FROM public.rides WHERE id = p_ride_id FOR UPDATE;
  SELECT * INTO charge FROM public.ride_card_charges WHERE ride_id = p_ride_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ride charge not found'; END IF;
  IF charge.resolved_at IS NOT NULL AND charge.state = (CASE WHEN p_paid THEN 'succeeded' ELSE 'failed' END)
    AND charge.provider_reference IS NOT DISTINCT FROM ref AND charge.resolution_note = note THEN RETURN; END IF;
  IF v_payment_status IS DISTINCT FROM 'pending' OR (
    charge.state <> 'unknown' AND (charge.state <> 'processing' OR charge.created_at > now() - interval '5 minutes')
  ) THEN
    RAISE EXCEPTION 'Ride charge is not awaiting reconciliation';
  END IF;
  PERFORM public.finish_ride_card_charge(p_ride_id, CASE WHEN p_paid THEN 'succeeded' ELSE 'failed' END, ref);
  UPDATE public.ride_card_charges SET resolved_at = now(), resolved_by = auth.uid(), resolution_note = note
    WHERE ride_id = p_ride_id;
END;
$$;
REVOKE ALL ON FUNCTION public.list_ride_card_payment_exceptions(), public.reconcile_ride_card_payment(uuid,boolean,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_ride_card_payment_exceptions(), public.reconcile_ride_card_payment(uuid,boolean,text,text)
  TO authenticated;


CREATE OR REPLACE FUNCTION public.uc_on_ride()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rides integer;
  v_referrer uuid;
BEGIN
  BEGIN
    IF NEW.status = 'completed'
      AND (NOT NEW.ride_payment_managed OR NEW.payment_status = 'completed')
      AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed'
        OR (NEW.ride_payment_managed AND OLD.payment_status IS DISTINCT FROM 'completed')) THEN
      IF NEW.passenger_id IS NOT NULL AND (NEW.ride_payment_managed OR NOT public.uc_actor_is(NEW.passenger_id)) THEN
        PERFORM public.uc_award(NEW.passenger_id, 'ride_cashback', 'ride_cashback:' || NEW.id,
          public.uc_cashback(NEW.passenger_id, COALESCE(NEW.actual_fare, NEW.estimated_fare)), 'ride', NEW.id::text,
          'Cashback on ride ' || left(NEW.id::text, 8));
        PERFORM public.uc_award(NEW.passenger_id, 'first_ride', 'first_ride:' || NEW.passenger_id, NULL, 'ride', NEW.id::text);

        SELECT count(*) INTO v_rides FROM public.rides WHERE passenger_id = NEW.passenger_id AND status = 'completed'
          AND (NOT ride_payment_managed OR payment_status = 'completed');
        IF v_rides >= 10 THEN PERFORM public.uc_award(NEW.passenger_id, 'rides_10', 'rides_10:' || NEW.passenger_id, NULL, 'ride', NEW.id::text); END IF;
        IF v_rides >= 50 THEN PERFORM public.uc_award(NEW.passenger_id, 'rides_50', 'rides_50:' || NEW.passenger_id, NULL, 'ride', NEW.id::text); END IF;

        v_referrer := public.uc_referrer_of(NEW.passenger_id);
        IF v_referrer IS NOT NULL THEN
          PERFORM public.uc_award(v_referrer, 'referral_first_ride', 'referral_first_ride:' || NEW.passenger_id, NULL, 'referral', NEW.passenger_id::text);
        END IF;
      END IF;

      IF NEW.driver_id IS NOT NULL THEN
        PERFORM public.uc_driver_milestones(NEW.driver_id);
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'uc_on_ride: %', SQLERRM;
  END;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS uc_ride_rewards ON public.rides;
CREATE TRIGGER uc_ride_rewards AFTER INSERT OR UPDATE OF status, payment_status ON public.rides
  FOR EACH ROW EXECUTE FUNCTION public.uc_on_ride();

COMMIT;

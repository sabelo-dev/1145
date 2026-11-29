BEGIN;

-- Per-account simulation. No production offer, wallet, payment provider,
-- participant acceptance record or accounting ledger references this table.
CREATE TABLE xixlv.demo_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  term_days integer NOT NULL CHECK (term_days IN (30,60,90)),
  principal_cents bigint NOT NULL CHECK (principal_cents BETWEEN 10000 AND 5000000),
  maturity_cents bigint NOT NULL CHECK (maturity_cents >= principal_cents),
  funding_date date NOT NULL,
  maturity_date date NOT NULL CHECK (maturity_date = funding_date+term_days),
  expires_at timestamptz NOT NULL,
  agreement_hash text NOT NULL,
  funded_at timestamptz,
  UNIQUE (user_id,request_id)
);
CREATE INDEX ON xixlv.demo_positions(user_id,expires_at);

CREATE TABLE xixlv.demo_repayments (
  position_id uuid NOT NULL REFERENCES xixlv.demo_positions(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (position_id,request_id)
);
ALTER TABLE xixlv.demo_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE xixlv.demo_repayments ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.xixlv_demo_portfolio()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to use the demo' USING ERRCODE='42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.expires_at DESC) FROM (
    SELECT d.id,d.term_days,d.principal_cents::text,d.maturity_cents::text,d.funding_date,d.maturity_date,
      d.expires_at,d.agreement_hash,d.funded_at,
      coalesce((SELECT sum(r.amount_cents) FROM xixlv.demo_repayments r WHERE r.position_id=d.id),0)::text AS repaid_cents
    FROM xixlv.demo_positions d WHERE d.user_id=auth.uid()
    ORDER BY d.expires_at DESC LIMIT 100
  ) p),'[]');
END;
$$;

CREATE FUNCTION public.xixlv_demo_reserve(p_request uuid,p_term integer,p_principal bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  existing xixlv.demo_positions;
  available bigint;
  amount bigint;
  local_day date := (now() AT TIME ZONE 'Africa/Johannesburg')::date;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to use the demo' USING ERRCODE='42501'; END IF;
  IF p_request IS NULL OR p_term IS NULL OR p_term NOT IN (30,60,90) OR p_principal IS NULL OR p_principal NOT BETWEEN 10000 AND 5000000 THEN
    RAISE EXCEPTION 'Choose 30, 60 or 90 days and R100 to R50,000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('xixlv-demo:'||actor::text,0));
  SELECT * INTO existing FROM xixlv.demo_positions WHERE user_id=actor AND request_id=p_request;
  IF FOUND THEN
    IF existing.term_days <> p_term OR existing.principal_cents <> p_principal THEN
      RAISE EXCEPTION 'Simulation request has already been used';
    END IF;
    RETURN existing.id;
  END IF;
  SELECT 10000000-coalesce(sum(principal_cents),0) INTO available FROM xixlv.demo_positions
    WHERE user_id=actor AND (funded_at IS NOT NULL OR expires_at > clock_timestamp());
  IF available < p_principal THEN RAISE EXCEPTION 'The shared mock batch has insufficient capacity'; END IF;
  amount := (public.xixlv_preview_return(p_principal,1200,p_term,'annual_simple',local_day)->>'maturity_cents')::bigint;
  INSERT INTO xixlv.demo_positions(user_id,request_id,term_days,principal_cents,maturity_cents,funding_date,maturity_date,expires_at,agreement_hash)
    VALUES(actor,p_request,p_term,p_principal,amount,local_day,local_day+p_term,clock_timestamp()+interval '15 minutes',
      encode(sha256(convert_to(format('XIXLV SIMULATION v1 | Demo Apparel Trading | 12%% annual simple ACT/365 | %s | %s | %s | %s',
        p_term,p_principal,amount,to_char(local_day,'YYYY-MM-DD')),'UTF8')),'hex')) RETURNING * INTO existing;
  RETURN existing.id;
END;
$$;

CREATE FUNCTION public.xixlv_demo_confirm(p_id uuid,p_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); position xixlv.demo_positions;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to use the demo' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('xixlv-demo:'||actor::text,0));
  SELECT * INTO position FROM xixlv.demo_positions WHERE id=p_id AND user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Demo reservation unavailable' USING ERRCODE='42501'; END IF;
  IF p_hash IS DISTINCT FROM position.agreement_hash THEN RAISE EXCEPTION 'The simulation terms do not match'; END IF;
  IF position.funded_at IS NOT NULL THEN RETURN; END IF;
  IF position.expires_at <= clock_timestamp() OR position.funding_date <> (clock_timestamp() AT TIME ZONE 'Africa/Johannesburg')::date THEN
    RAISE EXCEPTION 'Demo quote expired. Reserve a new quote';
  END IF;
  UPDATE xixlv.demo_positions SET funded_at=clock_timestamp() WHERE id=position.id;
END;
$$;

CREATE FUNCTION public.xixlv_demo_repay(p_id uuid,p_request uuid,p_cents bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE position xixlv.demo_positions; existing bigint; remaining bigint;
BEGIN
  SELECT * INTO position FROM xixlv.demo_positions WHERE id=p_id AND user_id=auth.uid() AND funded_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Demo position unavailable' USING ERRCODE='42501'; END IF;
  IF p_request IS NULL OR p_cents IS NULL OR p_cents <= 0 THEN RAISE EXCEPTION 'Enter a positive mock repayment'; END IF;
  SELECT amount_cents INTO existing FROM xixlv.demo_repayments WHERE position_id=p_id AND request_id=p_request;
  IF FOUND THEN
    IF p_cents <> existing THEN RAISE EXCEPTION 'Simulation request has already been used'; END IF;
    RETURN;
  END IF;
  SELECT position.maturity_cents-coalesce(sum(amount_cents),0) INTO remaining
    FROM xixlv.demo_repayments WHERE position_id=p_id;
  IF p_cents > remaining THEN RAISE EXCEPTION 'Mock repayment exceeds the remaining obligation'; END IF;
  INSERT INTO xixlv.demo_repayments(position_id,request_id,amount_cents) VALUES(p_id,p_request,p_cents);
END;
$$;

REVOKE ALL ON FUNCTION public.xixlv_demo_portfolio(), public.xixlv_demo_reserve(uuid,integer,bigint),
  public.xixlv_demo_confirm(uuid,text), public.xixlv_demo_repay(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.xixlv_demo_portfolio(), public.xixlv_demo_reserve(uuid,integer,bigint),
  public.xixlv_demo_confirm(uuid,text), public.xixlv_demo_repay(uuid,uuid,bigint) TO authenticated;

COMMIT;

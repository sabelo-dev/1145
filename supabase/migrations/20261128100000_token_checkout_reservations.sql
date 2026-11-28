BEGIN;

ALTER FUNCTION public.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid)
  SET SCHEMA token_ledger;
REVOKE EXECUTE ON FUNCTION token_ledger.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- Historical aggregate holds have no trustworthy order provenance.
DO $$
BEGIN
  LOCK TABLE token_ledger.transactions IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM token_ledger.transactions WHERE operation IN ('reserve', 'capture', 'release')) THEN
    RAISE EXCEPTION 'reconcile_legacy_token_holds_before_reservation_migration';
  END IF;
END;
$$;

CREATE TABLE token_ledger.checkout_quotes (
  id uuid PRIMARY KEY,
  order_kind text NOT NULL CHECK (order_kind IN ('order', 'food', 'auction', 'service')),
  order_id uuid NOT NULL,
  wallet_id uuid NOT NULL REFERENCES token_ledger.wallets(id),
  asset_id uuid NOT NULL REFERENCES token_ledger.token_types(id),
  token_units bigint NOT NULL CHECK (token_units BETWEEN 1 AND 1000000000000000),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  cash_cents bigint NOT NULL CHECK (cash_cents >= 0 AND cash_cents < total_cents),
  rate_numerator bigint NOT NULL CHECK (rate_numerator > 0),
  rate_denominator bigint NOT NULL CHECK (rate_denominator > 0),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (total_cents - cash_cents = div(token_units::numeric * rate_numerator, rate_denominator)),
  UNIQUE (id, order_kind, order_id)
);

CREATE TRIGGER guard_checkout_quotes BEFORE UPDATE OR DELETE ON token_ledger.checkout_quotes
  FOR EACH ROW EXECUTE FUNCTION token_ledger.guard_posted();

CREATE TABLE token_ledger.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL UNIQUE,
  order_kind text NOT NULL,
  order_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'captured', 'released')),
  hold_transaction_id uuid NOT NULL UNIQUE REFERENCES token_ledger.transactions(id),
  resolution_transaction_id uuid UNIQUE REFERENCES token_ledger.transactions(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (quote_id, order_kind, order_id) REFERENCES token_ledger.checkout_quotes(id, order_kind, order_id),
  CHECK ((status = 'held') = (resolution_transaction_id IS NULL))
);
CREATE UNIQUE INDEX reservations_open_or_captured_order
  ON token_ledger.reservations (order_kind, order_id) WHERE status IN ('held', 'captured');

ALTER TABLE token_ledger.checkout_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON token_ledger.checkout_quotes, token_ledger.reservations FROM PUBLIC, anon, authenticated, service_role;

-- Keep the existing service RPC for non-checkout postings. The private
-- primitive is reachable only through the reservation workflow for holds.
CREATE FUNCTION public.post_token_ledger(
  p_actor_id uuid, p_operation text, p_idempotency_key text, p_reference_id uuid,
  p_debit_account uuid, p_credit_account uuid, p_quantity bigint, p_reversal_of uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_operation IS NULL OR p_operation NOT IN ('issue', 'expire', 'reverse')
      OR (p_operation = 'reverse' AND NOT EXISTS (
        SELECT 1 FROM token_ledger.transactions WHERE id = p_reversal_of AND operation IN ('issue', 'expire')
      )) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'token_operation_requires_workflow';
  END IF;
  RETURN token_ledger.post_token_ledger(p_actor_id, p_operation, p_idempotency_key, p_reference_id,
    p_debit_account, p_credit_account, p_quantity, p_reversal_of);
END;
$$;

-- The trusted checkout backend supplies an authoritative quote after verifying
-- order ownership, price and eligibility. A successful quote ID is its own
-- idempotency key and cannot subsequently be bound to a different snapshot.
CREATE FUNCTION public.reserve_checkout_tokens(
  p_quote_id uuid, p_order_kind text, p_order_id uuid, p_owner_id uuid, p_asset_code text,
  p_token_units bigint, p_total_cents bigint, p_cash_cents bigint,
  p_rate_numerator bigint, p_rate_denominator bigint, p_expires_at timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_wallet uuid;
  v_asset uuid;
  v_quote token_ledger.checkout_quotes%ROWTYPE;
  v_reservation uuid;
  v_available uuid;
  v_held uuid;
  v_transaction uuid;
BEGIN
  SELECT id INTO v_wallet FROM token_ledger.wallets WHERE owner_id = p_owner_id;
  SELECT id INTO v_asset FROM token_ledger.token_types WHERE code = p_asset_code;
  IF v_wallet IS NULL OR v_asset IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_checkout_wallet_or_asset';
  END IF;

  -- Serializes first use and replays of the same quote ID.
  PERFORM pg_advisory_xact_lock(hashtextextended('token_checkout_quote:' || p_quote_id::text, 0));
  SELECT * INTO v_quote FROM token_ledger.checkout_quotes WHERE id = p_quote_id;
  IF FOUND THEN
    IF (v_quote.order_kind, v_quote.order_id, v_quote.wallet_id, v_quote.asset_id, v_quote.token_units,
        v_quote.total_cents, v_quote.cash_cents, v_quote.rate_numerator, v_quote.rate_denominator, v_quote.expires_at)
      IS DISTINCT FROM (p_order_kind, p_order_id, v_wallet, v_asset, p_token_units,
        p_total_cents, p_cash_cents, p_rate_numerator, p_rate_denominator, p_expires_at) THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'token_quote_conflict';
    END IF;
    SELECT id INTO STRICT v_reservation FROM token_ledger.reservations WHERE quote_id = p_quote_id;
    RETURN v_reservation;
  END IF;

  IF p_expires_at IS NULL OR p_expires_at <= clock_timestamp()
      OR p_expires_at > clock_timestamp() + interval '15 minutes' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_quote_expiry';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('token_checkout_order:' || p_order_kind || ':' || p_order_id::text, 0));

  IF EXISTS (
    SELECT 1 FROM token_ledger.reservations
    WHERE order_kind = p_order_kind AND order_id = p_order_id AND status IN ('held', 'captured')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'token_order_already_reserved';
  END IF;

  INSERT INTO token_ledger.checkout_quotes (id, order_kind, order_id, wallet_id, asset_id, token_units,
      total_cents, cash_cents, rate_numerator, rate_denominator, expires_at)
    VALUES (p_quote_id, p_order_kind, p_order_id, v_wallet, v_asset, p_token_units,
      p_total_cents, p_cash_cents, p_rate_numerator, p_rate_denominator, p_expires_at);

  SELECT id INTO v_available FROM token_ledger.accounts
    WHERE wallet_id = v_wallet AND asset_id = v_asset AND purpose = 'available';
  SELECT id INTO v_held FROM token_ledger.accounts
    WHERE wallet_id = v_wallet AND asset_id = v_asset AND purpose = 'held';

  v_transaction := token_ledger.post_token_ledger(p_owner_id, 'reserve', p_quote_id::text,
    p_quote_id, v_available, v_held, p_token_units);
  INSERT INTO token_ledger.reservations (quote_id, order_kind, order_id, hold_transaction_id)
    VALUES (p_quote_id, p_order_kind, p_order_id, v_transaction) RETURNING id INTO v_reservation;

  IF p_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'token_quote_expired';
  END IF;
  RETURN v_reservation;
END;
$$;

-- Only the trusted backend may resolve a hold after verifying the payment or
-- cancellation. Both terminal transitions serialize on the same row.
CREATE FUNCTION public.resolve_checkout_tokens(p_reservation_id uuid, p_operation text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reservation token_ledger.reservations%ROWTYPE;
  v_quote token_ledger.checkout_quotes%ROWTYPE;
  v_owner uuid;
  v_held uuid;
  v_destination uuid;
  v_transaction uuid;
  v_status text;
BEGIN
  IF p_operation IS NULL OR p_operation NOT IN ('capture', 'release') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_resolution';
  END IF;
  v_status := CASE p_operation WHEN 'capture' THEN 'captured' ELSE 'released' END;
  SELECT * INTO v_reservation FROM token_ledger.reservations WHERE id = p_reservation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unknown_token_reservation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('token_checkout_order:' || v_reservation.order_kind || ':' || v_reservation.order_id::text, 0));
  SELECT * INTO STRICT v_reservation FROM token_ledger.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF v_reservation.status = v_status THEN
    RETURN v_reservation.resolution_transaction_id;
  END IF;
  IF v_reservation.status <> 'held' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'token_reservation_already_resolved';
  END IF;

  SELECT * INTO STRICT v_quote FROM token_ledger.checkout_quotes WHERE id = v_reservation.quote_id;
  IF p_operation = 'capture' AND v_quote.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'token_reservation_expired';
  END IF;
  SELECT owner_id INTO STRICT v_owner FROM token_ledger.wallets WHERE id = v_quote.wallet_id;
  SELECT account_id INTO STRICT v_held FROM token_ledger.entries
    WHERE transaction_id = v_reservation.hold_transaction_id AND signed_amount > 0;
  IF p_operation = 'release' THEN
    SELECT account_id INTO STRICT v_destination FROM token_ledger.entries
      WHERE transaction_id = v_reservation.hold_transaction_id AND signed_amount < 0;
  ELSE
    SELECT id INTO v_destination FROM token_ledger.accounts
      WHERE wallet_id IS NULL AND asset_id = v_quote.asset_id AND purpose = 'redemption';
  END IF;

  v_transaction := token_ledger.post_token_ledger(v_owner, p_operation, v_reservation.quote_id::text,
    v_reservation.quote_id, v_held, v_destination, v_quote.token_units);
  IF p_operation = 'capture' AND v_quote.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'token_reservation_expired';
  END IF;
  UPDATE token_ledger.reservations SET status = v_status, resolution_transaction_id = v_transaction
    WHERE id = p_reservation_id;
  RETURN v_transaction;
END;
$$;

REVOKE ALL ON FUNCTION public.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid),
  public.reserve_checkout_tokens(uuid, text, uuid, uuid, text, bigint, bigint, bigint, bigint, bigint, timestamptz),
  public.resolve_checkout_tokens(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid),
  public.reserve_checkout_tokens(uuid, text, uuid, uuid, text, bigint, bigint, bigint, bigint, bigint, timestamptz),
  public.resolve_checkout_tokens(uuid, text) TO service_role;

COMMIT;

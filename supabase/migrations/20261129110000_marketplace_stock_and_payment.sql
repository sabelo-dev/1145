BEGIN;

CREATE TABLE public.marketplace_stock_holds (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  cash_due numeric(14,2),
  request_id uuid UNIQUE,
  request_fingerprint bytea,
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held','consumed','released'))
);
CREATE INDEX marketplace_holds_expiry ON public.marketplace_stock_holds (expires_at) WHERE state = 'held';

CREATE TABLE public.marketplace_stock_hold_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.marketplace_stock_holds(order_id) ON DELETE RESTRICT,
  product_id uuid NOT NULL,
  variation_id uuid,
  quantity integer NOT NULL CHECK (quantity > 0)
);
CREATE INDEX marketplace_hold_lines_order ON public.marketplace_stock_hold_lines (order_id);

CREATE TABLE public.marketplace_payfast_receipts (
  provider_reference text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  outcome text NOT NULL CHECK (outcome IN ('paid','refund_due')),
  reason text,
  refund_reference text UNIQUE,
  refunded_at timestamptz,
  refunded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX marketplace_payfast_receipts_order ON public.marketplace_payfast_receipts(order_id);
CREATE INDEX marketplace_payfast_receipts_refunds ON public.marketplace_payfast_receipts(created_at DESC)
  WHERE outcome = 'refund_due' AND refunded_at IS NULL;

ALTER TABLE public.marketplace_stock_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_stock_hold_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_payfast_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_stock_holds, public.marketplace_stock_hold_lines,
  public.marketplace_payfast_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.marketplace_payfast_receipts TO authenticated, service_role;
CREATE POLICY marketplace_receipt_admin_read ON public.marketplace_payfast_receipts FOR SELECT TO authenticated
  USING ((SELECT public.is_admin(auth.uid())));

-- Both the till and online checkout acquire row locks on the same stock.
-- A custom error lets legacy PayFast orders enter the refund queue while
-- preserving atomic rollback for partial stock deductions.
CREATE FUNCTION public.marketplace_take_stock(p_order_id uuid, p_record_hold boolean)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE line record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = p_order_id) THEN
    RAISE EXCEPTION 'Order has no items' USING ERRCODE = 'LX001';
  END IF;
  FOR line IN
    SELECT i.product_id, i.variation_id, i.store_id, sum(i.quantity)::integer AS quantity
    FROM public.order_items i
    LEFT JOIN public.products p ON p.id = i.product_id
    WHERE i.order_id = p_order_id AND NOT coalesce(i.is_preorder, false)
      AND p.product_type IS DISTINCT FROM 'downloadable'
    GROUP BY i.product_id, i.variation_id, i.store_id
    ORDER BY i.product_id, i.variation_id NULLS FIRST, i.store_id
  LOOP
    IF line.quantity IS NULL OR line.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid order quantity' USING ERRCODE = 'LX001';
    END IF;
    IF line.variation_id IS NULL THEN
      UPDATE public.products SET quantity = quantity - line.quantity
        WHERE id = line.product_id AND store_id = line.store_id AND quantity >= line.quantity;
    ELSE
      UPDATE public.product_variations v SET quantity = v.quantity - line.quantity
        FROM public.products p
        WHERE v.id = line.variation_id AND v.product_id = line.product_id
          AND p.id = v.product_id AND p.store_id = line.store_id AND v.quantity >= line.quantity;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stock changed. Review your cart and try again.' USING ERRCODE = 'LX001';
    END IF;
    IF p_record_hold THEN
      INSERT INTO public.marketplace_stock_hold_lines(order_id, product_id, variation_id, quantity)
        VALUES (p_order_id, line.product_id, line.variation_id, line.quantity);
    END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION public.marketplace_release_cancelled_hold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE line record;
BEGIN
  IF OLD.status IS DISTINCT FROM 'pending' OR OLD.payment_status IS DISTINCT FROM 'pending' OR NEW.status IS DISTINCT FROM 'cancelled' THEN RETURN NEW; END IF;
  -- The customer-cancel RPC already returns UCoin. Expiry and gateway
  -- cancellation share the same marker so each order refunds once.
  IF coalesce(OLD.ucoin_spent, 0) > 0 AND NOT EXISTS (
    SELECT 1 FROM public.order_events WHERE order_id = OLD.id AND event_type = 'ucoin_refunded'
  ) THEN
    UPDATE public.ucoin_wallets SET balance = balance + OLD.ucoin_spent,
      lifetime_spent = greatest(coalesce(lifetime_spent, 0) - OLD.ucoin_spent, 0), updated_at = now()
      WHERE user_id = OLD.user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order UCoin wallet unavailable'; END IF;
    INSERT INTO public.ucoin_transactions(user_id, amount, type, category, description, reference_id, reference_type)
      VALUES (OLD.user_id, OLD.ucoin_spent, 'earn', 'order_refund', 'UCoin returned: order cancelled', OLD.id::text, 'order');
    INSERT INTO public.order_events(order_id, event_type, status, title, actor, metadata)
      VALUES (OLD.id, 'ucoin_refunded', 'cancelled', 'UCoin returned', 'system',
        jsonb_build_object('ucoin', OLD.ucoin_spent, 'zar', OLD.ucoin_value_zar));
  END IF;
  UPDATE public.marketplace_stock_holds SET state = 'released' WHERE order_id = OLD.id AND state = 'held';
  IF NOT FOUND THEN RETURN NEW; END IF;
  FOR line IN SELECT * FROM public.marketplace_stock_hold_lines WHERE order_id = OLD.id
    ORDER BY product_id, variation_id NULLS FIRST
  LOOP
    IF line.variation_id IS NULL THEN
      UPDATE public.products SET quantity = coalesce(quantity, 0) + line.quantity WHERE id = line.product_id;
    ELSE
      UPDATE public.product_variations SET quantity = coalesce(quantity, 0) + line.quantity
        WHERE id = line.variation_id AND product_id = line.product_id;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;
CREATE TRIGGER marketplace_release_cancelled_hold BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.marketplace_release_cancelled_hold();

CREATE FUNCTION public.start_marketplace_checkout(
  p_user uuid, p_total numeric, p_shipping jsonb, p_promo_code text, p_promo_discount numeric,
  p_promotion_ids uuid[], p_lines jsonb, p_request_id uuid DEFAULT NULL, p_intent jsonb DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order uuid; v_previous bytea;
BEGIN
  IF p_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('marketplace-checkout:' || p_request_id::text, 0));
    SELECT h.order_id, h.request_fingerprint INTO v_order, v_previous
      FROM public.marketplace_stock_holds h JOIN public.orders o ON o.id = h.order_id
      WHERE h.request_id = p_request_id AND o.user_id = p_user;
    IF FOUND THEN
      IF v_previous IS DISTINCT FROM sha256(convert_to(p_intent::text, 'UTF8')) THEN
        RAISE EXCEPTION 'This checkout request has already been used for a different cart.' USING ERRCODE = 'LX001';
      END IF;
      RETURN v_order;
    END IF;
  END IF;
  INSERT INTO public.orders(user_id, total, shipping_address, promo_code, promo_discount, promotion_ids,
    status, payment_method, payment_status, payment_gateway)
  VALUES (p_user, p_total, p_shipping, p_promo_code, p_promo_discount, p_promotion_ids,
    'pending', 'payfast', 'pending', 'payfast') RETURNING id INTO v_order;

  INSERT INTO public.order_items(order_id, product_id, variation_id, store_id, quantity, price, is_preorder, status, merchant_status)
  SELECT v_order, l.product_id, l.variation_id, l.store_id, l.quantity, l.price, l.is_preorder, 'pending', 'pending'
  FROM jsonb_to_recordset(p_lines) l(product_id uuid, variation_id uuid, store_id uuid, quantity integer, price numeric, is_preorder boolean);

  INSERT INTO public.marketplace_stock_holds(order_id, expires_at, request_id, request_fingerprint)
    VALUES (v_order, now() + interval '20 minutes', p_request_id, CASE WHEN p_request_id IS NOT NULL THEN sha256(convert_to(p_intent::text, 'UTF8')) END);
  PERFORM public.marketplace_take_stock(v_order, true);
  RETURN v_order;
END;
$$;

CREATE FUNCTION public.resume_marketplace_checkout(p_user uuid, p_request_id uuid, p_intent jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.orders; v_snapshot bytea;
BEGIN
  SELECT h.request_fingerprint INTO v_snapshot FROM public.marketplace_stock_holds h
    JOIN public.orders order_row ON order_row.id = h.order_id
    WHERE h.request_id = p_request_id AND order_row.user_id = p_user;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_snapshot IS DISTINCT FROM sha256(convert_to(p_intent::text, 'UTF8')) THEN
    RAISE EXCEPTION 'This checkout request has already been used for a different cart.' USING ERRCODE = 'LX001';
  END IF;
  SELECT order_row.* INTO STRICT o FROM public.orders order_row JOIN public.marketplace_stock_holds h ON h.order_id = order_row.id
    WHERE h.request_id = p_request_id AND order_row.user_id = p_user;
  RETURN jsonb_build_object('order_id', o.id, 'total', o.total, 'status', o.status,
    'payment_status', o.payment_status, 'payment_method', o.payment_method);
END;
$$;
REVOKE ALL ON FUNCTION public.resume_marketplace_checkout(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resume_marketplace_checkout(uuid,uuid,jsonb) TO service_role;

CREATE FUNCTION public.arm_marketplace_checkout(p_order_id uuid, p_method text, p_metadata jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.orders; cash numeric; h public.marketplace_stock_holds;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  SELECT * INTO h FROM public.marketplace_stock_holds WHERE order_id = p_order_id;
  IF o.status IS DISTINCT FROM 'pending' OR o.payment_status IS DISTINCT FROM 'pending'
    OR h.state IS DISTINCT FROM 'held' OR h.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'Checkout expired. Review your cart and try again.' USING ERRCODE = 'LX001';
  END IF;
  cash := greatest(round(o.total - coalesce(o.ucoin_value_zar, 0), 2), 0);
  IF h.cash_due IS NULL THEN
    UPDATE public.marketplace_stock_holds SET cash_due = cash WHERE order_id = o.id;
    INSERT INTO public.order_payment_attempts(order_id,user_id,gateway,method,amount,status,reference,metadata)
    VALUES (o.id,o.user_id,CASE WHEN cash > 0 THEN 'payfast' WHEN o.total = 0 THEN 'promotion' ELSE 'ucoin' END,p_method,cash,
      'initiated','ORDER-' || o.id::text,coalesce(p_metadata, '{}'::jsonb));
  ELSE
    cash := h.cash_due;
  END IF;
  RETURN jsonb_build_object('cash_due',cash,'ucoin_discount',coalesce(o.ucoin_value_zar,0));
END;
$$;
REVOKE ALL ON FUNCTION public.arm_marketplace_checkout(uuid,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.arm_marketplace_checkout(uuid,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.redeem_ucoin_for_order(p_order_id uuid, p_ucoin integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_wallet RECORD;
  v_order RECORD;
  v_rate numeric := 0.10;
  v_value numeric;
  v_max_ucoin integer;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'You must be signed in.');
  END IF;
  IF p_ucoin IS NULL OR p_ucoin <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Enter how much UCoin to use.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Order not found.');
  END IF;
  IF v_order.status = 'pending' AND v_order.payment_status = 'pending'
    AND coalesce(v_order.ucoin_spent,0) = p_ucoin AND EXISTS (
      SELECT 1 FROM public.marketplace_stock_holds h WHERE h.order_id = p_order_id
        AND h.state = 'held' AND h.expires_at > clock_timestamp()
    ) THEN
    RETURN jsonb_build_object('success',true,'zar_amount',v_order.ucoin_value_zar);
  END IF;
  IF v_order.status IS DISTINCT FROM 'pending' OR v_order.payment_status IS DISTINCT FROM 'pending'
    OR EXISTS (
      SELECT 1 FROM public.marketplace_stock_holds h WHERE h.order_id = p_order_id
        AND (h.cash_due IS NOT NULL OR h.state <> 'held' OR h.expires_at <= clock_timestamp() OR coalesce(v_order.ucoin_spent,0) > 0)
    ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'UCoin can no longer be applied to this order.');
  END IF;

  SELECT * INTO v_wallet FROM public.ucoin_wallets WHERE user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No UCoin wallet found.');
  END IF;

  v_max_ucoin := LEAST(v_wallet.balance, CEIL(GREATEST(v_order.total - COALESCE(v_order.ucoin_value_zar, 0), 0) / v_rate));
  IF p_ucoin > v_max_ucoin THEN
    RETURN jsonb_build_object('success', false, 'error',
      format('You can use at most %s UCoin on this order.', v_max_ucoin), 'max_ucoin', v_max_ucoin);
  END IF;

  v_value := LEAST(ROUND(p_ucoin * v_rate, 2), GREATEST(v_order.total - COALESCE(v_order.ucoin_value_zar, 0), 0));

  UPDATE public.ucoin_wallets
  SET balance = balance - p_ucoin,
      lifetime_spent = COALESCE(lifetime_spent, 0) + p_ucoin,
      updated_at = now()
  WHERE user_id = v_user;

  INSERT INTO public.ucoin_transactions (user_id, amount, type, category, description, reference_id, reference_type)
  VALUES (v_user, p_ucoin, 'spend', 'marketplace_purchase',
          format('Paid R%s of order with UCoin', to_char(v_value, 'FM999999990.00')),
          p_order_id::text, 'order');

  UPDATE public.orders
  SET ucoin_spent = COALESCE(ucoin_spent, 0) + p_ucoin,
      ucoin_value_zar = COALESCE(ucoin_value_zar, 0) + v_value,
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.order_events (order_id, event_type, status, title, description, metadata)
  VALUES (p_order_id, 'ucoin_applied', v_order.status, 'UCoin applied',
          format('%s UCoin (R%s) was used towards this order.', p_ucoin, to_char(v_value, 'FM999999990.00')),
          jsonb_build_object('ucoin', p_ucoin, 'zar', v_value));

  RETURN jsonb_build_object('success', true, 'ucoin', p_ucoin, 'zar_value', v_value, 'zar_amount', v_value,
                            'remaining_due', GREATEST(v_order.total - v_order.ucoin_value_zar - v_value, 0));
END;
$$;

CREATE FUNCTION public.expire_marketplace_stock_holds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  WITH due AS (
    SELECT o.id FROM public.orders o JOIN public.marketplace_stock_holds h ON h.order_id = o.id
    WHERE o.status = 'pending' AND o.payment_status = 'pending' AND h.state = 'held' AND h.expires_at <= now()
    ORDER BY h.expires_at, o.id LIMIT 100 FOR UPDATE OF o SKIP LOCKED
  )
  UPDATE public.orders o SET status = 'cancelled', payment_status = 'cancelled', updated_at = now()
    FROM due WHERE o.id = due.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- The amount and order state are checked under the same lock as stock and
-- payment status. A PayFast receipt records the outcome once per payment ID.
CREATE FUNCTION public.settle_marketplace_checkout(
  p_order_id uuid, p_provider_reference text, p_amount numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.orders;
  h public.marketplace_stock_holds;
  receipt public.marketplace_payfast_receipts;
  expected numeric;
  reason text;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'not_found'); END IF;
  SELECT * INTO h FROM public.marketplace_stock_holds WHERE order_id = o.id;
  expected := coalesce(h.cash_due, greatest(round(o.total - coalesce(o.ucoin_value_zar, 0), 2), 0));

  IF p_provider_reference IS NOT NULL THEN
    IF btrim(p_provider_reference) = '' OR p_amount IS NULL OR p_amount <= 0 THEN
      RAISE EXCEPTION 'PayFast receipt is incomplete';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('marketplace-payfast:' || p_provider_reference, 0));
    SELECT * INTO receipt FROM public.marketplace_payfast_receipts WHERE provider_reference = p_provider_reference;
    IF FOUND THEN
      IF receipt.order_id <> o.id OR receipt.amount <> p_amount THEN
        RAISE EXCEPTION 'PayFast receipt conflicts with an earlier event';
      END IF;
      RETURN jsonb_build_object('outcome', 'duplicate', 'previous', receipt.outcome);
    END IF;
    IF p_amount <> expected THEN
      reason := 'amount_mismatch';
    ELSIF o.payment_status = 'paid' AND h.order_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.marketplace_payfast_receipts WHERE order_id = o.id
    ) THEN
      -- Historical paid orders predate the receipt register.
      RETURN jsonb_build_object('outcome', 'legacy_already_paid');
    ELSIF o.status IS DISTINCT FROM 'pending' OR o.payment_status IS DISTINCT FROM 'pending' THEN
      reason := 'order_closed';
    ELSIF h.order_id IS NOT NULL AND (h.state <> 'held' OR h.expires_at <= clock_timestamp() OR h.cash_due IS NULL) THEN
      reason := 'stock_hold_expired';
    END IF;
  ELSE
    IF h.cash_due IS DISTINCT FROM 0 OR (o.total > 0 AND coalesce(o.ucoin_spent, 0) <= 0) OR h.order_id IS NULL
      OR h.state <> 'held' OR h.expires_at <= clock_timestamp()
      OR o.status IS DISTINCT FROM 'pending' OR o.payment_status IS DISTINCT FROM 'pending' THEN
      RETURN jsonb_build_object('outcome', 'not_payable');
    END IF;
  END IF;

  IF reason IS NULL AND h.order_id IS NULL THEN
    BEGIN
      PERFORM public.marketplace_take_stock(o.id, false);
    EXCEPTION WHEN SQLSTATE 'LX001' THEN
      reason := 'stock_unavailable';
    END;
  END IF;

  IF reason IS NOT NULL THEN
    INSERT INTO public.marketplace_payfast_receipts(provider_reference,order_id,amount,outcome,reason,created_at) VALUES (p_provider_reference, o.id, p_amount, 'refund_due', reason, now());
    IF reason IN ('stock_hold_expired','stock_unavailable','amount_mismatch')
      AND o.status = 'pending' AND o.payment_status = 'pending' THEN
      UPDATE public.orders SET status = 'cancelled', payment_status = 'cancelled', updated_at = now() WHERE id = o.id;
    END IF;
    INSERT INTO public.order_events(order_id, event_type, status, title, description, actor, metadata)
      VALUES (o.id, 'payment_refund_due', CASE WHEN o.status = 'pending' THEN 'cancelled' ELSE o.status END, 'Payment requires a refund',
        'The payment arrived but could not be applied to this order. Contact support with your order number.',
        'system', jsonb_build_object('provider_reference', p_provider_reference, 'amount', p_amount, 'reason', reason));
    RETURN jsonb_build_object('outcome', 'refund_due', 'reason', reason);
  END IF;

  IF h.order_id IS NOT NULL THEN
    UPDATE public.marketplace_stock_holds SET state = 'consumed' WHERE order_id = o.id;
  END IF;
  IF p_provider_reference IS NOT NULL THEN
    INSERT INTO public.marketplace_payfast_receipts(provider_reference,order_id,amount,outcome,reason,created_at) VALUES (p_provider_reference, o.id, p_amount, 'paid', NULL, now());
  END IF;
  UPDATE public.order_payment_attempts SET status = 'paid' WHERE order_id = o.id AND reference = 'ORDER-' || o.id::text AND status = 'initiated';
  UPDATE public.orders SET status = 'processing', payment_status = 'paid',
    payment_method = CASE WHEN p_provider_reference IS NULL AND o.total > 0 THEN 'ucoin' ELSE o.payment_method END,
    payment_gateway = CASE WHEN p_provider_reference IS NOT NULL THEN 'payfast' WHEN o.total > 0 THEN 'ucoin' ELSE NULL END,
    updated_at = now() WHERE id = o.id;
  RETURN jsonb_build_object('outcome', 'paid', 'user_id', o.user_id, 'total', o.total);
END;
$$;

REVOKE ALL ON FUNCTION public.marketplace_take_stock(uuid, boolean), public.marketplace_release_cancelled_hold()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.start_marketplace_checkout(uuid,numeric,jsonb,text,numeric,uuid[],jsonb,uuid,jsonb),
  public.settle_marketplace_checkout(uuid,text,numeric), public.expire_marketplace_stock_holds()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.start_marketplace_checkout(uuid,numeric,jsonb,text,numeric,uuid[],jsonb,uuid,jsonb),
  public.settle_marketplace_checkout(uuid,text,numeric), public.expire_marketplace_stock_holds() TO service_role;

CREATE FUNCTION public.record_marketplace_payment_refund(p_provider_reference text, p_refund_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE receipt public.marketplace_payfast_receipts; ref text := btrim(p_refund_reference);
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_admin(auth.uid()), false) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF ref IS NULL OR length(ref) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Enter the provider refund reference'; END IF;
  SELECT * INTO receipt FROM public.marketplace_payfast_receipts WHERE provider_reference = p_provider_reference FOR UPDATE;
  IF NOT FOUND OR receipt.outcome <> 'refund_due' THEN RAISE EXCEPTION 'Refund exception not found'; END IF;
  IF receipt.refund_reference = ref THEN RETURN; END IF;
  IF receipt.refunded_at IS NOT NULL THEN RAISE EXCEPTION 'Refund already recorded'; END IF;
  UPDATE public.marketplace_payfast_receipts SET refund_reference = ref, refunded_at = now(), refunded_by = auth.uid()
    WHERE provider_reference = receipt.provider_reference;
  INSERT INTO public.order_events(order_id,event_type,status,title,actor,metadata)
    SELECT id,'payment_exception_refunded',status,'Payment refund recorded','admin',
      jsonb_build_object('provider_reference',receipt.provider_reference,'refund_reference',ref,'amount',receipt.amount)
    FROM public.orders WHERE id = receipt.order_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_marketplace_payment_refund(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_marketplace_payment_refund(text,text) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('marketplace-stock-hold-expiry', '* * * * *', 'SELECT public.expire_marketplace_stock_holds()');
  END IF;
END;
$$;

COMMIT;

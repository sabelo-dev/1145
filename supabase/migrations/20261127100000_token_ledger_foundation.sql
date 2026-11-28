-- Additive foundation. The legacy 1145 and UCoin wallets remain authoritative
-- until an approved cutover. This migration creates no opening entries.
BEGIN;

CREATE SCHEMA token_ledger;
REVOKE ALL ON SCHEMA token_ledger FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE token_ledger.token_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  class text NOT NULL CHECK (class IN ('promotional', 'paid_voucher', 'promotional_voucher', 'service', 'merchant', 'settlement')),
  scale smallint NOT NULL CHECK (scale BETWEEN 0 AND 9),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE token_ledger.wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id),
  frozen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE token_ledger.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid REFERENCES token_ledger.wallets(id),
  asset_id uuid NOT NULL REFERENCES token_ledger.token_types(id),
  purpose text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (wallet_id, asset_id, purpose),
  UNIQUE (id, asset_id),
  CHECK ((wallet_id IS NOT NULL AND purpose IN ('available', 'held'))
      OR (wallet_id IS NULL AND purpose IN ('issuance', 'redemption', 'expiry')))
);

CREATE TABLE token_ledger.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  operation text NOT NULL CHECK (operation IN ('issue', 'reserve', 'release', 'capture', 'expire', 'reverse')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  request jsonb NOT NULL,
  reference_id uuid NOT NULL,
  reversal_of uuid UNIQUE REFERENCES token_ledger.transactions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  UNIQUE (actor_id, operation, idempotency_key),
  CHECK ((operation = 'reverse') = (reversal_of IS NOT NULL))
);

CREATE TABLE token_ledger.entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES token_ledger.transactions(id),
  account_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  signed_amount bigint NOT NULL CHECK (signed_amount BETWEEN -1000000000000000 AND 1000000000000000 AND signed_amount <> 0),
  FOREIGN KEY (account_id, asset_id) REFERENCES token_ledger.accounts(id, asset_id),
  UNIQUE (transaction_id, account_id)
);
CREATE INDEX ON token_ledger.entries (account_id);

CREATE TABLE token_ledger.account_balances (
  account_id uuid PRIMARY KEY REFERENCES token_ledger.accounts(id),
  posted_balance bigint NOT NULL,
  version bigint NOT NULL CHECK (version > 0)
);

CREATE TABLE token_ledger.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL UNIQUE REFERENCES token_ledger.transactions(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE token_ledger.outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL UNIQUE REFERENCES token_ledger.transactions(id),
  event_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON token_ledger.outbox_events (next_attempt_at) WHERE status = 'pending';

CREATE VIEW token_ledger.projection_discrepancies AS
SELECT account.id AS account_id, account.asset_id,
  coalesce(sum(entry.signed_amount), 0) AS expected_balance,
  coalesce(balance.posted_balance, 0) AS posted_balance
FROM token_ledger.accounts account
LEFT JOIN token_ledger.entries entry ON entry.account_id = account.id
LEFT JOIN token_ledger.account_balances balance ON balance.account_id = account.id
GROUP BY account.id, balance.posted_balance
HAVING coalesce(sum(entry.signed_amount), 0) <> coalesce(balance.posted_balance, 0);

ALTER TABLE token_ledger.token_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.account_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_ledger.outbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA token_ledger FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO token_ledger.token_types (code, class, scale) VALUES ('UCOIN', 'promotional', 0);

CREATE FUNCTION token_ledger.guard_posted() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'transactions' AND TG_OP = 'UPDATE' THEN
    IF OLD.posted_at IS NULL AND NEW.posted_at IS NOT NULL
        AND (to_jsonb(OLD) - 'posted_at') = (to_jsonb(NEW) - 'posted_at') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'ledger_history_is_immutable';
END;
$$;

CREATE TRIGGER guard_transactions BEFORE UPDATE OR DELETE ON token_ledger.transactions
  FOR EACH ROW EXECUTE FUNCTION token_ledger.guard_posted();
CREATE TRIGGER guard_entries BEFORE UPDATE OR DELETE ON token_ledger.entries
  FOR EACH ROW EXECUTE FUNCTION token_ledger.guard_posted();

CREATE FUNCTION token_ledger.apply_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_posted_at timestamptz;
  v_wallet uuid;
  v_balance bigint;
BEGIN
  SELECT posted_at INTO STRICT v_posted_at FROM token_ledger.transactions
    WHERE id = NEW.transaction_id FOR UPDATE;
  IF v_posted_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'ledger_history_is_immutable';
  END IF;

  SELECT wallet_id INTO STRICT v_wallet FROM token_ledger.accounts WHERE id = NEW.account_id;
  INSERT INTO token_ledger.account_balances AS balance (account_id, posted_balance, version)
    VALUES (NEW.account_id, NEW.signed_amount, 1)
    ON CONFLICT (account_id) DO UPDATE SET
      posted_balance = balance.posted_balance + EXCLUDED.posted_balance,
      version = balance.version + 1
    RETURNING posted_balance INTO v_balance;
  IF v_wallet IS NOT NULL AND v_balance < 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'insufficient_token_balance';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_entry BEFORE INSERT ON token_ledger.entries
  FOR EACH ROW EXECUTE FUNCTION token_ledger.apply_entry();

CREATE FUNCTION token_ledger.validate_transaction() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM token_ledger.transactions WHERE id = NEW.id AND posted_at IS NOT NULL)
      OR (SELECT count(*) FROM token_ledger.entries WHERE transaction_id = NEW.id) <> 2
      OR EXISTS (
        SELECT 1 FROM token_ledger.entries WHERE transaction_id = NEW.id
        GROUP BY asset_id HAVING sum(signed_amount) <> 0
      ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'unbalanced_token_transaction';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER validate_transaction AFTER INSERT ON token_ledger.transactions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION token_ledger.validate_transaction();

-- The caller is a trusted backend. Business authorization, funding and
-- fulfillment must be enforced by its operation-specific workflows.
CREATE FUNCTION public.post_token_ledger(
  p_actor_id uuid, p_operation text, p_idempotency_key text, p_reference_id uuid,
  p_debit_account uuid, p_credit_account uuid, p_quantity bigint, p_reversal_of uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_request jsonb := jsonb_build_array(p_reference_id, p_debit_account, p_credit_account, p_quantity, p_reversal_of);
  v_transaction uuid;
  v_previous jsonb;
  v_debit token_ledger.accounts%ROWTYPE;
  v_credit token_ledger.accounts%ROWTYPE;
  v_enabled boolean;
  v_frozen boolean;
BEGIN
  IF p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 1000000000000000
      OR p_debit_account IS NULL OR p_credit_account IS NULL OR p_debit_account = p_credit_account
      OR p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_posting';
  END IF;

  INSERT INTO token_ledger.transactions (actor_id, operation, idempotency_key, request, reference_id, reversal_of)
    VALUES (p_actor_id, p_operation, p_idempotency_key, v_request, p_reference_id, p_reversal_of)
    ON CONFLICT (actor_id, operation, idempotency_key) DO NOTHING RETURNING id INTO v_transaction;

  IF v_transaction IS NULL THEN
    SELECT id, request INTO STRICT v_transaction, v_previous FROM token_ledger.transactions
      WHERE actor_id = p_actor_id AND operation = p_operation AND idempotency_key = p_idempotency_key;
    IF v_previous IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'token_idempotency_conflict';
    END IF;
    RETURN v_transaction;
  END IF;

  PERFORM id FROM token_ledger.accounts WHERE id IN (p_debit_account, p_credit_account) ORDER BY id FOR UPDATE;
  SELECT * INTO v_debit FROM token_ledger.accounts WHERE id = p_debit_account;
  SELECT * INTO v_credit FROM token_ledger.accounts WHERE id = p_credit_account;

  IF v_debit.id IS NULL OR v_credit.id IS NULL OR v_debit.asset_id <> v_credit.asset_id
      OR coalesce(v_debit.wallet_id, v_credit.wallet_id) IS NULL
      OR (v_debit.wallet_id IS NOT NULL AND v_credit.wallet_id IS NOT NULL AND v_debit.wallet_id <> v_credit.wallet_id) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_accounts';
  END IF;

  SELECT enabled INTO STRICT v_enabled FROM token_ledger.token_types WHERE id = v_debit.asset_id FOR SHARE;
  SELECT frozen INTO STRICT v_frozen FROM token_ledger.wallets
    WHERE id = coalesce(v_debit.wallet_id, v_credit.wallet_id) FOR SHARE;

  IF (NOT v_enabled OR v_frozen) AND p_operation NOT IN ('release', 'reverse') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'token_posting_disabled';
  END IF;

  IF p_operation = 'reverse' THEN
    IF NOT EXISTS (
      SELECT 1 FROM token_ledger.transactions original
      JOIN token_ledger.entries debit ON debit.transaction_id = original.id
      JOIN token_ledger.entries credit ON credit.transaction_id = original.id
      WHERE original.id = p_reversal_of AND original.operation <> 'reverse' AND original.posted_at IS NOT NULL
        AND debit.account_id = p_credit_account AND debit.signed_amount = -p_quantity
        AND credit.account_id = p_debit_account AND credit.signed_amount = p_quantity
        AND ((v_enabled AND NOT v_frozen) OR v_debit.wallet_id IS NULL)
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_reversal';
    END IF;
  ELSIF (v_debit.purpose, v_credit.purpose) IS DISTINCT FROM
    (CASE p_operation WHEN 'issue' THEN 'issuance' WHEN 'release' THEN 'held'
      WHEN 'capture' THEN 'held' ELSE 'available' END,
     CASE p_operation WHEN 'reserve' THEN 'held' WHEN 'capture' THEN 'redemption'
      WHEN 'expire' THEN 'expiry' ELSE 'available' END) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_token_operation_accounts';
  END IF;

  INSERT INTO token_ledger.entries (transaction_id, account_id, asset_id, signed_amount) VALUES
    (v_transaction, v_debit.id, v_debit.asset_id, -p_quantity),
    (v_transaction, v_credit.id, v_credit.asset_id, p_quantity);
  UPDATE token_ledger.transactions SET posted_at = clock_timestamp() WHERE id = v_transaction;
  INSERT INTO token_ledger.audit_events (transaction_id, actor_id, action) VALUES (v_transaction, p_actor_id, p_operation);
  INSERT INTO token_ledger.outbox_events (transaction_id, event_type) VALUES (v_transaction, 'token.transaction.posted');
  RETURN v_transaction;
END;
$$;

CREATE FUNCTION public.get_token_ledger_balances()
RETURNS TABLE (asset_code text, scale smallint, available text, held text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT asset.code, asset.scale,
    coalesce(max(balance.posted_balance) FILTER (WHERE account.purpose = 'available'), 0)::text,
    coalesce(max(balance.posted_balance) FILTER (WHERE account.purpose = 'held'), 0)::text
  FROM token_ledger.wallets wallet
  JOIN token_ledger.accounts account ON account.wallet_id = wallet.id
  JOIN token_ledger.token_types asset ON asset.id = account.asset_id
  LEFT JOIN token_ledger.account_balances balance ON balance.account_id = account.id
  WHERE wallet.owner_id = auth.uid()
  GROUP BY asset.code, asset.scale
  ORDER BY asset.code;
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA token_ledger FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_token_ledger(uuid, text, text, uuid, uuid, uuid, bigint, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_token_ledger_balances() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_token_ledger_balances() TO authenticated;

COMMIT;

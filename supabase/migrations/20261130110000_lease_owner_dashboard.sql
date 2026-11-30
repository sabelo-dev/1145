-- Asset owners can see operational summaries for leases on their own assets.
-- Keep the underlying tenant contract and agreement policies intact.
CREATE FUNCTION public.lease_owner_contract_summary()
RETURNS TABLE (id uuid, asset_id uuid, contract_number text, status text, monthly_payment numeric,
  total_paid numeric, payments_remaining integer, next_payment_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.asset_id, c.contract_number, c.status, c.monthly_payment, c.total_paid,
    c.payments_remaining, c.next_payment_date
  FROM public.lease_contracts c
  JOIN public.leaseable_assets a ON a.id = c.asset_id
  JOIN public.asset_providers p ON p.id = a.provider_id
  WHERE p.user_id = auth.uid()
  ORDER BY c.created_at DESC, c.id;
$$;
REVOKE ALL ON FUNCTION public.lease_owner_contract_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_owner_contract_summary() TO authenticated;

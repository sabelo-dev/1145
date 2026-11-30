-- Account roles describe the workspaces a user belongs to. Resource access
-- continues to be checked by the owning app's policies and RPCs.
CREATE OR REPLACE FUNCTION public.primary_role(p_user_id uuid)
RETURNS public.app_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(
    (SELECT r.role FROM public.user_roles r WHERE r.user_id = p_user_id
     ORDER BY array_position(ARRAY['admin', 'merchant', 'restaurateur', 'driver', 'influencer',
       'fleet_manager', 'lease_owner', 'service_provider', 'lessee', 'passenger', 'consumer'], r.role::text) NULLS LAST,
       r.role::text LIMIT 1), 'consumer'::public.app_role);
$$;

CREATE FUNCTION public.sync_workspace_role(p_user_id uuid, p_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_member boolean;
BEGIN
  -- Serialize changes for the same account when different records establish the same role.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_role::text, 0));
  CASE p_role
    WHEN 'lease_owner' THEN
      SELECT EXISTS (SELECT 1 FROM public.asset_providers WHERE user_id = p_user_id) INTO v_member;
    WHEN 'lessee' THEN
      SELECT EXISTS (SELECT 1 FROM public.lease_applications WHERE user_id = p_user_id)
        OR EXISTS (SELECT 1 FROM public.lease_contracts WHERE user_id = p_user_id) INTO v_member;
    WHEN 'service_provider' THEN
      SELECT EXISTS (SELECT 1 FROM public.service_provider_profiles WHERE user_id = p_user_id) INTO v_member;
    ELSE RETURN;
  END CASE;
  IF v_member THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (p_user_id, p_role)
      ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = p_role;
  END IF;
END;
$$;

CREATE FUNCTION public.sync_workspace_role_for_record()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_workspace_role(OLD.user_id, TG_ARGV[0]::public.app_role);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.sync_workspace_role(NEW.user_id, TG_ARGV[0]::public.app_role);
  ELSIF OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    -- Acquire locks in the same order when accounts are reassigned.
    PERFORM public.sync_workspace_role(least(OLD.user_id, NEW.user_id), TG_ARGV[0]::public.app_role);
    PERFORM public.sync_workspace_role(greatest(OLD.user_id, NEW.user_id), TG_ARGV[0]::public.app_role);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_workspace_role(uuid, public.app_role), public.sync_workspace_role_for_record()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER lease_owner_workspace_role AFTER INSERT OR UPDATE OF user_id OR DELETE ON public.asset_providers
  FOR EACH ROW EXECUTE FUNCTION public.sync_workspace_role_for_record('lease_owner');
CREATE TRIGGER lessee_application_workspace_role AFTER INSERT OR UPDATE OF user_id OR DELETE ON public.lease_applications
  FOR EACH ROW EXECUTE FUNCTION public.sync_workspace_role_for_record('lessee');
CREATE TRIGGER lessee_contract_workspace_role AFTER INSERT OR UPDATE OF user_id OR DELETE ON public.lease_contracts
  FOR EACH ROW EXECUTE FUNCTION public.sync_workspace_role_for_record('lessee');
CREATE TRIGGER provider_workspace_role AFTER INSERT OR UPDATE OF user_id OR DELETE ON public.service_provider_profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_workspace_role_for_record('service_provider');

INSERT INTO public.user_roles(user_id, role)
  SELECT user_id, 'lease_owner'::public.app_role FROM public.asset_providers
  UNION SELECT user_id, 'lessee'::public.app_role FROM public.lease_applications
  UNION SELECT user_id, 'lessee'::public.app_role FROM public.lease_contracts
  UNION SELECT user_id, 'service_provider'::public.app_role FROM public.service_provider_profiles
  UNION SELECT owner_id, 'fleet_manager'::public.app_role FROM public.fleets WHERE owner_id IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

DO $$
BEGIN
  PERFORM set_config('app.role_sync', 'on', true);
  UPDATE public.profiles p SET role = public.primary_role(p.id)
    WHERE p.role IS DISTINCT FROM public.primary_role(p.id)
      AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role IN
        ('lease_owner', 'lessee', 'service_provider', 'fleet_manager'));
  PERFORM set_config('app.role_sync', 'off', true);
END $$;

-- These roles are scoped by existing team memberships. They are not copied
-- into user_roles, so their access disappears when the membership ends.
CREATE FUNCTION public.my_app_workspaces()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(array_agg(workspace ORDER BY workspace), '{}'::text[])
  FROM (
    SELECT 'pos' AS workspace WHERE jsonb_array_length(public.merchant_my_access()) > 0
    UNION SELECT 'fulfilment_staff' WHERE public.is_logistics_staff()
    UNION SELECT 'fulfilment_client' WHERE cardinality(public.logistics_my_account_ids()) > 0
    UNION SELECT 'xixlv_staff' WHERE EXISTS (SELECT 1 FROM xixlv.memberships WHERE user_id = auth.uid())
      OR public.is_admin(auth.uid())
  ) available WHERE auth.uid() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.my_app_workspaces() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_app_workspaces() TO authenticated;

CREATE OR REPLACE FUNCTION public.can_access_lease_agreement(p_contract_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lease_contracts c
    LEFT JOIN public.leaseable_assets a ON a.id = c.asset_id
    LEFT JOIN public.asset_providers p ON p.id = a.provider_id
    WHERE c.id = p_contract_id AND
      (c.user_id = auth.uid() OR p.user_id = auth.uid() OR public.is_admin(auth.uid()))
  );
$$;

CREATE FUNCTION public.can_write_lease_document(p_contract_id uuid, p_folder text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lease_contracts c
    LEFT JOIN public.leaseable_assets a ON a.id = c.asset_id
    LEFT JOIN public.asset_providers p ON p.id = a.provider_id
    WHERE c.id = p_contract_id AND (
      (p_folder = 'agreement' AND p.user_id = auth.uid())
      OR (p_folder = 'signed' AND c.user_id = auth.uid())
      OR public.is_admin(auth.uid())
    )
  );
$$;
REVOKE ALL ON FUNCTION public.can_write_lease_document(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_lease_document(uuid, text) TO authenticated;

DROP POLICY IF EXISTS "Lease agreement insert" ON storage.objects;
CREATE POLICY "Lease agreement insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'lease-agreements' AND public.can_write_lease_document(
  ((storage.foldername(name))[1])::uuid, (storage.foldername(name))[2]));
DROP POLICY IF EXISTS "Lease agreement update" ON storage.objects;
CREATE POLICY "Lease agreement update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'lease-agreements' AND public.can_write_lease_document(
  ((storage.foldername(name))[1])::uuid, (storage.foldername(name))[2]))
WITH CHECK (bucket_id = 'lease-agreements' AND public.can_write_lease_document(
  ((storage.foldername(name))[1])::uuid, (storage.foldername(name))[2]));
DROP POLICY IF EXISTS "Lease agreement delete" ON storage.objects;
CREATE POLICY "Lease agreement delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'lease-agreements' AND public.can_write_lease_document(
  ((storage.foldername(name))[1])::uuid, (storage.foldername(name))[2]));

DROP POLICY IF EXISTS "Providers and admins can insert assets" ON public.leaseable_assets;
CREATE POLICY "Providers and admins can insert assets" ON public.leaseable_assets FOR INSERT TO authenticated
WITH CHECK (public.is_admin(auth.uid()) OR EXISTS (
  SELECT 1 FROM public.asset_providers p WHERE p.id = provider_id AND p.user_id = auth.uid() AND p.status = 'approved'
));

DROP POLICY IF EXISTS "Lease parties can update agreement urls" ON public.lease_contracts;
CREATE POLICY "Lease parties can update agreement urls" ON public.lease_contracts FOR UPDATE TO authenticated
USING (public.can_access_lease_agreement(id)) WITH CHECK (public.can_access_lease_agreement(id));

CREATE FUNCTION public.guard_lease_party_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user = 'authenticated' AND NOT public.is_admin(auth.uid()) THEN
    IF (to_jsonb(NEW) - ARRAY['contract_document_url', 'e_signature_url', 'signed_at', 'updated_at'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['contract_document_url', 'e_signature_url', 'signed_at', 'updated_at'])
      OR (NEW.user_id = auth.uid() AND NEW.contract_document_url IS DISTINCT FROM OLD.contract_document_url)
      OR (NEW.user_id <> auth.uid() AND (NEW.e_signature_url IS DISTINCT FROM OLD.e_signature_url
        OR NEW.signed_at IS DISTINCT FROM OLD.signed_at)) THEN
      RAISE EXCEPTION 'This account cannot change those lease contract fields.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lease_party_update_guard BEFORE UPDATE ON public.lease_contracts
  FOR EACH ROW EXECUTE FUNCTION public.guard_lease_party_update();

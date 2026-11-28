BEGIN;

CREATE TABLE public.fulfilment_locations (
  id uuid PRIMARY KEY,
  hub_id uuid NOT NULL REFERENCES public.logistics_hubs(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  kind text NOT NULL CHECK (kind IN ('receiving', 'storage', 'staging', 'quarantine', 'dispatch')),
  capacity_units integer CHECK (capacity_units > 0),
  active boolean NOT NULL DEFAULT true,
  barcode text GENERATED ALWAYS AS ('WL-' || replace(upper(id::text), '-', '')) STORED UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hub_id, code)
);
ALTER TABLE public.fulfilment_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fulfilment_locations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.fulfilment_locations TO authenticated;

CREATE POLICY fulfilment_location_read ON public.fulfilment_locations FOR SELECT TO authenticated
USING (
  (SELECT public.logistics_role()) = 'owner'
  OR ((SELECT public.logistics_role()) = 'hub_operator' AND EXISTS (
    SELECT 1 FROM public.logistics_members member
    WHERE member.user_id = (SELECT auth.uid())
      AND member.is_active AND member.hub_id = fulfilment_locations.hub_id
  ))
);

CREATE FUNCTION public.fulfilment_create_location(
  p_id uuid, p_hub_id uuid, p_code text, p_kind text, p_capacity_units integer DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_code text := upper(btrim(p_code));
  v_existing public.fulfilment_locations%ROWTYPE;
BEGIN
  IF public.logistics_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'warehouse_access_denied';
  END IF;
  SELECT * INTO v_existing FROM public.fulfilment_locations WHERE id = p_id;
  IF NOT FOUND THEN
    PERFORM id FROM public.logistics_hubs
      WHERE id = p_hub_id AND is_active AND hub_type = 'warehouse' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'active_warehouse_required';
    END IF;
    INSERT INTO public.fulfilment_locations (id, hub_id, code, kind, capacity_units)
      VALUES (p_id, p_hub_id, v_code, p_kind, p_capacity_units)
      ON CONFLICT (id) DO NOTHING;
    SELECT * INTO STRICT v_existing FROM public.fulfilment_locations WHERE id = p_id;
  END IF;
  IF (v_existing.hub_id, v_existing.code, v_existing.kind, v_existing.capacity_units)
      IS DISTINCT FROM (p_hub_id, v_code, p_kind, p_capacity_units) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'warehouse_location_request_conflict';
  END IF;
  RETURN v_existing.id;
END;
$$;

CREATE FUNCTION public.fulfilment_set_location_active(p_id uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hub_id uuid;
BEGIN
  IF public.logistics_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'warehouse_access_denied';
  END IF;
  SELECT hub_id INTO v_hub_id FROM public.fulfilment_locations WHERE id = p_id;
  IF NOT FOUND OR p_active IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_warehouse_location';
  END IF;
  IF p_active THEN
    PERFORM id FROM public.logistics_hubs
      WHERE id = v_hub_id AND is_active AND hub_type = 'warehouse' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'active_warehouse_required';
    END IF;
  END IF;
  UPDATE public.fulfilment_locations SET active = p_active WHERE id = p_id AND active <> p_active;
END;
$$;

REVOKE ALL ON FUNCTION public.fulfilment_create_location(uuid, uuid, text, text, integer),
  public.fulfilment_set_location_active(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fulfilment_create_location(uuid, uuid, text, text, integer),
  public.fulfilment_set_location_active(uuid, boolean) TO authenticated;

COMMIT;

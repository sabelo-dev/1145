BEGIN;

CREATE FUNCTION public.guard_asset_provider_system_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user <> 'authenticated' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid()
      OR NEW.status IS DISTINCT FROM 'pending'
      OR NEW.commission_rate IS DISTINCT FROM 10::numeric
      OR NEW.total_assets IS DISTINCT FROM 0
      OR NEW.total_revenue IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'provider_approval_required';
    END IF;
  ELSIF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate
    OR NEW.total_assets IS DISTINCT FROM OLD.total_assets
    OR NEW.total_revenue IS DISTINCT FROM OLD.total_revenue THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'provider_approval_required';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER asset_provider_system_fields_guard
  BEFORE INSERT OR UPDATE ON public.asset_providers
  FOR EACH ROW EXECUTE FUNCTION public.guard_asset_provider_system_fields();

COMMIT;

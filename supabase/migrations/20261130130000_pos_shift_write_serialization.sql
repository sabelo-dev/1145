-- Serialize POS writes that affect a cash-up with the shift-close row lock.
CREATE OR REPLACE FUNCTION public.pos_assert_shift_open_for_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS NOT DISTINCT FROM NEW.status OR NEW.status <> 'voided' THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT status INTO v_status
    FROM public.pos_shifts
   WHERE id = NEW.shift_id
   FOR UPDATE;

  IF v_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'This shift is closed';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pos_sales_assert_open_shift_before_insert ON public.pos_sales;
CREATE TRIGGER pos_sales_assert_open_shift_before_insert
  BEFORE INSERT ON public.pos_sales
  FOR EACH ROW EXECUTE FUNCTION public.pos_assert_shift_open_for_write();

DROP TRIGGER IF EXISTS pos_sales_assert_open_shift_before_void ON public.pos_sales;
CREATE TRIGGER pos_sales_assert_open_shift_before_void
  BEFORE UPDATE OF status ON public.pos_sales
  FOR EACH ROW EXECUTE FUNCTION public.pos_assert_shift_open_for_write();

DROP TRIGGER IF EXISTS pos_cash_movements_assert_open_shift ON public.pos_cash_movements;
CREATE TRIGGER pos_cash_movements_assert_open_shift
  BEFORE INSERT ON public.pos_cash_movements
  FOR EACH ROW EXECUTE FUNCTION public.pos_assert_shift_open_for_write();

DROP TRIGGER IF EXISTS pos_refunds_assert_open_shift ON public.pos_refunds;
CREATE TRIGGER pos_refunds_assert_open_shift
  BEFORE INSERT ON public.pos_refunds
  FOR EACH ROW EXECUTE FUNCTION public.pos_assert_shift_open_for_write();

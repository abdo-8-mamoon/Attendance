CREATE OR REPLACE FUNCTION public.leaves_before_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE quota integer; used integer; v_mgr boolean;
BEGIN
  v_mgr := coalesce((SELECT role FROM public.profiles WHERE id=auth.uid()),'')='manager';
  IF TG_OP='UPDATE' THEN
    IF auth.uid() IS NOT NULL AND NOT v_mgr THEN
      NEW.company_id:=OLD.company_id; NEW.employee_id:=OLD.employee_id;
      NEW.employee_profile_id:=OLD.employee_profile_id; NEW.status:='pending';
      NEW.rejection_reason:=NULL;
    ELSIF (NEW.start_date,NEW.end_date,NEW.leave_type) IS NOT DISTINCT FROM (OLD.start_date,OLD.end_date,OLD.leave_type) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.end_date<NEW.start_date THEN RAISE EXCEPTION 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية أو مساويًا له'; END IF;
  NEW.days:=public.leave_working_days(NEW.company_id,NEW.start_date,NEW.end_date);
  IF NEW.days<=0 THEN RAISE EXCEPTION 'الفترة المختارة كلها عطلة أسبوعية حسب اللائحة'; END IF;
  NEW.request_unit:='أيام';
  IF EXISTS (SELECT 1 FROM public.leaves l WHERE l.employee_id=NEW.employee_id AND l.id IS DISTINCT FROM NEW.id AND l.status IN ('pending','approved') AND l.start_date<=NEW.end_date AND l.end_date>=NEW.start_date) THEN RAISE EXCEPTION 'يوجد طلب إجازة آخر متداخل مع هذه الفترة'; END IF;
  SELECT e.leave_balance_days INTO quota FROM public.employees e WHERE e.id=NEW.employee_id;
  SELECT COALESCE(SUM(l.days),0) INTO used FROM public.leaves l WHERE l.employee_id=NEW.employee_id AND l.id IS DISTINCT FROM NEW.id AND l.status IN ('pending','approved') AND EXTRACT(YEAR FROM l.start_date)=EXTRACT(YEAR FROM NEW.start_date);
  NEW.balance_days:=GREATEST(0,COALESCE(quota,0)-used);
  RETURN NEW;
END;
$$;

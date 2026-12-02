ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS leave_balance_days integer NOT NULL DEFAULT 21
  CHECK (leave_balance_days >= 0);

CREATE OR REPLACE FUNCTION public.keep_employee_leave_balance_employee_protected()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_role() = 'employee'
     AND NEW.leave_balance_days IS DISTINCT FROM OLD.leave_balance_days THEN
    RAISE EXCEPTION 'Only a manager can change employee leave balance';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS employees_protect_leave_balance ON public.employees;
CREATE TRIGGER employees_protect_leave_balance
  BEFORE UPDATE OF leave_balance_days ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.keep_employee_leave_balance_employee_protected();

CREATE OR REPLACE FUNCTION public.enforce_locked_company_policy()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.work_start_time := '09:00'; NEW.work_end_time := '17:00';
  NEW.late_grace_minutes := 30; NEW.work_days := ARRAY[0,1,2,3,4];
  NEW.late_deduction_per_day := 0; NEW.absence_deduction_per_day := 0;
  NEW.annual_leave_days := 0; NEW.emergency_leave_days := 0; NEW.sick_leave_days := 0;
  RETURN NEW;
END;
$$;
UPDATE public.companies SET work_start_time='09:00', work_end_time='17:00',
  late_grace_minutes=30, work_days=ARRAY[0,1,2,3,4], late_deduction_per_day=0,
  absence_deduction_per_day=0, annual_leave_days=0, emergency_leave_days=0, sick_leave_days=0;
DROP TRIGGER IF EXISTS companies_locked_policy ON public.companies;
CREATE TRIGGER companies_locked_policy BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.enforce_locked_company_policy();

CREATE TABLE IF NOT EXISTS public.absence_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  absence_date date NOT NULL,
  notice_approved boolean NOT NULL DEFAULT false,
  deduction_days numeric(5,2) NOT NULL DEFAULT 0 CHECK (deduction_days >= 0),
  manager_note text,
  created_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(employee_id, absence_date),
  CHECK (NOT notice_approved OR deduction_days = 1)
);
ALTER TABLE public.absence_deductions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS absence_deductions_read ON public.absence_deductions;
CREATE POLICY absence_deductions_read ON public.absence_deductions FOR SELECT TO authenticated
  USING (company_id = public.current_company_id() AND
    (public.current_user_role() = 'manager' OR EXISTS
      (SELECT 1 FROM public.employees e WHERE e.id=employee_id AND e.profile_id=auth.uid())));
DROP POLICY IF EXISTS absence_deductions_manager_write ON public.absence_deductions;
CREATE POLICY absence_deductions_manager_write ON public.absence_deductions FOR ALL TO authenticated
  USING (company_id = public.current_company_id() AND public.current_user_role() = 'manager')
  WITH CHECK (company_id = public.current_company_id() AND public.current_user_role() = 'manager');
GRANT SELECT, INSERT, UPDATE, DELETE ON public.absence_deductions TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_balances(
  p_employee_ids uuid[] DEFAULT NULL, p_year integer DEFAULT NULL
)
RETURNS TABLE(employee_id uuid, policy_key text, quota integer, approved integer, pending integer, remaining integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT e.id, 'annual'::text, e.leave_balance_days,
    COALESCE(SUM(l.days) FILTER (WHERE l.status='approved'),0)::integer,
    COALESCE(SUM(l.days) FILTER (WHERE l.status='pending'),0)::integer,
    GREATEST(e.leave_balance_days-COALESCE(SUM(l.days) FILTER (WHERE l.status IN ('approved','pending')),0),0)::integer
  FROM public.employees e
  LEFT JOIN public.leaves l ON l.employee_id=e.id
    AND (p_year IS NULL OR EXTRACT(YEAR FROM l.start_date)=p_year)
  WHERE (p_employee_ids IS NULL OR e.id=ANY(p_employee_ids))
  GROUP BY e.id,e.leave_balance_days;
$$;

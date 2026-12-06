-- Mission delegates no longer read the employees table of the whole company (it holds salaries).
-- The mission form gets the names it needs from public.mission_employee_options() instead.
-- Apply AFTER the site version that uses mission_employee_options() is published.

BEGIN;

DROP POLICY IF EXISTS employees_select ON public.employees;
CREATE POLICY employees_select ON public.employees
  FOR SELECT TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    OR (company_id = (SELECT public.current_company_id()) AND (SELECT public.current_user_role()) = 'manager')
  );

COMMIT;

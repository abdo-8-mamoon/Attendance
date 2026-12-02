-- Return only colleague-safe directory fields for the caller's own company.
-- Salary, leave balance and other payroll/private fields are intentionally excluded.
CREATE OR REPLACE FUNCTION public.employee_directory()
RETURNS TABLE (
  id uuid,
  employee_code text,
  full_name text,
  department text,
  job_title text,
  phone text,
  email text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id, e.employee_code, e.full_name, e.department, e.job_title,
         e.phone, e.email, e.status
  FROM public.employees AS e
  WHERE auth.uid() IS NOT NULL
    AND e.company_id = public.current_company_id()
    AND public.current_user_role() IN ('manager', 'employee')
    AND e.status = 'active'
  ORDER BY e.department NULLS LAST, e.full_name;
$$;

REVOKE ALL ON FUNCTION public.employee_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_directory() TO authenticated;

-- Overtime is stored in currency and, for newly edited records, can also retain
-- the underlying hours; historic rows stay NULL rather than inventing hours.
ALTER TABLE public.payroll_records
  ADD COLUMN IF NOT EXISTS overtime_hours numeric;

-- Only new/manual deduction entries should carry a reason. Existing rows remain NULL.
ALTER TABLE public.payroll_records
  ADD COLUMN IF NOT EXISTS deductions_reason text;

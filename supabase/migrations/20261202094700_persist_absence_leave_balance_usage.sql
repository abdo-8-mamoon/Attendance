ALTER TABLE public.absence_deductions
  ADD COLUMN IF NOT EXISTS leave_balance_days_used integer NOT NULL DEFAULT 0
  CHECK (leave_balance_days_used >= 0);

CREATE OR REPLACE FUNCTION public.leave_balances(
  p_employee_ids uuid[] DEFAULT NULL, p_year integer DEFAULT NULL
)
RETURNS TABLE(employee_id uuid, policy_key text, quota integer, approved integer, pending integer, remaining integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT e.id, 'annual'::text, e.leave_balance_days,
    (COALESCE(SUM(l.days) FILTER (WHERE l.status='approved'),0)+COALESCE(MAX(a.used),0))::integer,
    COALESCE(SUM(l.days) FILTER (WHERE l.status='pending'),0)::integer,
    GREATEST(e.leave_balance_days-COALESCE(SUM(l.days) FILTER (WHERE l.status IN ('approved','pending')),0)-COALESCE(MAX(a.used),0),0)::integer
  FROM public.employees e
  LEFT JOIN public.leaves l ON l.employee_id=e.id
    AND (p_year IS NULL OR EXTRACT(YEAR FROM l.start_date)=p_year)
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(ad.leave_balance_days_used),0)::integer AS used
    FROM public.absence_deductions ad
    WHERE ad.employee_id=e.id AND (p_year IS NULL OR EXTRACT(YEAR FROM ad.absence_date)=p_year)
  ) a ON true
  WHERE (p_employee_ids IS NULL OR e.id=ANY(p_employee_ids))
  GROUP BY e.id,e.leave_balance_days;
$$;

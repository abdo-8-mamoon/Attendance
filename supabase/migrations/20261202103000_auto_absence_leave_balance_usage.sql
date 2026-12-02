ALTER TABLE public.absence_deductions
  ADD COLUMN IF NOT EXISTS leave_balance_auto boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.sync_absence_leave_balance_usage(
  p_employee_ids uuid[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company uuid := public.current_company_id();
  v_role text := public.current_user_role();
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_local_time time := (now() AT TIME ZONE 'Africa/Cairo')::time;
  v_employee record;
  v_year_start date;
  v_start date;
  v_cutoff date;
  v_day date;
  v_approved integer;
  v_pending integer;
  v_used integer;
  v_remaining integer;
  v_use integer;
  v_existing public.absence_deductions%ROWTYPE;
  v_message text;
  v_changed integer := 0;
BEGIN
  IF v_uid IS NULL AND session_user IN ('postgres', 'service_role') THEN
    v_role := 'cron';
    v_company := NULL;
  ELSIF v_uid IS NULL OR v_company IS NULL OR v_role IS NULL OR v_role NOT IN ('manager', 'employee') THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_role = 'employee' AND NOT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.company_id = v_company AND e.profile_id = v_uid
      AND (p_employee_ids IS NULL OR e.id = ANY(p_employee_ids))
  ) THEN
    RAISE EXCEPTION 'Employee access denied';
  END IF;

  v_year_start := date_trunc('year', v_today)::date;
  FOR v_employee IN
    SELECT e.id, e.company_id, e.profile_id, e.full_name,
           e.leave_balance_days, e.join_date,
           COALESCE(c.work_days, ARRAY[0,1,2,3,4]) AS work_days,
           COALESCE(c.work_end_time, TIME '17:00') AS work_end_time
    FROM public.employees e
    JOIN public.companies c ON c.id = e.company_id
    WHERE (v_role = 'cron' OR e.company_id = v_company)
      AND (v_role IN ('manager', 'cron') OR e.profile_id = v_uid)
      AND (p_employee_ids IS NULL OR e.id = ANY(p_employee_ids))
      AND e.status = 'active'
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext(v_employee.id::text));
    v_cutoff := CASE WHEN v_local_time >= v_employee.work_end_time THEN v_today ELSE v_today - 1 END;
    v_start := GREATEST(v_year_start, DATE '2026-12-02', COALESCE(v_employee.join_date, DATE '2026-12-02'));
    IF v_cutoff < v_start THEN
      CONTINUE;
    END IF;

    -- Release automatic balance usage if an attendance record or a pending/approved request
    -- was added or corrected after an absence had previously been reconciled.
    UPDATE public.absence_deductions ad
    SET leave_balance_days_used = 0, updated_at = now()
    WHERE ad.employee_id = v_employee.id
      AND ad.leave_balance_auto
      AND ad.absence_date BETWEEN v_start AND v_cutoff
      AND (
        EXISTS (
          SELECT 1 FROM public.attendance a
          WHERE a.employee_id = ad.employee_id AND a.check_in IS NOT NULL
            AND (a.check_in AT TIME ZONE 'Africa/Cairo')::date = ad.absence_date
        )
        OR EXISTS (
          SELECT 1 FROM public.mission_attendance ma
          WHERE ma.employee_id = ad.employee_id
            AND (ma.check_in AT TIME ZONE 'Africa/Cairo')::date = ad.absence_date
        )
        OR EXISTS (
          SELECT 1 FROM public.leaves l
          WHERE l.employee_id = ad.employee_id
            AND l.status IN ('pending', 'approved')
            AND ad.absence_date BETWEEN l.start_date AND l.end_date
        )
      );

    SELECT
      COALESCE(SUM(l.days) FILTER (WHERE l.status = 'approved'), 0)::integer,
      COALESCE(SUM(l.days) FILTER (WHERE l.status = 'pending'), 0)::integer
    INTO v_approved, v_pending
    FROM public.leaves l
    WHERE l.employee_id = v_employee.id
      AND EXTRACT(YEAR FROM l.start_date) = EXTRACT(YEAR FROM v_today);

    SELECT COALESCE(SUM(ad.leave_balance_days_used), 0)::integer
    INTO v_used
    FROM public.absence_deductions ad
    WHERE ad.employee_id = v_employee.id
      AND EXTRACT(YEAR FROM ad.absence_date) = EXTRACT(YEAR FROM v_today)
      AND ad.absence_date <= v_cutoff;

    v_remaining := GREATEST(v_employee.leave_balance_days - v_approved - v_pending - v_used, 0);

    FOR v_day IN
      SELECT gs::date
      FROM generate_series(v_start::timestamp, v_cutoff::timestamp, INTERVAL '1 day') AS gs
      WHERE EXTRACT(DOW FROM gs)::integer = ANY(v_employee.work_days)
      ORDER BY gs
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.attendance a
        WHERE a.employee_id = v_employee.id AND a.check_in IS NOT NULL
          AND (a.check_in AT TIME ZONE 'Africa/Cairo')::date = v_day
      ) OR EXISTS (
        SELECT 1 FROM public.mission_attendance ma
        WHERE ma.employee_id = v_employee.id
          AND (ma.check_in AT TIME ZONE 'Africa/Cairo')::date = v_day
      ) OR EXISTS (
        SELECT 1 FROM public.leaves l
        WHERE l.employee_id = v_employee.id
          AND l.status IN ('pending', 'approved')
          AND v_day BETWEEN l.start_date AND l.end_date
      ) THEN
        CONTINUE;
      END IF;

      SELECT * INTO v_existing
      FROM public.absence_deductions ad
      WHERE ad.employee_id = v_employee.id AND ad.absence_date = v_day;

      IF FOUND THEN
        -- Manager-entered decisions are preserved; only auto-created records are reconciled.
        IF NOT v_existing.leave_balance_auto OR v_existing.leave_balance_days_used > 0 THEN
          CONTINUE;
        END IF;
        v_use := CASE WHEN v_remaining > 0 THEN 1 ELSE 0 END;
        IF v_use > 0 THEN
          UPDATE public.absence_deductions
          SET leave_balance_days_used = 1, updated_at = now()
          WHERE id = v_existing.id;
          v_remaining := v_remaining - 1;
          v_changed := v_changed + 1;
        END IF;
      ELSE
        v_use := CASE WHEN v_remaining > 0 THEN 1 ELSE 0 END;
        INSERT INTO public.absence_deductions (
          company_id, employee_id, absence_date, notice_approved,
          deduction_days, leave_balance_days_used, leave_balance_auto, updated_at
        ) VALUES (
          v_employee.company_id, v_employee.id, v_day, false,
          0, v_use, true, now()
        );
        v_changed := v_changed + 1;
        IF v_use > 0 THEN
          v_remaining := v_remaining - 1;
        END IF;
      END IF;

      IF v_use = 0 THEN
        v_message := format('%s غاب يوم %s دون طلب إجازة، وقد نفد رصيد إجازاته. حدّد أيام الخصم من كشف الراتب.', v_employee.full_name, v_day);
        INSERT INTO public.notifications (user_id, title, message, target_page)
        SELECT p.id, 'غياب دون طلب مع نفاد رصيد الإجازات', v_message, 'payroll'
        FROM public.profiles p
        WHERE p.company_id = v_employee.company_id AND p.role = 'manager'
          AND NOT EXISTS (
            SELECT 1 FROM public.notifications n
            WHERE n.user_id = p.id AND n.message = v_message
          );
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_changed;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_absence_leave_balance_usage(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_absence_leave_balance_usage(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_balances(
  p_employee_ids uuid[] DEFAULT NULL,
  p_year integer DEFAULT NULL
)
RETURNS TABLE(employee_id uuid, policy_key text, quota integer, approved integer, pending integer, remaining integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT COALESCE(p_year, EXTRACT(YEAR FROM (now() AT TIME ZONE 'Africa/Cairo'))::integer) AS balance_year
  )
  SELECT e.id, 'annual'::text, e.leave_balance_days,
    (COALESCE(SUM(l.days) FILTER (WHERE l.status = 'approved'), 0) + COALESCE(MAX(a.used), 0))::integer,
    COALESCE(SUM(l.days) FILTER (WHERE l.status = 'pending'), 0)::integer,
    GREATEST(
      e.leave_balance_days
      - COALESCE(SUM(l.days) FILTER (WHERE l.status IN ('approved', 'pending')), 0)
      - COALESCE(MAX(a.used), 0),
      0
    )::integer
  FROM public.employees e
  CROSS JOIN params p
  LEFT JOIN public.leaves l ON l.employee_id = e.id
    AND EXTRACT(YEAR FROM l.start_date) = p.balance_year
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(ad.leave_balance_days_used), 0)::integer AS used
    FROM public.absence_deductions ad
    WHERE ad.employee_id = e.id
      AND EXTRACT(YEAR FROM ad.absence_date) = p.balance_year
  ) a ON true
  WHERE e.company_id = public.current_company_id()
    AND (public.current_user_role() = 'manager' OR e.profile_id = auth.uid())
    AND (p_employee_ids IS NULL OR e.id = ANY(p_employee_ids))
  GROUP BY e.id, e.leave_balance_days;
$$;

REVOKE ALL ON FUNCTION public.leave_balances(uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_balances(uuid[], integer) TO authenticated;

DO $$
DECLARE
  existing_job record;
BEGIN
  FOR existing_job IN
    SELECT jobid FROM cron.job WHERE jobname = 'attendance_leave_balance_sync'
  LOOP
    PERFORM cron.unschedule(existing_job.jobid);
  END LOOP;
  PERFORM cron.schedule(
    'attendance_leave_balance_sync',
    '0 * * * *',
    'SELECT public.sync_absence_leave_balance_usage();'
  );
END;
$$;

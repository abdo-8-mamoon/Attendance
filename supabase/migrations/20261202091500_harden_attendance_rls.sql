-- Harden role changes, attendance identity, and mission attendance ownership.
-- Apply with Supabase migrations; assumes public.current_company_id(),
-- public.current_user_role(), and the existing attendance/mission tables.

BEGIN;

-- A user may edit their own profile, but must not change their role/company.
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (
    id = (SELECT auth.uid())
    AND role IS NOT DISTINCT FROM (SELECT public.current_user_role())
    AND company_id IS NOT DISTINCT FROM (SELECT public.current_company_id())
  );

-- Attendance inserts: managers can act within their company; an employee can
-- only write a row tied to their own employee record.
DROP POLICY IF EXISTS attendance_insert ON public.attendance;
CREATE POLICY attendance_insert ON public.attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = (SELECT public.current_company_id())
    AND (
      (SELECT public.current_user_role()) = 'manager'
      OR (
        employee_profile_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.employees e
          WHERE e.id = attendance.employee_id
            AND e.profile_id = (SELECT auth.uid())
            AND e.company_id = attendance.company_id
        )
      )
    )
  );

-- Mission check-ins must refer to an assigned mission and to the caller's own
-- employee row. The trigger supplies the authoritative check-in timestamp.
DROP POLICY IF EXISTS mission_attendance_insert ON public.mission_attendance;
CREATE POLICY mission_attendance_insert ON public.mission_attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    employee_profile_id = (SELECT auth.uid())
    AND company_id = (SELECT public.current_company_id())
    AND EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.missions m
        ON m.id = mission_attendance.mission_id
       AND m.company_id = mission_attendance.company_id
       AND m.employee_id = e.id
      WHERE e.id = mission_attendance.employee_id
        AND e.profile_id = (SELECT auth.uid())
        AND e.company_id = mission_attendance.company_id
        AND m.status IN ('scheduled', 'in_progress')
        AND (m.start_date IS NULL OR (now() AT TIME ZONE 'Africa/Cairo')::date >= m.start_date)
        AND (m.end_date IS NULL OR (now() AT TIME ZONE 'Africa/Cairo')::date <= m.end_date)
    )
  );

-- Enforce identity and geofence on regular employee check-ins at the DB layer.
-- Mission-generated attendance is explicitly marked by the existing trusted
-- mission_attendance_presence trigger and takes its separate location path.
CREATE OR REPLACE FUNCTION public.attendance_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_company uuid;
  v_start time;
  v_grace integer;
  v_lat double precision;
  v_lon double precision;
  v_a double precision;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() = 'manager' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(current_setting('app.mission_auto', true), '') = '1' THEN
      RETURN NEW;
    END IF;

    v_company := public.current_company_id();
    IF NEW.company_id IS DISTINCT FROM v_company OR NOT EXISTS (
      SELECT 1
      FROM public.employees e
      WHERE e.id = NEW.employee_id
        AND e.profile_id = auth.uid()
        AND e.company_id = v_company
    ) THEN
      RAISE EXCEPTION 'لا يمكن تسجيل الحضور إلا لحسابك الوظيفي';
    END IF;

    IF NEW.latitude IS NULL OR NEW.longitude IS NULL
       OR NEW.latitude NOT BETWEEN -90 AND 90
       OR NEW.longitude NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'إحداثيات الموقع غير صالحة';
    END IF;

    v_lat := radians(NEW.latitude::double precision);
    v_lon := radians(NEW.longitude::double precision);
    IF NOT EXISTS (
      SELECT 1
      FROM public.company_locations cl
      WHERE cl.company_id = v_company
        AND cl.active = true
        AND 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
          power(sin((radians(cl.latitude) - v_lat) / 2), 2)
          + cos(v_lat) * cos(radians(cl.latitude))
          * power(sin((radians(cl.longitude) - v_lon) / 2), 2)
        )))) <= cl.radius
    ) THEN
      RAISE EXCEPTION 'موقعك خارج نطاق مواقع الشركة أو لم يتم تحديد موقع نشط';
    END IF;

    SELECT COALESCE(c.work_start_time, '09:00'::time),
           COALESCE(c.late_grace_minutes, 0)
      INTO v_start, v_grace
      FROM public.companies c
     WHERE c.id = v_company;

    NEW.company_id := v_company;
    NEW.employee_profile_id := auth.uid();
    NEW.check_in := now();
    NEW.check_out := NULL;
    NEW.work_hours := NULL;
    NEW.check_out_latitude := NULL;
    NEW.check_out_longitude := NULL;
    NEW.check_out_accuracy := NULL;
    NEW.source := 'office';
    NEW.late_minutes_override := NULL;
    NEW.mission_id := NULL;
    NEW.status := CASE
      WHEN (now() AT TIME ZONE 'Africa/Cairo')::time > v_start + make_interval(mins => v_grace)
        THEN 'late'
      ELSE 'present'
    END;
    RETURN NEW;
  END IF;

  -- A non-manager can only modify their own attendance row. Preserve all
  -- original identity, check-in, GPS, and audit fields; allow one server-time checkout.
  NEW.company_id := OLD.company_id;
  NEW.employee_id := OLD.employee_id;
  NEW.employee_profile_id := OLD.employee_profile_id;
  NEW.check_in := OLD.check_in;
  NEW.latitude := OLD.latitude;
  NEW.longitude := OLD.longitude;
  NEW.accuracy := OLD.accuracy;
  NEW.face_status := OLD.face_status;
  NEW.face_distance := OLD.face_distance;
  NEW.photo_path := OLD.photo_path;
  NEW.source := OLD.source;
  NEW.late_minutes_override := OLD.late_minutes_override;
  NEW.mission_id := OLD.mission_id;

  IF OLD.check_out IS NOT NULL THEN
    NEW.check_out := OLD.check_out;
    NEW.work_hours := OLD.work_hours;
    NEW.status := OLD.status;
    NEW.check_out_latitude := OLD.check_out_latitude;
    NEW.check_out_longitude := OLD.check_out_longitude;
    NEW.check_out_accuracy := OLD.check_out_accuracy;
  ELSIF NEW.check_out IS NOT NULL THEN
    NEW.check_out := now();
    NEW.work_hours := round(extract(epoch FROM (NEW.check_out - OLD.check_in)) / 3600.0, 2);
    NEW.status := 'completed';
  ELSE
    NEW.status := OLD.status;
    NEW.work_hours := OLD.work_hours;
    NEW.check_out_latitude := NULL;
    NEW.check_out_longitude := NULL;
    NEW.check_out_accuracy := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;

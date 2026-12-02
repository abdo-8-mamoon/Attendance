-- Checkout GPS is validated against active company locations at the database boundary.
-- Mission attendance continues to generate regular attendance immediately; when an
-- assignment has a time window, completion within that window is on time.
BEGIN;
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
      SELECT 1 FROM public.employees e
      WHERE e.id = NEW.employee_id AND e.profile_id = auth.uid() AND e.company_id = v_company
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
      SELECT 1 FROM public.company_locations cl
      WHERE cl.company_id = v_company AND cl.active = true
        AND 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
          power(sin((radians(cl.latitude) - v_lat) / 2), 2)
          + cos(v_lat) * cos(radians(cl.latitude))
          * power(sin((radians(cl.longitude) - v_lon) / 2), 2)
        )))) <= cl.radius
    ) THEN
      RAISE EXCEPTION 'موقعك خارج نطاق مواقع الشركة أو لم يتم تحديد موقع نشط';
    END IF;
    SELECT COALESCE(c.work_start_time, '09:00'::time), COALESCE(c.late_grace_minutes, 0)
      INTO v_start, v_grace FROM public.companies c WHERE c.id = v_company;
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
        THEN 'late' ELSE 'present' END;
    RETURN NEW;
  END IF;
  -- Preserve immutable identity and check-in audit data on employee updates.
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
    IF NEW.check_out_latitude IS NULL OR NEW.check_out_longitude IS NULL
       OR NEW.check_out_latitude NOT BETWEEN -90 AND 90
       OR NEW.check_out_longitude NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'يلزم تحديد موقع صالح لتسجيل الانصراف';
    END IF;
    v_lat := radians(NEW.check_out_latitude::double precision);
    v_lon := radians(NEW.check_out_longitude::double precision);
    IF NOT EXISTS (
      SELECT 1 FROM public.company_locations cl
      WHERE cl.company_id = OLD.company_id AND cl.active = true
        AND 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
          power(sin((radians(cl.latitude) - v_lat) / 2), 2)
          + cos(v_lat) * cos(radians(cl.latitude))
          * power(sin((radians(cl.longitude) - v_lon) / 2), 2)
        )))) <= cl.radius
    ) THEN
      RAISE EXCEPTION 'موقعك خارج نطاق مواقع الشركة أو لا يوجد موقع نشط';
    END IF;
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

CREATE OR REPLACE FUNCTION public.mission_attendance_presence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  m record;
  c record;
  v_day date;
  v_start timestamptz;
  v_due timestamptz;
  v_late int := 0;
  tz text := 'Africa/Cairo';
BEGIN
  SELECT * INTO m FROM public.missions WHERE id = NEW.mission_id;
  IF m.id IS NULL THEN RETURN NEW; END IF;
  v_day := (NEW.check_in AT TIME ZONE tz)::date;
  IF m.start_date IS NOT NULL AND v_day < m.start_date THEN RETURN NEW; END IF;
  IF m.end_date IS NOT NULL AND v_day > m.end_date THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.attendance a
             WHERE a.employee_id = NEW.employee_id
               AND (a.check_in AT TIME ZONE tz)::date = v_day) THEN RETURN NEW; END IF;
  SELECT late_grace_minutes INTO c FROM public.companies WHERE id = NEW.company_id;
  IF m.end_time IS NOT NULL THEN
    v_due := ((v_day + m.end_time)::timestamp AT TIME ZONE tz);
    v_late := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NEW.check_in - v_due)) / 60)::int);
    IF v_late <= COALESCE(c.late_grace_minutes, 0) THEN v_late := 0; END IF;
  ELSIF m.start_time IS NOT NULL THEN
    v_start := ((v_day + m.start_time)::timestamp AT TIME ZONE tz);
    v_late := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NEW.check_in - v_start)) / 60)::int);
    IF v_late <= COALESCE(c.late_grace_minutes, 0) THEN v_late := 0; END IF;
  END IF;
  PERFORM set_config('app.mission_auto', '1', true);
  INSERT INTO public.attendance(company_id, employee_id, employee_profile_id, check_in,
    latitude, longitude, accuracy, status, source, mission_id, late_minutes_override)
  VALUES (NEW.company_id, NEW.employee_id, NEW.employee_profile_id, NEW.check_in,
    NEW.latitude, NEW.longitude, NEW.accuracy,
    CASE WHEN v_late > 0 THEN 'late' ELSE 'present' END,
    'mission', NEW.mission_id, v_late);
  PERFORM set_config('app.mission_auto', '0', true);
  RETURN NEW;
END;
$function$;
COMMIT;

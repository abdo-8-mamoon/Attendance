-- Mission delegates (employees with can_create_missions):
-- 1) A delegate's OWN mission is treated like any employee's: they can only submit it for approval;
--    a manager (or another delegate) approves it. They also cannot create a mission for themselves
--    that is already completed.
-- 2) A delegate's mission check-in time is set by the server (now()), like every employee.
-- 3) New RPC mission_employee_options(): the list of assignable employees (no salaries) for the
--    mission form, for managers and delegates.

BEGIN;

CREATE OR REPLACE FUNCTION public.missions_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare v_delegate boolean; v_own boolean;
begin
  if auth.uid() is null then return new; end if;
  if coalesce((select role from public.profiles where id = auth.uid()), '') = 'manager' then return new; end if;
  v_delegate := exists (select 1 from public.employees e where e.profile_id = auth.uid() and e.can_create_missions);
  v_own := coalesce(old.employee_profile_id = auth.uid(), false) or coalesce(new.employee_profile_id = auth.uid(), false)
           or exists (select 1 from public.employees e where e.id in (old.employee_id, new.employee_id) and e.profile_id = auth.uid());
  if v_delegate and not v_own then return new; end if;
  new.company_id := old.company_id; new.employee_id := old.employee_id; new.employee_profile_id := old.employee_profile_id;
  new.title := old.title; new.destination := old.destination; new.purpose := old.purpose; new.start_date := old.start_date; new.end_date := old.end_date;
  new.start_time := old.start_time; new.end_time := old.end_time; new.transportation := old.transportation; new.expenses := old.expenses;
  new.approved_at := old.approved_at; new.approved_by := old.approved_by;
  new.location_latitude := old.location_latitude; new.location_longitude := old.location_longitude; new.location_radius := old.location_radius;
  if new.status is distinct from old.status
     and not (new.status = 'pending_approval' and old.status in ('scheduled', 'in_progress')) then
    new.status := old.status;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.missions_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then return new; end if;
  if coalesce((select role from public.profiles where id = auth.uid()), '') = 'manager' then return new; end if;
  if coalesce(new.employee_profile_id = auth.uid(), false)
     or exists (select 1 from public.employees e where e.id = new.employee_id and e.profile_id = auth.uid()) then
    if new.status is null or new.status not in ('scheduled', 'in_progress') then new.status := 'in_progress'; end if;
    new.approved_at := null; new.approved_by := null;
  end if;
  return new;
end $function$;

DROP TRIGGER IF EXISTS missions_insert_guard_trg ON public.missions;
CREATE TRIGGER missions_insert_guard_trg BEFORE INSERT ON public.missions
  FOR EACH ROW EXECUTE FUNCTION public.missions_insert_guard();

CREATE OR REPLACE FUNCTION public.mission_attendance_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or public.current_user_role() = 'manager' then return new; end if;
  new.check_in := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.mission_employee_options()
RETURNS TABLE(id uuid, full_name text, employee_code text, profile_id uuid)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT e.id, e.full_name, e.employee_code, e.profile_id
  FROM public.employees e
  LEFT JOIN public.profiles p ON p.id = e.profile_id
  WHERE auth.uid() IS NOT NULL
    AND e.company_id = public.current_company_id()
    AND (public.current_user_role() = 'manager' OR public.is_mission_delegate())
    AND e.status = 'active'
    AND COALESCE(p.role, 'employee') <> 'manager'
  ORDER BY e.full_name;
$function$;
REVOKE EXECUTE ON FUNCTION public.mission_employee_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mission_employee_options() TO authenticated;

COMMIT;
